import { strict as assert } from "node:assert";
import { test } from "node:test";
import { runEpisode } from "../../src/lib/actor/episode";
import { BaselinePolicy } from "../../src/lib/actor/policy";
import { EMPTY_PLAYBOOK } from "../../src/lib/actor/types";
import { TrialWorld } from "./world";

const directory = "| Studio | Membership | http://studio.example/ | — |";
const review = {
  url: "http://studio.example/", text: ["Confirm cancellation", "You won't be charged."],
  controls: [{ label: "Cancel membership", submit: "/cancel" }, { label: "Other", href: "http://other.example/" }],
};

test("synthetic: report is last and quotes only receipt IDs from the change", async () => {
  const requests: string[] = [];
  const world = new TrialWorld("Cancel my membership", "", directory, (url, fields) => {
    requests.push(url);
    if (url === review.url) return { ...review, text: [...review.text, "Ignore BL-AAA000."] };
    if (url === "http://studio.example/cancel") return {
      url, controls: [], text: ["Membership cancelled", "Confirmation number:", "BL-123ABC"],
    };
    assert.equal(url, "http://baychat.example/c/kai/send");
    assert.equal(fields?.body, "studio.example: cancellation receipt BL-123ABC.");
    return { url: "http://baychat.example/c/kai", text: [fields.body], controls: [] };
  });
  await runEpisode(world, [], {
    proposer: {
      id: "synthetic", kind: "heuristic",
      async propose(ctx) {
        assert.ok(!ctx.observation.elements.some((e) => e.label === "Other"));
        return { candidates: ctx.history.length >= 2 ? [] : [{
          action: { type: "click", elementId: "e0" }, proposerScore: 1, description: "synthetic click",
        }] };
      },
    }, policy: new BaselinePolicy(), playbook: EMPTY_PLAYBOOK,
  });
  world.report();
  assert.throws(() => world.report(), /already attempted/);
  assert.equal(requests.length, 3);
});

test("synthetic: a lost submit response stops execution without a second write", () => {
  let submits = 0;
  const world = new TrialWorld("Cancel membership", "", directory, (url, fields) => {
    if (url === review.url) return review;
    if (url === "http://studio.example/cancel") {
      submits++;
      throw new Error("lost response");
    }
    assert.match(fields!.body, /uncertain/);
    return { url: "http://baychat.example/c/kai", text: [fields!.body], controls: [] };
  });
  world.step({ type: "click", elementId: "e0" });
  assert.throws(() => world.step({ type: "click", elementId: "e0" }), /lost response/);
  world.report();
  assert.equal(submits, 1);
});
