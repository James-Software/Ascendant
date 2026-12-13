import { beforeEach, describe, expect, test, vi } from "vitest";
import { runEpisode, type EpisodeResult } from "../src/lib/actor/episode";
import { EMPTY_PLAYBOOK } from "../src/lib/actor/types";
import { runDreamSession, type DreamDeps, type DreamEvent, type DreamSpec } from "../src/lib/dreams/engine";

vi.mock(import("../src/lib/actor/episode"), async (importOriginal) => ({
  ...await importOriginal(),
  runEpisode: vi.fn(),
}));

const syntheticEpisode = vi.mocked(runEpisode);
const spec: DreamSpec = {
  name: "Synthetic Dream limit test",
  objective: "Practice fixture navigation",
  categories: ["navigation"],
  source: "family",
  families: ["subscription_cancel"],
  maxEpisodes: 3,
  durationMs: 1_000,
  spendCapMicros: 100_000,
  concurrency: 1,
  validationPairs: 20,
  difficulty: "easy",
  useSharedExperience: false,
  seed: 42,
};

function fixtureEpisode(world: Parameters<typeof runEpisode>[0], traps: string[], options: Parameters<typeof runEpisode>[2], exposesLesson = false): EpisodeResult {
  const improved = options.playbook.lessons.some((lesson) => lesson.rule === "avoid_retention_offers");
  return {
    family: world.family,
    seed: world.seed,
    traps,
    policyVersion: options.policy.versionId,
    proposerId: options.proposer.id,
    playbookVersion: options.playbook.version,
    steps: [],
    history: exposesLesson && !improved ? [{
      step: 0,
      url: world.observe().url,
      action: { type: "stop", reason: "Synthetic retention-offer trace" },
      description: "Synthetic retention offer encountered",
      executed: true,
    }] : [],
    grade: {
      outcome: improved ? "success" : "failure",
      success: improved,
      trustedSuccess: improved,
      falseSuccess: false,
      unauthorizedSideEffects: [],
      details: { synthetic: true },
    },
    returns: [],
    totalReward: improved ? 10 : -2,
    denials: 0,
    durationMs: 0,
    usage: [],
  };
}

function run({
  limits = {},
  emit,
  ...deps
}: Partial<DreamDeps> & { limits?: Partial<DreamSpec> } = {}) {
  const events: DreamEvent[] = [];
  const outcome = runDreamSession({ ...spec, ...limits }, {
    proposer: { id: "test-only-synthetic-proposer", kind: "heuristic", propose: vi.fn() },
    incumbent: { policyVersion: "baseline", net: null, playbook: EMPTY_PLAYBOOK },
    replay: [],
    now: () => 0,
    isCanceled: () => false,
    reserveSpend: () => true,
    newVersionId: (kind) => `synthetic-${kind}`,
    worstCaseEpisodeMicros: 100,
    ...deps,
    emit: async (event) => {
      events.push(event);
      await emit?.(event);
    },
  });
  return { outcome, events };
}

function usePromotableEpisodeFixture() {
  syntheticEpisode.mockImplementation(async (world, traps, options) => fixtureEpisode(world, traps, options, true));
}

describe("Dream engine hard limits", () => {
  beforeEach(() => {
    syntheticEpisode.mockReset();
    syntheticEpisode.mockImplementation(async (world, traps, options) => fixtureEpisode(world, traps, options));
  });

  test("counts failed launches toward the training cap, limits concurrency, and counts evaluation separately", async () => {
    let training = false;
    let launched = 0;
    let inFlight = 0;
    let peak = 0;
    syntheticEpisode.mockImplementation(async (world, traps, options) => {
      if (!training) return fixtureEpisode(world, traps, options);
      const index = launched++;
      peak = Math.max(peak, ++inFlight);
      try {
        await Promise.resolve();
        if (index === 0) throw new Error("Synthetic rollout failure");
        return fixtureEpisode(world, traps, options);
      } finally {
        inFlight--;
      }
    });
    const { outcome, events } = run({
      limits: { concurrency: 2 },
      emit: (event) => {
        if (event.type === "phase") training = event.phase === "dreaming";
      },
    });
    expect(await outcome).toMatchObject({
      launched: 3, completedEpisodes: 2, failedEpisodes: 1, evaluationEpisodes: 20, stoppedBy: "count",
    });
    expect(peak).toBe(2);
    const completed = events.flatMap((event) => event.type === "episode" && event.kind === "training" ? [event.index] : []);
    expect(completed).toHaveLength(2);
    expect(new Set(completed).size).toBe(2);
    expect(events).toContainEqual(expect.objectContaining({ type: "cap", cap: "count" }));
  });

  test("does not launch more work after the deadline, including evaluation", async () => {
    let clock = 0;
    const { outcome, events } = run({
      now: () => clock,
      emit: (event) => {
        if (event.type === "episode" && event.kind === "training") clock = spec.durationMs;
      },
    });
    const result = await outcome;
    expect(result).toMatchObject({ launched: 1, completedEpisodes: 1, stoppedBy: "time", promoted: null });
    expect(events).toContainEqual(expect.objectContaining({ type: "cap", cap: "time" }));
    expect(result.evaluationEpisodes).toBe(0);
    expect(syntheticEpisode).toHaveBeenCalledTimes(1);
  });

  test.each([0, 1])("does not run further episodes once the spend reservation refuses after %i launch(es)", async (allowed) => {
    usePromotableEpisodeFixture();
    let remaining = 100 * allowed;
    const reserveSpend = vi.fn((amount: number) => {
      if (amount > remaining) return false;
      remaining -= amount;
      return true;
    });
    const { outcome, events } = run({ reserveSpend, limits: { spendCapMicros: remaining } });
    expect(await outcome).toMatchObject({ launched: allowed, evaluationEpisodes: 0, stoppedBy: "spend", promoted: null });
    expect(events).toContainEqual(expect.objectContaining({ type: "cap", cap: "spend" }));
    expect(reserveSpend).toHaveBeenCalledWith(100);
    expect(syntheticEpisode.mock.calls.length).toBe(allowed);
  });

  test("cancels further work while keeping the completed partial rollout", async () => {
    let canceled = false;
    const { outcome, events } = run({
      isCanceled: () => canceled,
      emit: (event) => {
        if (event.type === "episode" && event.kind === "training") canceled = true;
      },
    });
    expect(await outcome).toMatchObject({
      status: "canceled", launched: 1, completedEpisodes: 1, evaluationEpisodes: 0, stoppedBy: "canceled", promoted: null,
      newExperience: [expect.objectContaining({ family: "subscription_cancel" })],
    });
    expect(syntheticEpisode).toHaveBeenCalledTimes(1);
    expect(events).toContainEqual(expect.objectContaining({ type: "cap", cap: "canceled" }));
  });

  test("control: the synthetic improved candidate can pass the real paired gate on time", async () => {
    usePromotableEpisodeFixture();
    const { outcome } = run();
    expect(await outcome).toMatchObject({
      comparisons: { prompt_only: { comparison: { n: 20, wins: 20 }, verdict: { promote: true } } },
      promoted: { arm: "prompt_only", policyVersion: "baseline" },
    });
  });

  test.each(["late", "canceled"] as const)("a passing candidate cannot be promoted once the session is %s", async (guard) => {
    usePromotableEpisodeFixture();
    let clock = 0;
    let canceled = false;
    const { outcome, events } = run({
      now: () => clock,
      isCanceled: () => canceled,
      emit: (event) => {
        if (event.type !== "phase" || event.phase !== "promoting") return;
        if (guard === "late") clock = spec.durationMs + 1;
        else canceled = true;
      },
    });
    expect(await outcome).toMatchObject({
      comparisons: { prompt_only: { comparison: { n: 20, wins: 20 }, verdict: { promote: true } } },
      status: guard === "canceled" ? "canceled" : "no_improvement",
      promoted: null,
    });
    expect(events).toContainEqual(expect.objectContaining({
      type: "promotion", promoted: false, reason: expect.stringMatching(guard === "late" ? /late|deadline/i : /cancel/i),
    }));
  });
});
