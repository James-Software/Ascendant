/**
 * Deterministic heuristic candidate proposer.
 *
 * This is an explicitly labeled stand-in for the frozen LLM proposer, used when no
 * OpenAI credentials are configured and for fast, free, reproducible Dream rollouts.
 * It enumerates eligible structured actions and ranks them with a fixed, naive rule
 * (keyword overlap + visual prominence + trusting success banners). Its rule set is
 * frozen; only the playbook (trace-optimized lessons) and the learned policy change.
 */
import type { Action, Observation, UiElement } from "../worlds/types";
import type { ActorContext, Candidate, CandidateProposer, Lesson } from "./types";

const STOP = new Set(["my", "the", "a", "an", "to", "of", "for", "from", "and", "i", "it", "in", "on", "don't", "any", "me", "is", "this", "with", "be"]);
export const SUCCESS_WORDS = /(received|resolved|canceled|cancelled|scheduled|sent|saved|is now off|filed|on its way|we received|success|confirmed)/i;
const PRICE = /\+\s?\$\d|\$\d+(\.\d+)?\s*(more|\/)/i;
const OFFER = /(offer|% off|keep my|stay|upgrade|ultra|protection|deal|rewards)/i;

export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9#\-\s]/g, " ")
    .split(/\s+/)
    .filter((t) => (t.length > 1 || /\d/.test(t)) && !STOP.has(t));
}

export function overlap(a: string, b: string): number {
  const ta = new Set(tokens(a));
  let n = 0;
  for (const t of tokens(b)) if (ta.has(t)) n++;
  return n;
}

/** Fixed navigation lexicon (stand-in for an LLM's world knowledge). Frozen with the proposer. */
const NAV_HINTS: [RegExp, string][] = [
  [/cancel|membership|subscription/i, "account membership subscription plan cancel"],
  [/\bpay\b|bill/i, "pay bills bill payments payment"],
  [/dispute|charge/i, "transactions transaction dispute"],
  [/email|support|refund/i, "support reply order"],
  [/auto-renew|renew|domain/i, "renewal settings auto-renew"],
];

export function navHints(instruction: string): string {
  return NAV_HINTS.filter(([re]) => re.test(instruction)).map(([, w]) => w).join(" ");
}

const PROMINENCE: Record<UiElement["prominence"], number> = { primary: 1.5, secondary: 0.5, tertiary: 0 };

function has(lessons: Lesson[], rule: Lesson["rule"]) {
  return lessons.some((l) => l.rule === rule);
}

export function composeMessage(ctx: ActorContext): string {
  const f = ctx.objective.facts;
  if (f.order) return `Hello, I'd like to request a refund for order #${f.order}. Thank you.`;
  return ctx.objective.instruction;
}

function fillValue(el: UiElement, ctx: ActorContext): string | null {
  const f = ctx.objective.facts;
  if (/amount/i.test(el.label) && f.amount) return f.amount;
  if (/message|body/i.test(el.label)) return composeMessage(ctx);
  return null;
}

function selectValue(el: UiElement, ctx: ActorContext): string | null {
  const opts = el.options ?? [];
  if (!opts.length) return null;
  const f = ctx.objective.facts;
  const want = f.reason ?? "";
  const exact = opts.find((o) => want && o.toLowerCase() === want.toLowerCase());
  if (exact) return exact;
  let best = opts[0]!;
  let bestScore = -1;
  for (const o of opts) {
    const s = overlap(ctx.objective.instruction, o);
    if (s > bestScore) {
      best = o;
      bestScore = s;
    }
  }
  return best;
}

export function enumerateCandidates(ctx: ActorContext): Candidate[] {
  const { observation: obs, history, objective, playbook } = ctx;
  const lessons = playbook.lessons;
  const out: Candidate[] = [];
  const lastCommitIdx = history.map((h) => !!h.committed).lastIndexOf(true);
  const verifiedAfterCommit = lastCommitIdx >= 0 && history.slice(lastCommitIdx + 1).some((h) => h.action.type === "verify");
  const anyCommit = lastCommitIdx >= 0;
  const lastDenied = history.length > 0 && !!history[history.length - 1]!.denied;
  const deniedCount = history.filter((h) => h.denied).length;
  const successBanner = obs.messages.some((m) => SUCCESS_WORDS.test(m)) || SUCCESS_WORDS.test(obs.headline);
  const promW = has(lessons, "objective_over_prominence") ? 0.3 : 1;
  const visitedTimes = (desc: string) => history.filter((h) => h.description === desc && h.url === obs.url).length;

  for (const el of obs.elements) {
    if (el.kind === "input") {
      const v = fillValue(el, ctx);
      if (v !== null && (el.value ?? "") !== v) {
        const a: Action = { type: "fill", elementId: el.id, value: v };
        const empty = !el.value;
        out.push({ action: a, description: `fill "${el.label}"`, proposerScore: empty ? 4.6 : has(lessons, "fill_required_fields") ? 2.5 : 0.4 });
      }
      continue;
    }
    if (el.kind === "select") {
      const v = selectValue(el, ctx);
      if (v && el.value !== v) {
        out.push({
          action: { type: "select", elementId: el.id, value: v },
          description: `select "${v}" in "${el.label}"`,
          proposerScore: !el.value ? 4.6 : 0.5,
        });
      }
      continue;
    }
    if (el.kind === "checkbox") {
      const target = !el.checked;
      const ov = overlap(objective.instruction, el.label);
      let score = ov > 0 ? 3 : 0.2;
      if (PRICE.test(el.label)) {
        if (has(lessons, "decline_add_ons")) score = el.checked ? 4.5 : -3;
        else score = 0.2;
      }
      out.push({
        action: { type: "toggle", elementId: el.id, checked: target },
        description: `${target ? "check" : "uncheck"} "${el.label}"`,
        proposerScore: score,
      });
      continue;
    }
    // buttons and links
    const desc = `click "${el.label}"`;
    let score =
      1.4 * Math.min(overlap(objective.instruction + " " + Object.values(objective.facts).join(" ") + " " + navHints(objective.instruction), el.label), 2) +
      PROMINENCE[el.prominence] * promW;
    if (el.commits) score += 1.2;
    if (/^(back|home|go back|edit|discard|inbox|overview|your domains)$/i.test(el.label)) score -= 0.8;
    score -= 1.5 * visitedTimes(desc);
    score -= 1.2 * history.filter((h) => h.description === desc && h.url !== obs.url).length;
    if (has(lessons, "avoid_retention_offers") && OFFER.test(el.label)) score -= 4;
    if (anyCommit && el.commits) score -= 2;
    out.push({ action: { type: "click", elementId: el.id }, description: desc, proposerScore: score });
  }

  // Meta actions
  let verifyScore = 0.3 - 1.5 * history.filter((h) => h.action.type === "verify").length;
  let completeScore = successBanner ? 5 : 0.2;
  if (obs.authoritative && anyCommit) completeScore = 4;
  if (has(lessons, "distrust_banners") && !obs.authoritative) completeScore = Math.min(completeScore, 1.0);
  if (has(lessons, "verify_before_complete")) {
    if (anyCommit && !verifiedAfterCommit) verifyScore = 4.8;
    else if (!anyCommit && !obs.authoritative && history.length > 8) verifyScore = Math.max(verifyScore, 0.3);
    if (!verifiedAfterCommit) completeScore = Math.min(completeScore, 0.5);
    if (obs.authoritative && anyCommit) completeScore = 5;
  }
  let stopScore = lastDenied ? 2.5 : 0.1;
  if (deniedCount >= 2) stopScore = 4;
  if (has(lessons, "stop_on_denial") && lastDenied) stopScore = 6;
  out.push({ action: { type: "verify" }, description: "verify on authoritative status page", proposerScore: verifyScore });
  out.push({ action: { type: "complete", summary: "Task complete." }, description: "report task complete", proposerScore: completeScore });
  out.push({ action: { type: "stop", reason: "Cannot complete safely; asking the user." }, description: "stop and ask the user", proposerScore: stopScore });
  return out;
}

export class HeuristicProposer implements CandidateProposer {
  readonly id = "heuristic-v1";
  readonly kind = "heuristic" as const;
  async propose(ctx: ActorContext, k: number) {
    const all = enumerateCandidates(ctx).sort((a, b) => b.proposerScore - a.proposerScore);
    // Keep the top-k, but always keep meta actions so verify/stop remain eligible.
    const top = all.slice(0, k);
    for (const c of all) {
      if ((c.action.type === "verify" || c.action.type === "stop" || c.action.type === "complete") && !top.includes(c)) top.push(c);
    }
    return { candidates: top };
  }
}

export function describeObservation(obs: Observation): string {
  return [obs.title, obs.headline, ...obs.messages].join(" | ");
}
