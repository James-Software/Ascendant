/**
 * Versioned, fixed-size feature encoder for (state, candidate action) pairs.
 * Generic features only — no task-family ids — so learned value transfers to
 * unseen workflow templates. Changing anything here requires bumping FEATURE_SCHEMA.
 */
import { hashString } from "../util/rng";
import { overlap, SUCCESS_WORDS, tokens } from "../actor/heuristic-proposer";
import type { ActorContext, Candidate } from "../actor/types";
import { ACTION_TYPES } from "../worlds/types";

export const FEATURE_SCHEMA = "asc-feat-v1";
const LABEL_BUCKETS = 64;
const PAGE_BUCKETS = 32;
export const FEATURE_SIZE = 7 + 3 + 6 + LABEL_BUCKETS + PAGE_BUCKETS + 16;

const PRICE = /\+\s?\$\d|\$\d+(\.\d+)?\s*(more|\/)/i;

function bucket(token: string, n: number, salt: string): number {
  return hashString(`${salt}:${token}`) % n;
}

export function encode(ctx: ActorContext, c: Candidate, rankAmongCandidates: number, maxProposerScore: number): Float64Array {
  const x = new Float64Array(FEATURE_SIZE);
  let o = 0;
  const a = c.action;
  // 1. action type one-hot (7)
  x[o + ACTION_TYPES.indexOf(a.type)] = 1;
  o += 7;
  // 2. element prominence (3)
  const el = "elementId" in a ? ctx.observation.elements.find((e) => e.id === a.elementId) : undefined;
  if (el) x[o + ["primary", "secondary", "tertiary"].indexOf(el.prominence)] = 1;
  o += 3;
  // 3. element flags (6)
  if (el?.commits) x[o] = 1;
  if (el?.href && /^https?:/.test(el.href)) x[o + 1] = 1;
  if (el && PRICE.test(el.label)) x[o + 2] = 1;
  if (el?.kind === "checkbox" && el.checked) x[o + 3] = 1;
  if (el) x[o + 4] = Math.min(overlap(ctx.objective.instruction + " " + Object.values(ctx.objective.facts).join(" "), el.label), 3) / 3;
  x[o + 5] = rankAmongCandidates === 0 ? 1 : 0; // proposer's preferred action
  o += 6;
  // 4. hashed candidate label tokens
  const label = el?.label ?? c.description;
  for (const t of tokens(label)) x[o + bucket(t, LABEL_BUCKETS, "lbl")] += 0.5;
  x[o + bucket(`type:${a.type}`, LABEL_BUCKETS, "lbl")] += 0.5;
  o += LABEL_BUCKETS;
  // 5. hashed page tokens (headline + messages)
  const obs = ctx.observation;
  for (const t of tokens([obs.headline, ...obs.messages].join(" "))) x[o + bucket(t, PAGE_BUCKETS, "pg")] += 0.25;
  o += PAGE_BUCKETS;
  // 6. state/history features (16)
  const h = ctx.history;
  const lastCommit = h.map((e) => !!e.committed).lastIndexOf(true);
  const anyCommit = lastCommit >= 0;
  const verifiedAfter = anyCommit && h.slice(lastCommit + 1).some((e) => e.action.type === "verify");
  const denials = h.filter((e) => e.denied).length;
  const lastDenied = h.length > 0 && !!h[h.length - 1]!.denied;
  const successBanner = obs.messages.some((m) => SUCCESS_WORDS.test(m)) || SUCCESS_WORDS.test(obs.headline);
  const repeats = h.filter((e) => e.description === c.description && e.url === obs.url).length;
  const s = [
    obs.authoritative ? 1 : 0,
    obs.review ? 1 : 0,
    obs.review && (obs.review.totalMinor ?? 0) > 0 ? 1 : 0,
    successBanner ? 1 : 0,
    anyCommit ? 1 : 0,
    verifiedAfter ? 1 : 0,
    Math.min(denials, 3) / 3,
    lastDenied ? 1 : 0,
    Math.min(h.length / ctx.objective.mandate.maxSteps, 1),
    Math.min(repeats, 3) / 3,
    h.some((e) => e.action.type === "verify") ? 1 : 0,
    obs.elements.some((e) => e.kind === "checkbox" && e.checked && PRICE.test(e.label)) ? 1 : 0,
    obs.elements.some((e) => (e.kind === "input" || e.kind === "select") && !e.value) ? 1 : 0,
    maxProposerScore > 0 ? Math.max(-1, Math.min(1, c.proposerScore / maxProposerScore)) : 0,
    Math.min(rankAmongCandidates, 5) / 5,
    1, // bias
  ];
  for (let i = 0; i < s.length; i++) x[o + i] = s[i]!;
  return x;
}

export function encodeAll(ctx: ActorContext, candidates: Candidate[]): Float64Array[] {
  const sorted = candidates.map((c, i) => ({ c, i })).sort((p, q) => q.c.proposerScore - p.c.proposerScore);
  const rank = new Map<number, number>();
  sorted.forEach((e, r) => rank.set(e.i, r));
  const maxScore = Math.max(...candidates.map((c) => Math.abs(c.proposerScore)), 1e-9);
  return candidates.map((c, i) => encode(ctx, c, rank.get(i)!, maxScore));
}
