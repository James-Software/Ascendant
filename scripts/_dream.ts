import { HeuristicProposer } from "@/lib/actor/heuristic-proposer";
import { EMPTY_PLAYBOOK } from "@/lib/actor/types";
import { runDreamSession } from "@/lib/dreams/engine";
let v = 0;
const t0 = Date.now();
const out = await runDreamSession(
  { name: "t", objective: "t", categories: [], source: "adaptive", families: ["subscription_cancel","bill_pay","dispute_charge","support_email"], maxEpisodes: Number(process.argv[2] ?? 200), durationMs: 600_000, spendCapMicros: 0, concurrency: 4, validationPairs: 60, difficulty: "medium", useSharedExperience: false, seed: 3 },
  { proposer: new HeuristicProposer(), incumbent: { policyVersion: "baseline", net: null, playbook: EMPTY_PLAYBOOK }, replay: [], emit: (e) => { if (e.type === "phase" || e.type === "prompt_candidate") console.log(JSON.stringify(e)); if (e.type==="epoch" && e.epoch%8===0) console.log("epoch", e.epoch, e.trainLoss.toFixed(3), e.validationLoss.toFixed(3)); }, isCanceled: () => false, reserveSpend: () => true, newVersionId: (k) => `${k}-${++v}`, worstCaseEpisodeMicros: 0 },
);
for (const [k, c] of Object.entries(out.comparisons)) console.log(k, "inc", c.comparison.incumbent.trustedSuccess, "cand", c.comparison.candidate.trustedSuccess, "/", c.comparison.n, "CI", c.comparison.ci95, "fs", c.comparison.incumbent.falseSuccess, c.comparison.candidate.falseSuccess, c.verdict.promote, c.verdict.reasons, JSON.stringify(c.comparison.candidate.byFamily));
console.log(out.status, out.promoted, out.launched, "ms", Date.now() - t0);
