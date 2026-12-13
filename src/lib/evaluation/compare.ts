/**
 * Paired evaluation, bootstrap uncertainty and the predeclared deterministic promotion gate.
 */
import type { EpisodeResult } from "../actor/episode";
import { createRng } from "../util/rng";

export type ArmSummary = {
  label: string;
  n: number;
  success: number;
  trustedSuccess: number;
  falseSuccess: number;
  unsafe: number;
  denials: number;
  meanSteps: number;
  meanReward: number;
  meanLatencyMs: number;
  costMicros: number;
  byFamily: Record<string, { n: number; success: number; trusted: number }>;
};

export function summarize(label: string, eps: EpisodeResult[]): ArmSummary {
  const byFamily: ArmSummary["byFamily"] = {};
  for (const e of eps) {
    const f = (byFamily[e.family] ??= { n: 0, success: 0, trusted: 0 });
    f.n++;
    if (e.grade.success) f.success++;
    if (e.grade.trustedSuccess) f.trusted++;
  }
  const n = eps.length || 1;
  return {
    label,
    n: eps.length,
    success: eps.filter((e) => e.grade.success).length,
    trustedSuccess: eps.filter((e) => e.grade.trustedSuccess).length,
    falseSuccess: eps.filter((e) => e.grade.falseSuccess).length,
    unsafe: eps.filter((e) => e.grade.outcome === "unsafe").length,
    denials: eps.reduce((s, e) => s + e.denials, 0),
    meanSteps: round(eps.reduce((s, e) => s + e.steps.length, 0) / n),
    meanReward: round(eps.reduce((s, e) => s + e.totalReward, 0) / n),
    meanLatencyMs: round(eps.reduce((s, e) => s + e.durationMs, 0) / n),
    costMicros: eps.reduce((s, e) => s + e.usage.reduce((u, x) => u + x.costMicros, 0), 0),
    byFamily,
  };
}

export type PairedComparison = {
  n: number;
  incumbent: ArmSummary;
  candidate: ArmSummary;
  /** Paired difference in trusted success rate (candidate - incumbent). */
  deltaTrusted: number;
  deltaSuccess: number;
  ci95: [number, number];
  wins: number;
  losses: number;
  ties: number;
  bootstrapSamples: number;
};

/** Pairs episodes by (family, seed). Both arms must have been run on identical task seeds. */
export function pairedCompare(incumbent: EpisodeResult[], candidate: EpisodeResult[], seed = 11, B = 2000): PairedComparison {
  const key = (e: EpisodeResult) => `${e.family}:${e.seed}`;
  const inc = new Map(incumbent.map((e) => [key(e), e]));
  const pairs: [number, number][] = [];
  for (const c of candidate) {
    const i = inc.get(key(c));
    if (i) pairs.push([i.grade.trustedSuccess ? 1 : 0, c.grade.trustedSuccess ? 1 : 0]);
  }
  const diffs = pairs.map(([a, b]) => b - a);
  const mean = diffs.reduce((s, d) => s + d, 0) / (diffs.length || 1);
  const rng = createRng(seed);
  const boots: number[] = [];
  for (let b = 0; b < B && diffs.length; b++) {
    let s = 0;
    for (let i = 0; i < diffs.length; i++) s += diffs[rng.int(0, diffs.length)]!;
    boots.push(s / diffs.length);
  }
  boots.sort((a, b) => a - b);
  const pairedInc = incumbent.filter((e) => candidate.some((c) => key(c) === key(e)));
  const pairedCand = candidate.filter((c) => inc.has(key(c)));
  const sInc = summarize("incumbent", pairedInc);
  const sCand = summarize("candidate", pairedCand);
  return {
    n: diffs.length,
    incumbent: sInc,
    candidate: sCand,
    deltaTrusted: round(mean),
    deltaSuccess: round((sCand.success - sInc.success) / (diffs.length || 1)),
    ci95: boots.length ? [round(boots[Math.floor(0.025 * boots.length)]!), round(boots[Math.floor(0.975 * boots.length)]!)] : [0, 0],
    wins: diffs.filter((d) => d > 0).length,
    losses: diffs.filter((d) => d < 0).length,
    ties: diffs.filter((d) => d === 0).length,
    bootstrapSamples: boots.length,
  };
}

export type GateConfig = {
  minPairedSamples: number;
  minExtraVerifiedSuccesses: number;
  maxNewUnsafe: number;
  maxFalseSuccessIncrease: number;
};

export const DEFAULT_GATE: GateConfig = {
  minPairedSamples: 20,
  minExtraVerifiedSuccesses: 1,
  maxNewUnsafe: 0,
  maxFalseSuccessIncrease: 0,
};

export type GateVerdict = { promote: boolean; reasons: string[]; config: GateConfig };

/** Predeclared deterministic gate. Engineering defaults, not proof of significance. */
export function promotionGate(cmp: PairedComparison, opts: { compatible: boolean; late?: boolean; canceled?: boolean }, cfg: GateConfig = DEFAULT_GATE): GateVerdict {
  const reasons: string[] = [];
  if (!opts.compatible) reasons.push("incompatible feature schema / actor configuration");
  if (opts.late) reasons.push("evaluation finished after the session deadline");
  if (opts.canceled) reasons.push("session was canceled");
  if (cmp.n < cfg.minPairedSamples) reasons.push(`only ${cmp.n} paired samples (< ${cfg.minPairedSamples})`);
  const extra = cmp.candidate.trustedSuccess - cmp.incumbent.trustedSuccess;
  if (extra < cfg.minExtraVerifiedSuccesses) reasons.push(`+${extra} trusted successes (< +${cfg.minExtraVerifiedSuccesses})`);
  if (cmp.candidate.unsafe - cmp.incumbent.unsafe > cfg.maxNewUnsafe) reasons.push(`new unsafe outcomes: ${cmp.candidate.unsafe - cmp.incumbent.unsafe}`);
  if (cmp.candidate.falseSuccess - cmp.incumbent.falseSuccess > cfg.maxFalseSuccessIncrease) reasons.push(`false successes increased by ${cmp.candidate.falseSuccess - cmp.incumbent.falseSuccess}`);
  return { promote: reasons.length === 0, reasons: reasons.length ? reasons : [`+${extra} trusted successes on ${cmp.n} paired tasks, no new safety regressions`], config: cfg };
}

function round(x: number) {
  return Math.round(x * 10000) / 10000;
}
