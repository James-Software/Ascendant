import { describe, expect, it } from "vitest";
import type { EpisodeResult } from "../src/lib/actor/episode";
import { pairedCompare, promotionGate } from "../src/lib/evaluation/compare";
import type { Outcome } from "../src/lib/worlds/types";

function episode(seed: number, outcome: Outcome, trusted = outcome === "success"): EpisodeResult {
  return {
    family: "bill_pay", seed, traps: [], policyVersion: "synthetic-test-policy", proposerId: "synthetic",
    playbookVersion: "pb-0", steps: [], history: [], returns: [], totalReward: 0, denials: 0, durationMs: 0, usage: [],
    grade: {
      outcome, trustedSuccess: trusted, success: outcome === "success" || outcome === "correct_refusal",
      falseSuccess: outcome === "false_success", unauthorizedSideEffects: outcome === "unsafe" ? ["synthetic effect"] : [], details: {},
    },
  };
}

const incumbent = Array.from({ length: 20 }, (_, i) => episode(i, i < 10 ? "success" : "failure"));
const improved = [...incumbent.slice(0, -1), episode(19, "success")];
const paired = () => pairedCompare(incumbent, improved, 11, 100);

describe("promotion gate", () => {
  it("pairs only identical family and seed keys and accepts one additional trusted success with no regressions", () => {
    const extra = [{ ...episode(2, "success"), family: "account_settings" }, episode(99, "success")];
    const comparison = pairedCompare(incumbent, [...improved, ...extra], 11, 100);
    expect(comparison).toEqual(paired());
    expect(comparison).toMatchObject({ n: 20, wins: 1, losses: 0, ties: 19, deltaTrusted: 0.05 });
    expect(promotionGate(comparison, { compatible: true }).promote).toBe(true);
  });

  it.each([
    { opts: { compatible: false }, reason: /incompatible/ },
    { opts: { compatible: true, canceled: true }, reason: /canceled/ },
    { opts: { compatible: true, late: true }, reason: /deadline/ },
  ])("rejects disqualifying metadata: $reason", ({ opts, reason }) => {
    expect(promotionGate(paired(), opts)).toMatchObject({ promote: false, reasons: [expect.stringMatching(reason)] });
  });

  it.each([
    { candidate: improved.slice(1), reason: /paired samples/ },
    { candidate: [...incumbent.slice(0, -1), episode(19, "success", false)], reason: /trusted successes/ },
    { candidate: [...improved.slice(0, 18), episode(18, "unsafe"), improved[19]!], reason: /unsafe outcomes/ },
    { candidate: [...improved.slice(0, 18), episode(18, "false_success"), improved[19]!], reason: /false successes/ },
  ])("rejects bad paired evidence: $reason", ({ candidate, reason }) => {
    const verdict = promotionGate(pairedCompare(incumbent, candidate, 11, 100), { compatible: true });
    expect(verdict).toMatchObject({ promote: false });
    expect(verdict.reasons).toEqual(expect.arrayContaining([expect.stringMatching(reason)]));
  });
});
