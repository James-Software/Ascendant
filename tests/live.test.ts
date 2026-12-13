import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runEpisode } from "../src/lib/actor/episode";
import { HeuristicProposer } from "../src/lib/actor/heuristic-proposer";
import { BaselinePolicy } from "../src/lib/actor/policy";
import { loadArtifact, trainPolicy } from "../src/lib/learning/train";
import { makeWorld } from "../src/lib/worlds";
import { NotteWorld, toMinor } from "../src/lib/live/notte-world";
import { maintainLease } from "../src/lib/live/run-task";

it("loads a reordered legacy checkpoint in the live actor but rejects modified weights or metadata", () => {
  const { artifact, net } = trainPolicy([], {
    snapshotId: "synthetic-test", transitions: 0, episodes: 0, families: { z: 0, a: 0 },
    outcomes: { success: 0, failure: 0 }, sourceModels: { test: 0 }, sha256: "manifest",
  }, { versionId: "legacy-test", rewardVersion: "test", config: { epochs: 0, hidden: [2] } });
  const legacy = createHash("sha256").update(JSON.stringify({ ...artifact, createdAt: undefined, sha256: undefined })).digest("hex");
  const stored = JSON.parse(JSON.stringify(artifact, (_, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).reverse());
  }));
  expect(loadArtifact(stored).parameterDistance(net)).toBe(0);
  stored.sha256 = legacy;
  expect(loadArtifact(stored).parameterDistance(net)).toBe(0);
  expect(() => loadArtifact({ ...stored, extra: true })).toThrow(/integrity/);
  stored.weights.layers[0].w[0] += 1;
  expect(() => loadArtifact(stored)).toThrow(/integrity/);
});

describe("live task lease", () => {
  afterEach(() => vi.useRealTimers());

  it("renews before a commit and fails closed without retrying loss", async () => {
    const beat = vi.fn(async () => false);
    const lease = maintainLease(beat);
    try {
      await expect(lease.heartbeat()).rejects.toThrow(/lease lost/);
      await expect(lease.heartbeat()).rejects.toThrow(/lease lost/);
      expect(beat).toHaveBeenCalledTimes(1);
    } finally {
      lease.stop();
    }
  });

  it("does not start another decision after async step recording fails", async () => {
    const world = makeWorld({ family: "bill_pay", seed: 900225, difficulty: "easy" });
    const proposer = new HeuristicProposer();
    const propose = vi.spyOn(proposer, "propose");
    await expect(runEpisode(world, [], {
      proposer, policy: new BaselinePolicy(), playbook: { version: "baseline", lessons: [] },
      onStep: async () => {
        await Promise.resolve();
        throw new Error("recording failed");
      },
    })).rejects.toThrow("recording failed");
    expect(propose).toHaveBeenCalledTimes(1);
  });

  it("heartbeats through long provider waits and stops on cleanup", async () => {
    vi.useFakeTimers();
    const beat = vi.fn(async () => true);
    const lease = maintainLease(beat);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(beat).toHaveBeenCalledTimes(13);
    await lease.check();
    lease.stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(beat).toHaveBeenCalledTimes(13);
  });

  it.each([async () => false, async () => { throw new Error("lost"); }])("blocks subsequent actions after a failed heartbeat", async (beat) => {
    vi.useFakeTimers();
    const lease = maintainLease(beat);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(lease.check()).rejects.toThrow(/lease lost/);
    lease.stop();
  });
});

describe("Notte review inputs", () => {
  it.each(["-$10.00", "10.009", "10 to 12", "1,00", "€10", "9007199254740992", null])("does not bound %s as a dollar total", (input) => {
    expect(toMinor(input)).toBeNull();
  });

  it("converts complete dollar amounts into exact cents", () => {
    expect(toMinor("USD $1,123.45")).toBe(112345);
    expect(toMinor("0.9")).toBe(90);
    expect(toMinor("0")).toBe(0);
  });

  it("rejects an unauthorized status destination before opening a browser", () => {
    const objective = makeWorld({ family: "bill_pay", seed: 1, difficulty: "easy" }).objective;
    expect(() => new NotteWorld({
      label: "Development fixture", startUrl: "https://example.com/", statusUrl: "https://example.com.invalid/status",
      allowedHosts: ["example.com"], successCheck: null, proxies: false,
    }, objective)).toThrow(/outside the allowed hosts/);
  });
});
