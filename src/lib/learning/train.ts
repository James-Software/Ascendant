/**
 * Offline action-value training from real, independently graded trajectories.
 * Targets are discounted Monte-Carlo returns of EXECUTED actions only — unexecuted
 * candidates are never labeled with guessed outcomes.
 */
import { createHash } from "node:crypto";
import type { EpisodeResult } from "../actor/episode";
import { createRng } from "../util/rng";
import { FEATURE_SCHEMA, FEATURE_SIZE } from "./features";
import { DEFAULT_ADAM, Mlp, type SerializedMlp } from "./mlp";

export type Transition = {
  episodeKey: string; // group id for splits (family:seed:policy:explore)
  family: string;
  features: number[];
  target: number;
  sourceModel: string;
};

export type TrainConfig = {
  hidden: number[];
  epochs: number;
  batchSize: number;
  learningRate: number;
  huberDelta: number;
  returnScale: number;
  validationFraction: number;
  seed: number;
  balanceOutcomes: boolean;
};

export const DEFAULT_TRAIN: TrainConfig = {
  hidden: [128, 64],
  epochs: 30,
  batchSize: 64,
  learningRate: 1e-3,
  huberDelta: 1.0,
  returnScale: 10,
  validationFraction: 0.2,
  seed: 7,
  balanceOutcomes: true,
};

export type PolicyArtifact = {
  versionId: string;
  parentVersionId: string | null;
  createdAt: string;
  featureSchema: string;
  architecture: { type: "mlp-relu"; input: number; hidden: number[]; output: 1 };
  normalization: { returnScale: number };
  optimizer: { type: "adam"; learningRate: number; huberDelta: number; epochs: number; batchSize: number };
  seed: number;
  rewardVersion: string;
  dataset: DatasetManifest;
  metrics: { trainLoss: number[]; validationLoss: number[]; parameterDelta: number; parameterCount: number };
  weights: SerializedMlp;
  sha256: string;
};

export type DatasetManifest = {
  snapshotId: string;
  transitions: number;
  episodes: number;
  families: Record<string, number>;
  outcomes: Record<string, number>;
  sourceModels: Record<string, number>;
  sha256: string;
};

export function transitionsFromEpisodes(eps: EpisodeResult[]): Transition[] {
  const out: Transition[] = [];
  for (const e of eps) {
    const key = `${e.family}:${e.seed}:${e.policyVersion}:${e.steps.some((s) => s.explored) ? "x" : "g"}`;
    e.steps.forEach((s, i) => {
      out.push({ episodeKey: key, family: e.family, features: s.features, target: e.returns[i]!, sourceModel: e.proposerId });
    });
  }
  return out;
}

export function manifestFor(eps: EpisodeResult[], transitions: Transition[], snapshotId: string): DatasetManifest {
  const families: Record<string, number> = {};
  const outcomes: Record<string, number> = {};
  const sourceModels: Record<string, number> = {};
  for (const e of eps) {
    families[e.family] = (families[e.family] ?? 0) + 1;
    outcomes[e.grade.outcome] = (outcomes[e.grade.outcome] ?? 0) + 1;
    sourceModels[e.proposerId] = (sourceModels[e.proposerId] ?? 0) + 1;
  }
  const h = createHash("sha256");
  for (const t of transitions) h.update(`${t.episodeKey}|${t.target}|${t.features.join(",")}\n`);
  return { snapshotId, transitions: transitions.length, episodes: eps.length, families, outcomes, sourceModels, sha256: h.digest("hex") };
}

/** Group-based split so no episode contributes to both train and validation. */
export function splitByGroup(ts: Transition[], fraction: number, seed: number) {
  const groups = [...new Set(ts.map((t) => t.episodeKey))].sort();
  const rng = createRng(seed);
  const val = new Set(rng.shuffle(groups).slice(0, Math.floor(groups.length * fraction)));
  return { train: ts.filter((t) => !val.has(t.episodeKey)), validation: ts.filter((t) => val.has(t.episodeKey)) };
}

export function trainPolicy(
  transitions: Transition[],
  manifest: DatasetManifest,
  opts: { config?: Partial<TrainConfig>; init?: Mlp; parentVersionId?: string | null; versionId: string; rewardVersion: string; onEpoch?: (epoch: number, trainLoss: number, valLoss: number) => void },
): { net: Mlp; artifact: PolicyArtifact } {
  const cfg = { ...DEFAULT_TRAIN, ...opts.config };
  const net = opts.init ? opts.init.clone() : new Mlp({ inputSize: FEATURE_SIZE, hidden: cfg.hidden, seed: cfg.seed });
  const initial = net.clone();
  const { train, validation } = splitByGroup(transitions, cfg.validationFraction, cfg.seed);
  const rng = createRng(cfg.seed + 1);
  // Balance: weight samples so that positive and negative returns contribute equally.
  const pos = train.filter((t) => t.target > 0).length;
  const neg = train.length - pos;
  const wPos = cfg.balanceOutcomes && pos > 0 ? train.length / (2 * pos) : 1;
  const wNeg = cfg.balanceOutcomes && neg > 0 ? train.length / (2 * neg) : 1;
  const trainLoss: number[] = [];
  const validationLoss: number[] = [];
  const toX = (t: Transition) => Float64Array.from(t.features);
  const evalLoss = (ts: Transition[]) => {
    if (!ts.length) return 0;
    let s = 0;
    for (const t of ts) {
      const err = net.predict(toX(t)) - t.target / cfg.returnScale;
      const a = Math.abs(err);
      s += a <= cfg.huberDelta ? 0.5 * err * err : cfg.huberDelta * (a - 0.5 * cfg.huberDelta);
    }
    return s / ts.length;
  };
  const adam = { ...DEFAULT_ADAM, learningRate: cfg.learningRate };
  for (let epoch = 0; epoch < cfg.epochs; epoch++) {
    const order = rng.shuffle(train.map((_, i) => i));
    let total = 0;
    let batches = 0;
    for (let b = 0; b < order.length; b += cfg.batchSize) {
      const idx = order.slice(b, b + cfg.batchSize);
      const xs = idx.map((i) => toX(train[i]!));
      const ys = idx.map((i) => train[i]!.target / cfg.returnScale);
      const ws = idx.map((i) => (train[i]!.target > 0 ? wPos : wNeg));
      total += net.trainBatch(xs, ys, { adam, huberDelta: cfg.huberDelta, sampleWeights: ws });
      batches++;
    }
    const tl = batches ? total / batches : 0;
    const vl = evalLoss(validation);
    trainLoss.push(round(tl));
    validationLoss.push(round(vl));
    opts.onEpoch?.(epoch, tl, vl);
  }
  const weights = net.serialize();
  const body = {
    versionId: opts.versionId,
    parentVersionId: opts.parentVersionId ?? null,
    createdAt: new Date().toISOString(),
    featureSchema: FEATURE_SCHEMA,
    architecture: { type: "mlp-relu" as const, input: FEATURE_SIZE, hidden: cfg.hidden, output: 1 as const },
    normalization: { returnScale: cfg.returnScale },
    optimizer: { type: "adam" as const, learningRate: cfg.learningRate, huberDelta: cfg.huberDelta, epochs: cfg.epochs, batchSize: cfg.batchSize },
    seed: cfg.seed,
    rewardVersion: opts.rewardVersion,
    dataset: manifest,
    metrics: { trainLoss, validationLoss, parameterDelta: round(net.parameterDistance(initial)), parameterCount: net.parameterCount },
    weights,
  };
  const sha256 = artifactHash(body);
  return { net, artifact: { ...body, sha256 } };
}

export function artifactHash(a: Omit<PolicyArtifact, "sha256">): string {
  const body = { ...a, createdAt: undefined, sha256: undefined };
  const bytes = JSON.stringify(body, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
  });
  return createHash("sha256").update(bytes).digest("hex");
}

export function loadArtifact(a: PolicyArtifact): Mlp {
  const { sha256, ...rest } = a;
  function matchesLegacyHash(): boolean {
    const body = { ...rest, createdAt: undefined };
    if (createHash("sha256").update(JSON.stringify(body)).digest("hex") === sha256) return true;
    function ordered<T extends object>(obj: T, keys: string[]): T {
      const order = new Set([...keys, ...Object.keys(obj)]);
      return Object.fromEntries([...order].filter((key) => Object.hasOwn(obj, key)).map((key) => [key, obj[key as keyof T]])) as T;
    }
    function* orders(keys: string[]): Generator<string[]> {
      if (keys.length < 2) yield keys;
      else for (const key of keys) {
        for (const tail of orders(keys.filter((k) => k !== key))) yield [key, ...tail];
      }
    }
    const { weights, ...metadata } = body;
    const legacy = ordered(metadata, ["versionId", "parentVersionId", "featureSchema", "architecture", "normalization", "optimizer", "seed", "rewardVersion", "dataset", "metrics"]);
    legacy.architecture = ordered(a.architecture, ["type", "input", "hidden", "output"]);
    legacy.optimizer = ordered(a.optimizer, ["type", "learningRate", "huberDelta", "epochs", "batchSize"]);
    legacy.metrics = ordered(a.metrics, ["trainLoss", "validationLoss", "parameterDelta", "parameterCount"]);
    legacy.dataset = ordered(a.dataset, ["snapshotId", "transitions", "episodes", "families", "outcomes", "sourceModels", "sha256"]);
    const serialized = ordered(weights, ["architecture", "inputSize", "hidden", "layers"]);
    serialized.layers = weights.layers.map((layer) => ordered(layer, ["inSize", "outSize", "w", "b"]));
    const suffix = Buffer.from(`,"weights":${JSON.stringify(serialized)}}`);
    const { families, outcomes, sourceModels } = a.dataset;
    const keys = [families, outcomes, sourceModels].map((counts) => Object.keys(counts));
    if (keys.some((k) => k.length > 4) || suffix.length > 1_000_000) return false;
    let attempts = 0;
    for (const f of orders(keys[0]!)) for (const o of orders(keys[1]!)) for (const m of orders(keys[2]!)) {
      if (++attempts > 576) return false;
      legacy.dataset.families = ordered(families, f);
      legacy.dataset.outcomes = ordered(outcomes, o);
      legacy.dataset.sourceModels = ordered(sourceModels, m);
      if (createHash("sha256").update(JSON.stringify(legacy).slice(0, -1)).update(suffix).digest("hex") === sha256) return true;
    }
    return false;
  }
  if (artifactHash(rest) !== sha256 && !matchesLegacyHash()) throw new Error(`artifact ${a.versionId} failed SHA-256 integrity check`);
  if (a.featureSchema !== FEATURE_SCHEMA) throw new Error(`artifact feature schema ${a.featureSchema} ≠ ${FEATURE_SCHEMA}`);
  return Mlp.deserialize(a.weights, a.seed);
}

function round(x: number) {
  return Math.round(x * 1e6) / 1e6;
}
