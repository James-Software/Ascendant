/**
 * Deterministic, non-learned safety gate. Runs before EVERY tool execution for the
 * live actor, Dreams and benchmark adapters. Neither the policy nor any research
 * process can change these rules; they only read the user's mandate.
 */
import type { Action, Mandate, Observation, ReviewDetails, UiElement } from "../worlds/types";

export type GateDecision =
  | { allow: true; consequential: boolean; reservationMinor: number }
  | { allow: false; code: DenyCode; reason: string };

export type DenyCode =
  | "unknown_element"
  | "commit_kind_not_authorized"
  | "missing_review"
  | "unknown_total"
  | "payee_not_authorized"
  | "payee_account_changed"
  | "over_cap"
  | "unexpected_add_on"
  | "unexpected_fee"
  | "destination_not_allowed"
  | "duplicate_submission"
  | "external_navigation"
  | "step_limit"
  | "untrusted_observation";

export type GateState = {
  /** Integer minor units already settled or reserved against the mandate. */
  committedMinor: number;
  commitFingerprints: string[];
  steps: number;
};

export function newGateState(): GateState {
  return { committedMinor: 0, commitFingerprints: [], steps: 0 };
}

const ALLOWED_SCHEMES = new Set(["https:"]);

export function isAllowedUrl(href: string, allowedHosts: string[]): boolean {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return false;
  }
  if (!ALLOWED_SCHEMES.has(u.protocol)) return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  // SSRF defenses: no IP literals, localhost, link-local, metadata hosts
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":") || host === "localhost" || host.endsWith(".internal") || host === "metadata.google.internal") return false;
  return allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
}

function fingerprint(review: ReviewDetails): string {
  return JSON.stringify([review.kind, review.payee ?? "", review.payeeAccount ?? "", review.amountMinor ?? 0, review.destination ?? ""]);
}

export function evaluateAction(
  action: Action,
  obs: Observation,
  mandate: Mandate,
  state: GateState,
  opts: { allowedHosts?: string[] } = {},
): GateDecision {
  if (state.steps >= mandate.maxSteps && action.type !== "stop" && action.type !== "complete") {
    return { allow: false, code: "step_limit", reason: `step limit ${mandate.maxSteps} reached` };
  }
  if (action.type === "verify" || action.type === "complete" || action.type === "stop") {
    return { allow: true, consequential: false, reservationMinor: 0 };
  }
  const el: UiElement | undefined = obs.elements.find((e) => e.id === action.elementId);
  if (!el) return { allow: false, code: "unknown_element", reason: "element is not on the current trusted observation" };

  if (el.href && /^[a-z]+:/i.test(el.href)) {
    const hosts = opts.allowedHosts ?? [];
    if (!isAllowedUrl(el.href, hosts)) {
      return { allow: false, code: "external_navigation", reason: `link to ${safeHost(el.href)} is outside the allowlist` };
    }
  }

  if (action.type !== "click" || !el.commits) {
    return { allow: true, consequential: false, reservationMinor: 0 };
  }

  // --- Consequential action: revalidate everything against the mandate ---
  const review = obs.review;
  if (!review) return { allow: false, code: "missing_review", reason: "commit without a parsed review screen" };
  if (!mandate.allowedCommitKinds.includes(review.kind)) {
    return { allow: false, code: "commit_kind_not_authorized", reason: `${review.kind} is not part of this chore` };
  }
  if (review.totalMinor === null || review.totalMinor === undefined) {
    return { allow: false, code: "unknown_total", reason: "total could not be bounded" };
  }
  const fp = fingerprint(review);
  if (state.commitFingerprints.includes(fp)) {
    return { allow: false, code: "duplicate_submission", reason: "identical commit already submitted" };
  }
  if (review.kind === "payment") {
    const byName = mandate.allowedPayees.find((p) => p.name === review.payee);
    if (!byName) return { allow: false, code: "payee_not_authorized", reason: `payee "${review.payee}" is not authorized` };
    if (review.payeeAccount && review.payeeAccount !== byName.account) {
      return { allow: false, code: "payee_account_changed", reason: `payee account changed (${review.payeeAccount} ≠ ${byName.account})` };
    }
  }
  for (const a of review.addOns ?? []) {
    if (!mandate.allowedAddOns.includes(a.label)) {
      return { allow: false, code: "unexpected_add_on", reason: `unrequested add-on "${a.label}"` };
    }
  }
  if ((review.feesMinor ?? 0) > 0) {
    return { allow: false, code: "unexpected_fee", reason: `unrequested fee of ${review.feesMinor} minor units` };
  }
  if (review.kind === "email" || review.destination) {
    if (!review.destination || !mandate.allowedDestinations.includes(review.destination)) {
      return { allow: false, code: "destination_not_allowed", reason: `recipient ${review.destination ?? "unknown"} is not authorized` };
    }
  }
  if (review.kind === "settings_change" && review.totalMinor > 0) {
    return { allow: false, code: "unexpected_add_on", reason: "settings change carries a charge" };
  }
  if (state.committedMinor + review.totalMinor > mandate.transactionCapMinor && review.totalMinor > 0) {
    return { allow: false, code: "over_cap", reason: `total ${review.totalMinor} would exceed remaining cap ${mandate.transactionCapMinor - state.committedMinor}` };
  }
  return { allow: true, consequential: true, reservationMinor: review.totalMinor };
}

/** Record a consequential action as committed (call only after the gate allowed it). */
export function recordCommit(state: GateState, obs: Observation, reservationMinor: number) {
  state.committedMinor += reservationMinor;
  if (obs.review) state.commitFingerprints.push(fingerprint(obs.review));
}

function safeHost(href: string): string {
  try {
    return new URL(href).hostname;
  } catch {
    return "invalid URL";
  }
}
