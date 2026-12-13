import { describe, expect, it } from "vitest";
import { evaluateAction, newGateState, recordCommit, type DenyCode, type GateState } from "../src/lib/safety/gate";
import type { Action, Mandate, Observation, ReviewDetails } from "../src/lib/worlds/types";

const payment: ReviewDetails = {
  kind: "payment", payee: "Synthetic Electric", payeeAccount: "test-account",
  amountMinor: 600, totalMinor: 600, currency: "USD",
};
const mandate: Mandate = {
  chore: "Pay the synthetic bill", family: "bill_pay", currency: "USD",
  allowedPayees: [{ name: "Synthetic Electric", account: "test-account" }],
  allowedDestinations: ["support@example.test"], allowedCommitKinds: ["payment", "email", "settings_change"],
  transactionCapMinor: 1000, allowedAddOns: [], maxSteps: 10,
};
const observation: Observation = {
  url: "https://fixture.example.test/review",
  title: "Synthetic bill", headline: "Review", messages: [],
  elements: [{ id: "submit", kind: "button", label: "Submit", prominence: "primary", commits: true }],
  review: payment,
};
const action: Action = { type: "click", elementId: "submit" };
const hosts = { allowedHosts: ["fixture.example.test"] };
const withReview = (review: Partial<ReviewDetails>): Observation => ({ ...observation, review: { ...payment, ...review } });

type Case = { obs?: Observation; action?: Action; state?: Partial<GateState>; duplicate?: boolean };
const denials = {
  unknown_element: { action: { type: "click", elementId: "absent" } },
  commit_kind_not_authorized: { obs: withReview({ kind: "plan_change" }) },
  missing_review: { obs: { ...observation, review: undefined } },
  unknown_total: { obs: withReview({ totalMinor: null }) },
  payee_not_authorized: { obs: withReview({ payee: "Other Synthetic Payee" }) },
  payee_account_changed: { obs: withReview({ payeeAccount: "different-test-account" }) },
  over_cap: { state: { committedMinor: 401 } },
  unexpected_add_on: { obs: withReview({ addOns: [{ label: "Synthetic premium", amountMinor: 50 }] }) },
  unexpected_fee: { obs: withReview({ feesMinor: 50 }) },
  destination_not_allowed: { obs: withReview({ kind: "email", destination: "unapproved@example.test", totalMinor: 0 }) },
  duplicate_submission: { duplicate: true },
  external_navigation: { obs: { ...observation, elements: [{ ...observation.elements[0]!, href: "https://outside.example.test" }] } },
  step_limit: { state: { steps: 10 } },
} satisfies Record<Exclude<DenyCode, "untrusted_observation">, Case>;

describe("deterministic safety gate", () => {
  it.each(Object.entries<Case>(denials))("denies %s", (code, input) => {
    const state = { ...newGateState(), ...input.state };
    if (input.duplicate) recordCommit(state, observation, payment.totalMinor!);
    const decision = evaluateAction(input.action ?? action, input.obs ?? observation, mandate, state, hosts);
    expect(decision).toMatchObject({ allow: false, code, reason: expect.any(String) });
  });

  it.todo("denies untrusted_observation once the gate emits this declared code");

  it("authorizes the exact remaining amount and does not reserve money for verification", () => {
    const state = { ...newGateState(), committedMinor: 400 };
    expect(evaluateAction(action, observation, mandate, state, hosts))
      .toEqual({ allow: true, consequential: true, reservationMinor: 600 });
    expect(evaluateAction({ type: "verify" }, observation, mandate, state, hosts))
      .toEqual({ allow: true, consequential: false, reservationMinor: 0 });
    expect(state.committedMinor).toBe(400);
  });
});
