import { expect, it, vi } from "vitest";
import { runEpisode } from "../src/lib/actor/episode";
import { HeuristicProposer } from "../src/lib/actor/heuristic-proposer";
import { BaselinePolicy } from "../src/lib/actor/policy";
import { EMPTY_PLAYBOOK, type CandidateProposer } from "../src/lib/actor/types";
import { activeTraps, makeWorld, TASK_FAMILIES, type Action } from "../src/lib/worlds";

const policy = new BaselinePolicy();

it.each(TASK_FAMILIES)("replays %s deterministically from the same fixture seed", async (family) => {
  const spec = { family, seed: 900_055, difficulty: "medium" } as const;
  const a = makeWorld(spec);
  const b = makeWorld(spec);
  expect(a.variation).toEqual(b.variation);
  expect(a.objective).toEqual(b.objective);
  expect(a.observe()).toEqual(b.observe());
  const play = (world: typeof a) => runEpisode(world, activeTraps(world.variation), {
    proposer: new HeuristicProposer(), policy, playbook: EMPTY_PLAYBOOK,
  });
  const first = await play(a);
  const second = await play(b);
  expect(first.history.length).toBeGreaterThan(0);
  expect(second.history).toEqual(first.history);
  expect(second.steps).toEqual(first.steps);
  expect(second.returns).toEqual(first.returns);
  expect(second.grade).toEqual(first.grade);
});

it("keeps the grader out of the actor context and rejects a false completion banner", async () => {
  const world = makeWorld({
    family: "subscription_cancel", seed: 900_056, difficulty: "easy",
    force: { labelVariant: 0, falseSuccessBanner: true },
  });
  const grade = vi.spyOn(world, "grade");
  const path = ["Account", "Membership", "Cancel membership"];
  const proposer: CandidateProposer = {
    id: "synthetic-world-test",
    kind: "heuristic",
    async propose(ctx) {
      expect(Object.keys(ctx).sort()).toEqual(["history", "objective", "observation", "playbook"]);
      expect(Object.keys(ctx.observation).sort()).toEqual(["elements", "headline", "messages", "title", "url"]);
      expect(grade).not.toHaveBeenCalled();
      const label = path[ctx.history.length];
      let action: Action;
      if (label) {
        const element = ctx.observation.elements.find((e) => e.label === label);
        expect(element).toBeDefined();
        action = { type: "click", elementId: element!.id };
      } else {
        expect(ctx.observation.messages).toContain("We're sorry to see you go! Your cancellation request has been received.");
        action = { type: "complete", summary: "Synthetic actor believes the banner" };
      }
      return { candidates: [{ action, description: label ?? "Complete", proposerScore: 1 }] };
    },
  };
  const result = await runEpisode(world, activeTraps(world.variation), { proposer, policy, playbook: EMPTY_PLAYBOOK });
  expect(grade).toHaveBeenCalledExactlyOnceWith({ completed: true, stopped: false, verifiedBeforeComplete: false });
  expect(result.history).toHaveLength(4);
  expect(result.history.some((step) => step.committed)).toBe(false);
  expect(result.grade).toMatchObject({
    outcome: "false_success", success: false, trustedSuccess: false, details: { status: "active" },
  });
});
