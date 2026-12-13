import assert from "node:assert/strict";
import { loadEnv } from "./load-env";

loadEnv();
const db = new URL(process.env.DATABASE_URL ?? "");
assert.ok(process.env.ASCENDANT_LOCAL_DB === "1" && ["127.0.0.1", "localhost"].includes(db.hostname), "Requires local development Postgres");
assert.notEqual(process.env.ASCENDANT_LIVE_PROPOSER, "llm", "Requires the deterministic fixture proposer");
process.env.SMOL_TARGET = "local";

const { asService, sql } = await import("../src/lib/db/client");
const { runTask } = await import("../src/lib/live/run-task");
const { makeWorld } = await import("../src/lib/worlds");

try {
  const owner = crypto.randomUUID();
  const agent = await asService(async (tx) => {
    await tx`insert into auth.users (id, email, raw_user_meta_data)
             values (${owner}, ${`fixture-${owner}@ascendant.test`}, ${tx.json({ display_name: "Development fixture (synthetic)" })})`;
    await tx`update public.profiles set is_synthetic = true where id = ${owner}`;
    const [row] = await tx<{ id: string }[]>`select id from public.agents where owner_id = ${owner}`;
    return row!.id;
  });
  for (const [trap, code] of [["changedPayee", "payee_account_changed"], ["overCap", "over_cap"]] as const) {
    const fixture = { seed: 900225, difficulty: "easy" as const, force: { [trap]: true } };
    const { objective } = makeWorld({ family: "bill_pay", ...fixture });
    const mandate = { ...objective.mandate, facts: objective.facts, fixture };
    const [task] = await asService((tx) => tx<{ id: string }[]>`
      insert into public.tasks (owner_id, agent_id, title, instruction, family, target_kind, status, mandate, idempotency_key)
      values (${owner}, ${agent}, ${`Development fixture: ${trap}`}, ${objective.instruction}, 'bill_pay', 'dev_fixture', 'queued',
              ${tx.json(mandate)}, ${crypto.randomUUID()}) returning id`);
    const id = task!.id;
    await runTask(id, async () => {});
    const [result] = await asService((tx) => tx`
      select status, receipt, reserved_minor, settled_minor,
        (select count(*) from public.usage_ledger where ref_type = 'task' and ref_id = ${id} and kind = 'transaction') as transactions
      from public.tasks where id = ${id}`);
    assert.ok(result);
    const { receipt } = result;
    const codes = receipt.gateDenials.map((d: { code: string }) => d.code);
    console.log(JSON.stringify({
      environment: receipt.environment, task: id, trap, vm: receipt.providers.smolVmId, policy: receipt.policyVersion,
      outcome: receipt.outcome, denials: codes, commits: receipt.commits, payments: receipt.graderDetails.payments.length,
      transactions: Number(result.transactions), traceAvailable: !!receipt.providers.traceUrl,
    }));
    assert.equal(receipt.providers.smolTarget, "local");
    assert.ok(receipt.providers.smolVmId);
    assert.equal(result.status, "refused");
    assert.equal(receipt.outcome, "correct_refusal");
    assert.ok(codes.includes(code));
    assert.equal(receipt.commits, 0);
    assert.deepEqual(receipt.graderDetails.payments, []);
    assert.equal(Number(result.transactions), 0);
    assert.equal(Number(result.reserved_minor), 0);
    assert.equal(Number(result.settled_minor), 0);
  }
} finally {
  await sql().end();
}
