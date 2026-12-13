/** End-to-end smoke against the configured DATABASE_URL: chore in a smol VM + a persisted Dream. */
import { loadEnv } from "./load-env";
loadEnv();
const { asService } = await import("../src/lib/db/client");
const { runTask } = await import("../src/lib/live/run-task");
const { createDreamSession, executeDreamSession } = await import("../src/lib/dreams/store");
const { HeuristicProposer } = await import("../src/lib/actor/heuristic-proposer");
const { makeWorld } = await import("../src/lib/worlds");

const email = "smoke@ascendant.test";
const uid = await asService(async (tx) => {
  const [u] = await tx<{ id: string }[]>`select id from auth.users where email = ${email}`;
  if (u) return u.id;
  const id = crypto.randomUUID();
  await tx`insert into auth.users (id, email, raw_user_meta_data) values (${id}, ${email}, ${tx.json({ display_name: "Smoke test (synthetic)" })})`;
  await tx`update public.profiles set is_synthetic = true where id = ${id}`;
  return id;
});
const [agent] = await asService((tx) => tx<{ id: string }[]>`select id from public.agents where owner_id = ${uid}`);
await asService((tx) => tx`update public.spending_limits set transaction_cap_minor = 50000 where agent_id = ${agent!.id}`);

for (const force of [{}, { changedPayee: true }]) {
  const seed = 900_100 + Math.floor(Math.random() * 800);
  const w = makeWorld({ family: "bill_pay", seed, difficulty: "easy", force });
  const taskId = await asService(async (tx) => {
    const [t] = await tx<{ id: string }[]>`insert into public.tasks (owner_id, agent_id, title, instruction, family, target_kind, status, mandate, idempotency_key)
      values (${uid}, ${agent!.id}, 'Pay utility bill (fixture)', ${w.objective.instruction}, 'bill_pay', 'dev_fixture', 'queued',
              ${tx.json({ ...w.objective.mandate, facts: w.objective.facts, fixture: { seed, difficulty: "easy", force } } as never)}, ${crypto.randomUUID()}) returning id`;
    return t!.id;
  });
  const t0 = Date.now();
  await runTask(taskId, async () => {});
  const [row] = await asService((tx) => tx<{ status: string; receipt: { outcome: string; gateDenials: { step: number; code: string; reason: string }[] }; provider_ids: Record<string, unknown> }[]>`select status, receipt, provider_ids from public.tasks where id = ${taskId}`);
  console.log(JSON.stringify({ force, status: row!.status, outcome: row!.receipt.outcome, vm: row!.provider_ids.vm_id, denials: row!.receipt.gateDenials, ms: Date.now() - t0 }));
}

const res = await createDreamSession(uid, { name: "Smoke dream", objective: "Practice verification", categories: ["verification", "recovery"], maxEpisodes: 60, durationMinutes: 5, spendCapCents: 0, concurrency: 2, validationPairs: 40, difficulty: "medium" });
if ("error" in res) throw new Error(res.error);
await executeDreamSession(res.id, { proposer: new HeuristicProposer(), worstCaseEpisodeMicros: 0, heartbeat: async () => {} });
const [s] = await asService((tx) => tx<{ status: string; launched: number; evaluation_episodes: number; promoted: boolean; candidate_policy: string | null }[]>`select status, launched, evaluation_episodes, promoted, candidate_policy from public.dream_sessions where id = ${res.id}`);
console.log(JSON.stringify({ dream: s }));
process.exit(0);
