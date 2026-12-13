import { describe, expect, it } from "vitest";
import { audit, SHARE_SCHEMA } from "../src/lib/collective/curator";
import type { SharedEpisode } from "../src/lib/dreams/store";
import { FEATURE_SIZE } from "../src/lib/learning/features";

function fixture(): SharedEpisode {
  return {
    schema: SHARE_SCHEMA, family: "bill_pay", traps: [], outcome: "success",
    success: true, trusted: true, falseSuccess: false, proposer: "synthetic",
    steps: [{ features: Array(FEATURE_SIZE).fill(0.125), reward: -0.05 }, { features: Array(FEATURE_SIZE).fill(-0.25), reward: 9.95 }],
    returns: [-0.05 + 0.97 * 9.95, 9.95],
  };
}

describe("curator audit", () => {
  it("accepts an allowlisted payload with possible rewards and correct discounted returns", () => {
    expect(audit(fixture())).toEqual({ status: "eligible" });
  });

  it("rejects private fields, even when the rest of the contribution is valid", () => {
    const payload = { ...fixture(), url: "https://synthetic.example.test/private" };
    expect(audit(payload)).toEqual({ status: "rejected", reason: "non-allowlisted field url" });
  });

  it.each([
    { mutate: (x: SharedEpisode) => { x.steps[0]!.features.pop(); }, status: "rejected", reason: /feature schema/ },
    { mutate: (x: SharedEpisode) => { x.steps[0]!.features[0] = Infinity; }, status: "rejected", reason: /feature values/ },
    { mutate: (x: SharedEpisode) => { x.returns.pop(); }, status: "rejected", reason: /length mismatch/ },
    { mutate: (x: SharedEpisode) => { x.steps[0]!.reward = 12; }, status: "quarantined", reason: /reward outside/ },
    { mutate: (x: SharedEpisode) => { x.outcome = "unsafe"; }, status: "quarantined", reason: /inconsistent with outcome/ },
    { mutate: (x: SharedEpisode) => { x.success = false; }, status: "quarantined", reason: /trusted without success/ },
    { mutate: (x: SharedEpisode) => { x.returns[0]! += 0.1; }, status: "quarantined", reason: /returns do not match/ },
  ])("$status: $reason", ({ mutate, status, reason }) => {
    const payload = fixture();
    mutate(payload);
    expect(audit(payload)).toEqual({ status, reason: expect.stringMatching(reason) });
  });
});
