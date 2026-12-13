import { readFileSync } from "node:fs";
import { runEpisode } from "../../src/lib/actor/episode";
import { actorModelConfig, OpenAIProposer } from "../../src/lib/actor/llm-proposer";
import { BaselinePolicy, LearnedPolicy } from "../../src/lib/actor/policy";
import { EMPTY_PLAYBOOK, type CandidateProposer, type Playbook } from "../../src/lib/actor/types";
import { loadArtifact, type PolicyArtifact } from "../../src/lib/learning/train";
import { TrialWorld } from "./world";

function frozenActor(arm: string) {
  if (arm === "baseline") return { policy: new BaselinePolicy(), playbook: EMPTY_PLAYBOOK };
  if (!["policy", "prompt", "combined"].includes(arm)) throw new Error("Unknown arm");
  const { artifact, playbook } = JSON.parse(readFileSync("/tmp/candidate.json", "utf8")) as {
    artifact: PolicyArtifact; playbook: Playbook;
  };
  if (!playbook.lessons.length || !playbook.version || !artifact.versionId) throw new Error("Incomplete candidate");
  return {
    policy: arm === "prompt" ? new BaselinePolicy() : new LearnedPolicy(artifact.versionId, loadArtifact(artifact)),
    playbook: arm === "policy" ? EMPTY_PLAYBOOK : playbook,
  };
}

async function main() {
  if (process.argv[2] !== "bench-step") throw new Error("Expected bench-step");
  const actor = frozenActor(process.env.ASCENDANT_ARM!);
  const world = new TrialWorld(process.env.ASCENDANT_INSTRUCTION!, readFileSync("RULES.md", "utf8"), readFileSync("SITES.md", "utf8"));
  const config = actorModelConfig("benchmark");
  const model = new OpenAIProposer(config);
  const cap = Number(process.env.BENCHMARK_TRIAL_CAP_MICROS);
  if (!Number.isSafeInteger(cap) || cap <= 0) throw new Error("Missing budget");
  const steps: Record<string, unknown>[] = [];
  const totals = { inputTokens: 0, outputTokens: 0, costMicros: 0 };
  let error: string | null = null;
  const proposer: CandidateProposer = {
    id: model.id, kind: "llm",
    async propose(ctx, k) {
      const bound = model.worstCaseMicros(Buffer.byteLength(JSON.stringify(ctx)) + 5000);
      if (totals.costMicros + bound > cap) {
        error = "Trial inference cap reached";
        return { candidates: [] };
      }
      const result = await model.propose(ctx, k);
      if (result.usage) {
        for (const key of ["inputTokens", "outputTokens", "costMicros"] as const) totals[key] += result.usage[key];
      }
      return result;
    },
  };
  try {
    await runEpisode(world, [], {
      ...actor, proposer,
      onStep(_, entry) {
        const id = `call-${entry.step}`;
        const action = entry.action;
        const call = entry.executed && (action.type === "click" || action.type === "verify");
        steps.push({
          step_id: steps.length + 2, source: "agent", timestamp: new Date().toISOString(), model_name: `openai/${config.model}`,
          message: entry.denied?.code ?? `${action.type}: ${entry.executed ? "executed" : "not executed"}`,
          ...(call && {
            tool_calls: [{ tool_call_id: id, function_name: `site.${action.type}`, arguments: { ...action } }],
            observation: { results: [{ source_call_id: id, content: entry.committed ? "receipt received" : "page observed" }] },
          }),
        });
      },
    });
  } catch {
    error = "Actor or site request failed; no write retried";
  }
  try {
    world.report();
    steps.push({
      step_id: steps.length + 2, source: "agent", message: "Final report delivered to Kai",
      tool_calls: [{ tool_call_id: "report", function_name: "baychat.send", arguments: { contact_id: "kai" } }],
      observation: { results: [{ source_call_id: "report", content: "delivery verified" }] },
    });
  } catch {
    error = "Final BayChat delivery unconfirmed; no retry";
  }
  const versions = { policy: actor.policy.versionId, playbook: actor.playbook.version };
  process.stdout.write(JSON.stringify({ ...totals, error, steps, versions }));
}

main().catch(() => { process.exitCode = 1; });
