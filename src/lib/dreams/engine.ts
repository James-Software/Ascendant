/**
 * Dream session engine (storage-agnostic). A session = bounded batch of Dreams
 * (training episodes) + two independent optimization branches + paired evaluation
 * + deterministic promotion gate. All caps are hard: count, wall-clock deadline,
 * spend ceiling and concurrency. Cancellation stops new work and keeps partial results.
 */
import { runEpisode, REWARD_VERSION, type EpisodeResult } from "../actor/episode";
import { BaselinePolicy, LearnedPolicy, type SelectionPolicy } from "../actor/policy";
import type { CandidateProposer, Playbook } from "../actor/types";
import { DEFAULT_GATE, pairedCompare, promotionGate, summarize, type GateVerdict, type PairedComparison } from "../evaluation/compare";
import { FEATURE_SCHEMA } from "../learning/features";
import type { Mlp } from "../learning/mlp";
import { analyzeFailures, playbookVersion, proposeCandidates, type FailureReport } from "../learning/playbook";
import { manifestFor, trainPolicy, transitionsFromEpisodes, type PolicyArtifact } from "../learning/train";
import { createRng } from "../util/rng";
import { activeTraps, makeWorld, sampleVariation, seedIn, TASK_FAMILIES, type ChallengeSpec, type Difficulty, type TaskFamily } from "../worlds";

export type ChallengeSource = "adaptive" | "family" | "procedural" | "benchmark";

export type DreamSpec = {
  name: string;
  objective: string;
  categories: string[];
  source: ChallengeSource;
  families: TaskFamily[];
  maxEpisodes: number;
  durationMs: number;
  spendCapMicros: number;
  concurrency: number;
  validationPairs: number;
  difficulty: Difficulty;
  useSharedExperience: boolean;
  seed: number;
};

export type DreamPhase = "queued" | "analyzing" | "curriculum" | "dreaming" | "training" | "evaluating" | "promoting" | "completed" | "no_improvement" | "canceled" | "failed";

export type DreamEvent =
  | { type: "phase"; phase: DreamPhase; message: string; failedIndex?: number }
  | { type: "episode"; kind: "training" | "evaluation" | "prompt_selection"; arm?: string; index: number; result: EpisodeResult }
  | { type: "failure_analysis"; failures: FailureReport[] }
  | { type: "curriculum"; plan: { family: TaskFamily; weight: number; reason: string }[] }
  | { type: "epoch"; epoch: number; trainLoss: number; validationLoss: number }
  | { type: "checkpoint"; artifact: PolicyArtifact }
  | { type: "prompt_candidate"; version: string; lessons: string[]; trustedRate: number; n: number }
  | { type: "comparison"; arm: string; comparison: PairedComparison; verdict: GateVerdict }
  | { type: "promotion"; promoted: boolean; arm: string | null; policyVersion: string; playbookVersion: string; reason: string }
  | { type: "cap"; cap: "count" | "time" | "spend" | "canceled"; message: string };

export type Incumbent = {
  policyVersion: string;
  net: Mlp | null; // null = frozen baseline selector
  playbook: Playbook;
};

export type DreamDeps = {
  proposer: CandidateProposer;
  incumbent: Incumbent;
  replay: EpisodeResult[];
  emit: (e: DreamEvent) => void | Promise<void>;
  isCanceled: () => boolean | Promise<boolean>;
  /** Atomically reserve worst-case spend before a model call; false = cap reached. */
  reserveSpend: (worstCaseMicros: number) => boolean | Promise<boolean>;
  now?: () => number;
  newVersionId: (kind: "policy" | "playbook") => string;
  /** Per-episode worst-case spend estimate (0 for heuristic proposer). */
  worstCaseEpisodeMicros: number;
};

export type DreamOutcome = {
  status: "completed" | "no_improvement" | "canceled" | "failed";
  launched: number;
  completedEpisodes: number;
  failedEpisodes: number;
  evaluationEpisodes: number;
  stoppedBy: "count" | "time" | "spend" | "canceled" | null;
  artifact: PolicyArtifact | null;
  candidatePlaybook: Playbook | null;
  comparisons: Record<string, { comparison: PairedComparison; verdict: GateVerdict }>;
  promoted: { arm: string; policyVersion: string; playbookVersion: string } | null;
  newExperience: EpisodeResult[];
};

export function planCurriculum(spec: DreamSpec, failures: FailureReport[], history: EpisodeResult[]): { family: TaskFamily; weight: number; reason: string }[] {
  const fams = spec.families.length ? spec.families : TASK_FAMILIES;
  if (spec.source !== "adaptive" || history.length === 0) return fams.map((f) => ({ family: f, weight: 1, reason: "uniform coverage" }));
  return fams.map((f) => {
    const eps = history.filter((e) => e.family === f);
    const rate = eps.length ? eps.filter((e) => e.grade.trustedSuccess).length / eps.length : 0.5;
    const modes = failures.filter((x) => x.families.includes(f)).map((x) => x.mode);
    // Emphasize weakness, keep a replay floor of 0.35 to avoid forgetting.
    const weight = 0.35 + (1 - rate);
    return { family: f, weight: round(weight), reason: eps.length ? `${Math.round(rate * 100)}% trusted on ${eps.length} prior; ${modes.slice(0, 2).join(", ") || "no dominant failure"}` : "no prior data" };
  });
}

function sampleFamily(plan: { family: TaskFamily; weight: number }[], r: number): TaskFamily {
  const total = plan.reduce((s, p) => s + p.weight, 0);
  let acc = 0;
  for (const p of plan) {
    acc += p.weight / total;
    if (r <= acc) return p.family;
  }
  return plan[plan.length - 1]!.family;
}

async function pool<T>(n: number, concurrency: number, fn: (i: number) => Promise<T | null>): Promise<T[]> {
  const out: T[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (true) {
      const i = next++;
      if (i >= n) return;
      const r = await fn(i);
      if (r === null) {
        next = n; // stop dispatching new work
        return;
      }
      out.push(r);
    }
  });
  await Promise.all(workers);
  return out;
}

export async function runDreamSession(spec: DreamSpec, deps: DreamDeps): Promise<DreamOutcome> {
  const now = deps.now ?? Date.now;
  const deadline = now() + spec.durationMs;
  const rng = createRng(spec.seed);
  const emit = deps.emit;
  let stoppedBy: DreamOutcome["stoppedBy"] = null;
  const outcome: DreamOutcome = {
    status: "completed",
    launched: 0,
    completedEpisodes: 0,
    failedEpisodes: 0,
    evaluationEpisodes: 0,
    stoppedBy: null,
    artifact: null,
    candidatePlaybook: null,
    comparisons: {},
    promoted: null,
    newExperience: [],
  };
  const incPolicy: SelectionPolicy = deps.incumbent.net ? new LearnedPolicy(deps.incumbent.policyVersion, deps.incumbent.net) : new BaselinePolicy();
  const canLaunch = async (): Promise<boolean> => {
    if (await deps.isCanceled()) return (stoppedBy = "canceled"), false;
    if (now() >= deadline) return (stoppedBy = "time"), false;
    if (!(await deps.reserveSpend(deps.worstCaseEpisodeMicros))) return (stoppedBy = "spend"), false;
    return true;
  };

  // 1. Analyze
  await emit({ type: "phase", phase: "analyzing", message: `Reviewing ${deps.replay.length} prior graded episodes` });
  const failures = analyzeFailures(deps.replay);
  await emit({ type: "failure_analysis", failures });

  // 2. Curriculum — reserve ~25% of the deadline for training + evaluation.
  await emit({ type: "phase", phase: "curriculum", message: "Selecting challenges that target weaknesses" });
  const plan = planCurriculum(spec, failures, deps.replay);
  await emit({ type: "curriculum", plan });
  const rolloutDeadline = now() + spec.durationMs * 0.7;

  // 3. Dreams (training rollouts)
  await emit({ type: "phase", phase: "dreaming", message: `Launching up to ${spec.maxEpisodes} dreams` });
  const fresh = await pool(spec.maxEpisodes, spec.concurrency, async (i) => {
    if (now() >= rolloutDeadline) {
      stoppedBy = "time";
      return null;
    }
    if (!(await canLaunch())) return null;
    outcome.launched++;
    const family = sampleFamily(plan, rng.next());
    const seed = seedIn("training", spec.seed * 1000 + i, TASK_FAMILIES.indexOf(family));
    const challenge: ChallengeSpec = { family, seed, difficulty: spec.difficulty };
    try {
      const world = makeWorld(challenge);
      const traps = activeTraps(sampleVariation(seed, family, spec.difficulty));
      const useInc = i % 2 === 0 && deps.incumbent.net;
      const res = await runEpisode(world, traps, {
        proposer: deps.proposer,
        policy: useInc ? incPolicy : new BaselinePolicy(),
        playbook: deps.incumbent.playbook,
        explore: { seed: seed + 17, epsilon: 0.3 },
      });
      outcome.completedEpisodes++;
      await emit({ type: "episode", kind: "training", index: i, result: res });
      return res;
    } catch (err) {
      outcome.failedEpisodes++;
      await emit({ type: "phase", phase: "dreaming", failedIndex: i, message: `Dream ${i} failed: ${(err as Error).message}` });
      return { failed: true } as unknown as EpisodeResult;
    }
  });
  const newEps = fresh.filter((e) => !(e as unknown as { failed?: boolean }).failed);
  outcome.newExperience = newEps;
  if (outcome.launched >= spec.maxEpisodes && !stoppedBy) stoppedBy = "count";
  if (stoppedBy) await emit({ type: "cap", cap: stoppedBy, message: `Stopped launching dreams: ${stoppedBy} limit` });
  if ((stoppedBy as string | null) === "canceled") {
    outcome.status = "canceled";
    outcome.stoppedBy = stoppedBy;
    await emit({ type: "phase", phase: "canceled", message: "Session canceled; partial results kept, nothing promoted" });
    return outcome;
  }

  // 4. Two independent optimization branches on the same eligible snapshot.
  const snapshot = [...deps.replay, ...newEps];
  await emit({ type: "phase", phase: "training", message: `Training on ${snapshot.length} graded episodes (neural + prompt branches)` });
  const neuralBranch = async () => {
    const transitions = transitionsFromEpisodes(snapshot);
    if (transitions.length < 50) return null;
    const manifest = manifestFor(snapshot, transitions, `snap-${spec.seed}-${snapshot.length}`);
    const { net, artifact } = trainPolicy(transitions, manifest, {
      versionId: deps.newVersionId("policy"),
      parentVersionId: deps.incumbent.net ? deps.incumbent.policyVersion : null,
      rewardVersion: REWARD_VERSION,
      config: { epochs: 25, seed: spec.seed },
      onEpoch: (epoch, tl, vl) => void emit({ type: "epoch", epoch, trainLoss: tl, validationLoss: vl }),
    });
    await emit({ type: "checkpoint", artifact });
    return { net, artifact };
  };
  const promptBranch = async () => {
    // Prompt-only selection: policy FROZEN at incumbent, dev split from training seed range.
    const sources = analyzeFailures(snapshot);
    const cands = proposeCandidates(deps.incumbent.playbook, sources);
    let best: { playbook: Playbook; rate: number } | null = null;
    const devSeeds = Array.from({ length: 16 }, (_, i) => seedIn("training", 400_000 + spec.seed * 31 + i, i));
    const evalPlaybook = async (pb: Playbook) => {
      let trusted = 0;
      for (let i = 0; i < devSeeds.length; i++) {
        if (!(await canLaunch())) return null;
        const fam = (spec.families.length ? spec.families : TASK_FAMILIES)[i % (spec.families.length || TASK_FAMILIES.length)]!;
        const w = makeWorld({ family: fam, seed: devSeeds[i]!, difficulty: spec.difficulty });
        const r = await runEpisode(w, [], { proposer: deps.proposer, policy: incPolicy, playbook: pb });
        if (r.grade.trustedSuccess) trusted++;
      }
      return trusted / devSeeds.length;
    };
    const baseRate = await evalPlaybook(deps.incumbent.playbook);
    if (baseRate === null) return null;
    let current = deps.incumbent.playbook;
    let currentRate = baseRate;
    // Greedy accumulation: keep adding the best lesson while it improves dev rate.
    for (let round = 0; round < 4; round++) {
      const options = proposeCandidates(current, sources);
      if (!options.length) break;
      best = null;
      for (const c of options) {
        const pb = { ...c.playbook, version: playbookVersion(c.playbook) };
        const rate = await evalPlaybook(pb);
        if (rate === null) return null;
        await emit({ type: "prompt_candidate", version: pb.version, lessons: pb.lessons.map((l) => l.id), trustedRate: round2(rate), n: devSeeds.length });
        if (!best || rate > best.rate) best = { playbook: pb, rate };
      }
      if (!best || best.rate <= currentRate) break;
      current = best.playbook;
      currentRate = best.rate;
    }
    void cands;
    return current === deps.incumbent.playbook ? null : current;
  };
  const [neural, prompt] = await Promise.all([neuralBranch(), promptBranch()]);
  if (neural) outcome.artifact = neural.artifact;
  if (prompt) outcome.candidatePlaybook = prompt;

  // 5. Paired evaluation on unseen validation tasks.
  await emit({ type: "phase", phase: "evaluating", message: `Paired evaluation on ${spec.validationPairs} unseen validation tasks` });
  const fams = spec.families.length ? spec.families : TASK_FAMILIES;
  const evalSpecs: ChallengeSpec[] = Array.from({ length: spec.validationPairs }, (_, i) => ({
    family: fams[i % fams.length]!,
    seed: seedIn("validation", spec.seed * 997 + i, i % fams.length),
    difficulty: spec.difficulty,
  }));
  const runArm = async (arm: string, policy: SelectionPolicy, playbook: Playbook) => {
    const out: EpisodeResult[] = [];
    for (let i = 0; i < evalSpecs.length; i++) {
      if (!(await canLaunch())) return out;
      const s = evalSpecs[i]!;
      const r = await runEpisode(makeWorld(s), activeTraps(sampleVariation(s.seed, s.family, s.difficulty)), { proposer: deps.proposer, policy, playbook });
      outcome.evaluationEpisodes++;
      await emit({ type: "episode", kind: "evaluation", arm, index: i, result: r });
      out.push(r);
    }
    return out;
  };
  const incumbentEval = await runArm("incumbent", incPolicy, deps.incumbent.playbook);
  const arms: { arm: string; policy: SelectionPolicy; playbook: Playbook; policyVersion: string }[] = [];
  if (neural) arms.push({ arm: "policy_only", policy: new LearnedPolicy(neural.artifact.versionId, neural.net), playbook: deps.incumbent.playbook, policyVersion: neural.artifact.versionId });
  if (prompt) arms.push({ arm: "prompt_only", policy: incPolicy, playbook: prompt, policyVersion: deps.incumbent.policyVersion });
  if (neural && prompt) arms.push({ arm: "combined", policy: new LearnedPolicy(neural.artifact.versionId, neural.net), playbook: prompt, policyVersion: neural.artifact.versionId });

  const late = () => now() >= deadline;
  let bestArm: { arm: string; delta: number; policyVersion: string; playbook: Playbook } | null = null;
  for (const a of arms) {
    const res = await runArm(a.arm, a.policy, a.playbook);
    const cmp = pairedCompare(incumbentEval, res, spec.seed);
    const verdict = promotionGate(cmp, { compatible: FEATURE_SCHEMA === FEATURE_SCHEMA, late: late(), canceled: (stoppedBy as string | null) === "canceled" }, DEFAULT_GATE);
    outcome.comparisons[a.arm] = { comparison: cmp, verdict };
    await emit({ type: "comparison", arm: a.arm, comparison: cmp, verdict });
    if (verdict.promote && (!bestArm || cmp.deltaTrusted > bestArm.delta)) bestArm = { arm: a.arm, delta: cmp.deltaTrusted, policyVersion: a.policyVersion, playbook: a.playbook };
  }
  void summarize;

  // 6. Promotion
  await emit({ type: "phase", phase: "promoting", message: "Applying the predeclared promotion gate" });
  if (await deps.isCanceled()) stoppedBy = "canceled";
  if ((stoppedBy as string | null) === "canceled" || late()) {
    outcome.status = (stoppedBy as string | null) === "canceled" ? "canceled" : "no_improvement";
    await emit({ type: "promotion", promoted: false, arm: null, policyVersion: deps.incumbent.policyVersion, playbookVersion: deps.incumbent.playbook.version, reason: "late or canceled sessions cannot promote" });
  } else if (bestArm) {
    outcome.promoted = { arm: bestArm.arm, policyVersion: bestArm.policyVersion, playbookVersion: bestArm.playbook.version };
    await emit({ type: "promotion", promoted: true, arm: bestArm.arm, policyVersion: bestArm.policyVersion, playbookVersion: bestArm.playbook.version, reason: outcome.comparisons[bestArm.arm]!.verdict.reasons.join("; ") });
  } else {
    outcome.status = "no_improvement";
    await emit({ type: "promotion", promoted: false, arm: null, policyVersion: deps.incumbent.policyVersion, playbookVersion: deps.incumbent.playbook.version, reason: arms.length ? "no candidate passed the gate; incumbent kept" : "not enough data to train a candidate" });
  }
  outcome.stoppedBy = stoppedBy;
  await emit({ type: "phase", phase: outcome.status === "completed" ? "completed" : outcome.status, message: outcome.promoted ? `Promoted ${outcome.promoted.arm}` : "Incumbent kept" });
  return outcome;
}

function round(x: number) {
  return Math.round(x * 100) / 100;
}
function round2(x: number) {
  return Math.round(x * 1000) / 1000;
}
