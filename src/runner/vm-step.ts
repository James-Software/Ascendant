/**
 * Runs INSIDE the smol microVM. One invocation = one decision:
 *   stdin  : { ctx, k, proposer: { kind, model?, effort? } }
 *   files  : /work/policy.json (optional learned policy artifact)
 *   stdout : { candidates, index, scores, features, usage }
 * The VM has no access to the target, grader or database; the host executes the
 * chosen action only after its deterministic safety gate approves it.
 */
import { readFileSync, existsSync } from "node:fs";
import { HeuristicProposer } from "../lib/actor/heuristic-proposer";
import { OpenAIProposer } from "../lib/actor/llm-proposer";
import { BaselinePolicy, LearnedPolicy } from "../lib/actor/policy";
import type { ActorContext, CandidateProposer } from "../lib/actor/types";
import { loadArtifact, type PolicyArtifact } from "../lib/learning/train";

type Input = { ctx: ActorContext; k: number; proposer: { kind: "heuristic" | "llm"; model?: string; effort?: string } };

async function main() {
  const input = JSON.parse(readFileSync(0, "utf8")) as Input;
  const proposer: CandidateProposer =
    input.proposer.kind === "llm"
      ? new OpenAIProposer({ model: input.proposer.model!, effort: input.proposer.effort ?? "medium", maxOutputTokens: 4000, timeoutMs: 60_000 })
      : new HeuristicProposer();
  let policy: BaselinePolicy | LearnedPolicy = new BaselinePolicy();
  if (existsSync("/work/policy.json")) {
    const art = JSON.parse(readFileSync("/work/policy.json", "utf8")) as PolicyArtifact;
    policy = new LearnedPolicy(art.versionId, loadArtifact(art));
  }
  const proposal = await proposer.propose(input.ctx, input.k);
  const sel = policy.select(input.ctx, proposal.candidates);
  process.stdout.write(
    JSON.stringify({
      candidates: proposal.candidates,
      index: sel.index,
      scores: sel.scores,
      features: Array.from(sel.features[sel.index]!),
      usage: proposal.usage ?? null,
      policyVersion: policy.versionId,
      proposerId: proposer.id,
      host: process.env.HOSTNAME ?? null,
    }),
  );
}

main().catch((e) => {
  process.stderr.write(String((e as Error).stack ?? e));
  process.exit(1);
});
