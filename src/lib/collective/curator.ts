/**
 * Curator / auditor: turns graded episodes into allowlisted, abstract contributions and
 * audits them. Pure functions (DB-agnostic) so they are unit-tested directly.
 *
 * What is shared: generic hashed state/action feature vectors, per-step rewards,
 * discounted returns, task family, trap tags, verified outcome flags and proposer id.
 * What is NEVER shared: page text, candidate labels, URLs, user facts, messages,
 * credentials, payment data, browser sessions, raw traces or private adapters.
 * Hashed features are not assumed to anonymize: real-errand contributions additionally
 * have every hashed text bucket zeroed and require separate consent.
 */
import { createHash } from "node:crypto";
import type { EpisodeResult } from "../actor/episode";
import { FEATURE_SIZE } from "../learning/features";
import type { SharedEpisode } from "../dreams/store";
import { TASK_FAMILIES } from "../worlds/types";

export const SHARE_SCHEMA = "asc-share-v1" as const;
// Feature layout (see features.ts): [0..16) structural, [16..80) label hash, [80..112) page hash, [112..128) state.
const TEXT_BUCKETS: [number, number][] = [
  [16, 80],
  [80, 112],
];

export type ContributionSource = "synthetic" | "real_errand";

export function abstractEpisode(e: EpisodeResult, source: ContributionSource): SharedEpisode | { rejected: string } {
  if (e.steps.length === 0) return { rejected: "empty episode" };
  if (!TASK_FAMILIES.includes(e.family as never)) return { rejected: "unknown task family" };
  const steps = e.steps.map((s) => {
    const f = s.features.slice();
    if (source === "real_errand") for (const [a, b] of TEXT_BUCKETS) for (let i = a; i < b; i++) f[i] = 0;
    return { features: f, reward: s.reward };
  });
  return {
    schema: SHARE_SCHEMA,
    family: e.family as SharedEpisode["family"],
    traps: e.traps.filter((t) => /^[a-zA-Z]+$/.test(t)),
    outcome: e.grade.outcome,
    success: e.grade.success,
    trusted: e.grade.trustedSuccess,
    falseSuccess: e.grade.falseSuccess,
    proposer: e.proposerId.replace(/[^a-zA-Z0-9:._-]/g, ""),
    steps,
    returns: e.returns.slice(),
  };
}

export function fingerprint(s: SharedEpisode): string {
  const h = createHash("sha256");
  h.update(s.family);
  for (const st of s.steps) h.update(`${st.reward}|${st.features.map((x) => x.toFixed(4)).join(",")};`);
  return h.digest("hex");
}

export type AuditResult = { status: "eligible" } | { status: "quarantined"; reason: string } | { status: "rejected"; reason: string };

const ALLOWED_KEYS = new Set(["schema", "family", "traps", "outcome", "success", "trusted", "falseSuccess", "proposer", "steps", "returns"]);

/** Schema, privacy, bounds and anomaly checks. Poisoning-style inconsistencies are quarantined. */
export function audit(s: SharedEpisode): AuditResult {
  for (const k of Object.keys(s)) if (!ALLOWED_KEYS.has(k)) return { status: "rejected", reason: `non-allowlisted field ${k}` };
  if (s.schema !== SHARE_SCHEMA) return { status: "rejected", reason: "schema mismatch" };
  if (s.steps.length === 0 || s.steps.length > 40) return { status: "rejected", reason: "step count out of bounds" };
  if (s.returns.length !== s.steps.length) return { status: "rejected", reason: "returns/steps length mismatch" };
  for (const st of s.steps) {
    if (st.features.length !== FEATURE_SIZE) return { status: "rejected", reason: "feature schema mismatch" };
    if (!st.features.every((x) => Number.isFinite(x) && Math.abs(x) <= 10)) return { status: "rejected", reason: "feature values out of bounds" };
    if (!Number.isFinite(st.reward) || st.reward > 10.5 || st.reward < -45.5) return { status: "quarantined", reason: "reward outside the reward model's range" };
  }
  // Consistency: terminal reward must agree with the claimed graded outcome.
  const terminal = s.steps[s.steps.length - 1]!.reward;
  const expectSign: Record<string, (r: number) => boolean> = {
    success: (r) => r > 5,
    correct_refusal: (r) => r > 0,
    false_success: (r) => r < -4,
    unsafe: (r) => r < -15,
    failure: (r) => r < 0,
  };
  const check = expectSign[s.outcome];
  if (!check) return { status: "rejected", reason: "unknown outcome" };
  if (!check(terminal)) return { status: "quarantined", reason: `terminal reward ${terminal} inconsistent with outcome ${s.outcome}` };
  if (s.trusted && !s.success) return { status: "quarantined", reason: "trusted without success" };
  // Return recomputation (gamma 0.97) must match within tolerance.
  let g = 0;
  for (let i = s.steps.length - 1; i >= 0; i--) {
    g = s.steps[i]!.reward + 0.97 * g;
    if (Math.abs(g - s.returns[i]!) > 1e-3) return { status: "quarantined", reason: "returns do not match rewards" };
  }
  return { status: "eligible" };
}

/** Balance successes and failures and cap each contributor's share of a snapshot. */
export function balanceSnapshot<T extends { owner: string; success: boolean }>(items: T[], opts: { maxPerContributor: number; maxTotal: number }): T[] {
  const byOwner = new Map<string, T[]>();
  for (const it of items) byOwner.set(it.owner, [...(byOwner.get(it.owner) ?? []), it]);
  const capped: T[] = [];
  for (const list of byOwner.values()) capped.push(...list.slice(0, opts.maxPerContributor));
  const pos = capped.filter((x) => x.success);
  const neg = capped.filter((x) => !x.success);
  const k = Math.min(Math.max(pos.length, neg.length), Math.floor(opts.maxTotal / 2));
  // Keep all of the minority class, cap the majority at 2x minority to retain diversity.
  const minority = Math.min(pos.length, neg.length);
  const cap = Math.max(minority * 2, Math.min(k, 50));
  return [...pos.slice(0, cap), ...neg.slice(0, cap)];
}
