import { HeuristicProposer } from "@/lib/actor/heuristic-proposer";
import { BaselinePolicy } from "@/lib/actor/policy";
import { runEpisode } from "@/lib/actor/episode";
import { EMPTY_PLAYBOOK } from "@/lib/actor/types";
import { makeWorld, sampleVariation, activeTraps, TASK_FAMILIES, seedIn } from "@/lib/worlds";

async function main() {
  const proposer = new HeuristicProposer();
  const policy = new BaselinePolicy();
  for (const family of TASK_FAMILIES) {
    const tally: Record<string, number> = {};
    for (let i = 0; i < 60; i++) {
      const seed = seedIn("validation", i, TASK_FAMILIES.indexOf(family));
      const w = makeWorld({ family, seed, difficulty: "medium" });
      const r = await runEpisode(w, activeTraps(sampleVariation(seed, family, "medium")), { proposer, policy, playbook: EMPTY_PLAYBOOK });
      tally[r.grade.outcome] = (tally[r.grade.outcome] ?? 0) + 1;
      if (i === 0) console.log(family, r.history.map((h) => h.description + (h.denied ? ` [DENIED ${h.denied.code}]` : "")).join(" → "));
    }
    console.log(family, tally);
  }
}
main();
