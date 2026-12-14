/**
 * Serverless dream runner. When no long-running worker is attached, the web app drains queued
 * dream_session jobs itself (via `after()`), with the same claim/lease/complete/fail queue the
 * worker uses. Each session's deadline is capped so it finishes inside one function invocation;
 * sessions are never retried (same rule as the worker: no double counting or spend).
 */
import { asService } from "../db/client";
import { executeDreamSession } from "../dreams/store";
import { HeuristicProposer } from "../actor/heuristic-proposer";
import { OpenAIProposer, actorModelConfig } from "../actor/llm-proposer";
import { contribute, ensureDefaultOptIn } from "../collective/pipeline";
import { claim, complete, fail, heartbeat } from "./queue";

const LEASE_SECONDS = 90;
const MARGIN_MS = 45_000;

function proposer() {
  if (process.env.ASCENDANT_DREAM_PROPOSER === "llm" && process.env.OPENAI_API_KEY) {
    const p = new OpenAIProposer(actorModelConfig("rollout"));
    return { proposer: p, worstCase: p.worstCaseMicros() * 16 };
  }
  return { proposer: new HeuristicProposer(), worstCase: 0 };
}

export async function drainDreams(budgetMs = 270_000): Promise<number> {
  const end = Date.now() + budgetMs;
  const wid = `inline:${crypto.randomUUID()}`;
  let ran = 0;
  while (end - Date.now() > MARGIN_MS + 30_000) {
    const job = await claim("dream", wid, LEASE_SECONDS);
    if (!job) break;
    const sessionId = String(job.payload.sessionId);
    const secs = Math.max(30, Math.floor((end - Date.now() - MARGIN_MS) / 1000));
    try {
      await asService((tx) => tx`update public.dream_sessions
        set deadline_at = least(coalesce(deadline_at, now() + interval '1 day'), now() + make_interval(secs => ${secs}))
        where id = ${sessionId} and status = 'queued'`);
      const { proposer: p, worstCase } = proposer();
      await executeDreamSession(sessionId, {
        proposer: p,
        worstCaseEpisodeMicros: worstCase,
        heartbeat: async () => {
          if (!(await heartbeat(job.id, wid, LEASE_SECONDS))) throw new Error("Lost the job lease");
        },
      });
      await complete(job.id, wid);
      ran++;
      const [s] = await asService((tx) => tx<{ owner_id: string }[]>`select owner_id from public.dream_sessions where id = ${sessionId}`);
      if (s) {
        await ensureDefaultOptIn(s.owner_id);
        await contribute(s.owner_id).catch((e) => console.error("auto contribute", (e as Error).message));
      }
    } catch (e) {
      console.error("inline dream failed", sessionId, (e as Error).message);
      await fail(job, wid, e, { retryable: false }).catch(() => {});
    }
  }
  return ran;
}
