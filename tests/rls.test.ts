import { beforeAll, describe, expect, it } from "vitest";
import { asService, asUser, type Tx } from "../src/lib/db/client";
import { postgresTestsEnabled, useTestPostgres } from "./support/postgres";

const alice = "10000000-0000-4000-8000-000000000001";
const bob = "10000000-0000-4000-8000-000000000002";
const aliceChat = "30000000-0000-4000-8000-000000000001";
const bobChat = "30000000-0000-4000-8000-000000000002";
const aliceTask = "40000000-0000-4000-8000-000000000001";
const bobTask = "40000000-0000-4000-8000-000000000002";
const aliceTemplate = "50000000-0000-4000-8000-000000000001";
const bobTemplate = "50000000-0000-4000-8000-000000000002";
const aliceSchedule = "60000000-0000-4000-8000-000000000001";
const aliceMemory = "70000000-0000-4000-8000-000000000001";
const rlsDenial = { code: "42501", message: expect.stringContaining("row-level security") };

const clients = [
  { role: "anon", run: <T>(fn: (tx: Tx) => Promise<T>) => asService(async (tx) => {
    await tx`set local role anon`;
    return fn(tx);
  }) },
  { role: "authenticated", run: <T>(fn: (tx: Tx) => Promise<T>) => asUser(alice, fn) },
] as const;

describe.skipIf(!postgresTestsEnabled)("Postgres row-level access (synthetic users)", () => {
  useTestPostgres();
  let aliceAgent: string;
  let bobAgent: string;

  beforeAll(async () => {
    await asService(async (tx) => {
      await tx`insert into auth.users (id, email) values (${alice}, 'rls-alice@example.test'), (${bob}, 'rls-bob@example.test')`;
      await tx`update public.profiles set is_synthetic = true where id in (${alice}, ${bob})`;
      const agents = await tx<{ id: string; owner_id: string }[]>`select id, owner_id from public.agents where owner_id in (${alice}, ${bob})`;
      aliceAgent = agents.find(({ owner_id }) => owner_id === alice)!.id;
      bobAgent = agents.find(({ owner_id }) => owner_id === bob)!.id;
      await tx`insert into public.conversations (id, owner_id, agent_id, title)
        values (${aliceChat}, ${alice}, ${aliceAgent}, 'Synthetic chat A'), (${bobChat}, ${bob}, ${bobAgent}, 'Synthetic chat B')`;
      await tx`insert into public.messages (conversation_id, owner_id, role, content)
        values (${aliceChat}, ${alice}, 'user', 'Synthetic message A'), (${bobChat}, ${bob}, 'user', 'Synthetic message B')`;
      await tx`insert into public.tasks (id, owner_id, agent_id, conversation_id, title, instruction, target_kind, mandate, idempotency_key)
        values (${aliceTask}, ${alice}, ${aliceAgent}, ${aliceChat}, 'Fixture A', 'Synthetic', 'dev_fixture', '{}', 'rls-a'),
               (${bobTask}, ${bob}, ${bobAgent}, ${bobChat}, 'Fixture B', 'Synthetic', 'dev_fixture', '{}', 'rls-b')`;
      await tx`insert into public.memories (id, owner_id, agent_id, kind, content)
        values (${aliceMemory}, ${alice}, ${aliceAgent}, 'fact', 'Synthetic test fact')`;
      await tx`insert into public.dream_templates (id, owner_id, agent_id, name, spec)
        values (${aliceTemplate}, ${alice}, ${aliceAgent}, 'Synthetic A', '{}'), (${bobTemplate}, ${bob}, ${bobAgent}, 'Synthetic B', '{}')`;
      await tx`insert into public.dream_schedules (id, owner_id, agent_id, template_id, timezone, start_local, end_local, recurrence, max_episodes, spend_cap_micros)
        values (${aliceSchedule}, ${alice}, ${aliceAgent}, ${aliceTemplate}, 'UTC', '01:00', '02:00', 'daily', 1, 0)`;
      await tx`insert into public.policy_versions (id, owner_id, scope, kind)
        values ('synthetic-policy-a', ${alice}, 'personal', 'neural'), ('synthetic-policy-b', ${bob}, 'personal', 'neural')`;
    });
  });

  it.each([
    { who: alice, chat: aliceChat, task: aliceTask, template: aliceTemplate, version: "synthetic-policy-a", message: "Synthetic message A" },
    { who: bob, chat: bobChat, task: bobTask, template: bobTemplate, version: "synthetic-policy-b", message: "Synthetic message B" },
  ])("filters owned reads for $message", async ({ who, chat, task, template, version, message }) => {
    await asUser(who, async (tx) => {
      expect(await tx`select current_user as role, auth.uid() as uid`).toEqual([{ role: "authenticated", uid: who }]);
      expect(await tx`select id from public.profiles`).toEqual([{ id: who }]);
      expect(await tx`select id from public.conversations`).toEqual([{ id: chat }]);
      expect(await tx`select content from public.messages`).toEqual([{ content: message }]);
      expect(await tx`select id from public.tasks`).toEqual([{ id: task }]);
      expect(await tx`select id from public.dream_templates`).toEqual([{ id: template }]);
      expect(await tx`select id from public.policy_versions order by id`).toEqual([{ id: "baseline" }, { id: "pb-0" }, { id: version }]);
    });
  });

  it("does not read chats or create them as anon", async () => {
    const { run } = clients[0];
    expect(await run((tx) => tx`select current_user as role, auth.uid() as uid`)).toEqual([{ role: "anon", uid: null }]);
    await expect(run((tx) => tx`select id from public.conversations`)).rejects.toMatchObject({ code: "42501" });
    await expect(run((tx) => tx`insert into public.conversations (owner_id, agent_id) values (${alice}, ${aliceAgent})`)).rejects.toMatchObject({ code: "42501" });
  });

  it("allows a user to create, update and delete their own chat", async () => {
    await asUser(alice, async (tx) => {
      const [chat] = await tx<{ id: string }[]>`
        insert into public.conversations (owner_id, agent_id) values (${alice}, ${aliceAgent}) returning id`;
      expect(chat).toBeDefined();
      expect(await tx`update public.conversations set title = 'Edited synthetic chat' where id = ${chat!.id} returning title`)
        .toEqual([{ title: "Edited synthetic chat" }]);
      expect(await tx`delete from public.conversations where id = ${chat!.id} returning id`).toEqual([chat]);
    });
  });

  it("filters cross-user updates and deletes without changing the target", async () => {
    await asUser(alice, async (tx) => {
      expect(await tx`update public.conversations set title = 'Denied' where id = ${bobChat} returning id`).toEqual([]);
      expect(await tx`delete from public.conversations where id = ${bobChat} returning id`).toEqual([]);
      expect(await tx`update public.messages set content = 'Denied' where conversation_id = ${bobChat} returning id`).toEqual([]);
    });
    expect(await asUser(bob, (tx) => tx`select title from public.conversations where id = ${bobChat}`))
      .toEqual([{ title: "Synthetic chat B" }]);
    expect(await asUser(bob, (tx) => tx`select content from public.messages where conversation_id = ${bobChat}`))
      .toEqual([{ content: "Synthetic message B" }]);
  });

  it("rejects forged owners on insert and ownership transfer on update", async () => {
    await expect(asUser(alice, (tx) => tx`insert into public.conversations (owner_id, agent_id) values (${bob}, ${bobAgent})`))
      .rejects.toMatchObject(rlsDenial);
    await expect(asUser(alice, (tx) => tx`update public.conversations set owner_id = ${bob} where id = ${aliceChat}`))
      .rejects.toMatchObject(rlsDenial);
  });

  it("allows a message with an owned conversation", async () => {
    await asUser(alice, async (tx) => {
      const [row] = await tx<{ id: string }[]>`
        insert into public.messages (conversation_id, owner_id, role, content)
        values (${aliceChat}, ${alice}, 'user', 'Synthetic ownership check') returning id`;
      expect(row).toBeDefined();
      expect(await tx`delete from public.messages where id = ${row!.id} returning id`).toEqual([row]);
    });
  });

  const parentCases: [string, (tx: Tx) => Promise<unknown>, (tx: Tx) => Promise<unknown>][] = [
    ["conversation agent",
      (tx) => tx`insert into public.conversations (owner_id, agent_id) values (${alice}, ${bobAgent})`,
      (tx) => tx`update public.conversations set agent_id = ${bobAgent} where id = ${aliceChat}`],
    ["message conversation",
      (tx) => tx`insert into public.messages (owner_id, conversation_id, role, content) values (${alice}, ${bobChat}, 'user', 'Synthetic')`,
      (tx) => tx`update public.messages set conversation_id = ${bobChat} where conversation_id = ${aliceChat}`],
    ["memory agent",
      (tx) => tx`insert into public.memories (owner_id, agent_id, kind, content) values (${alice}, ${bobAgent}, 'fact', 'Synthetic')`,
      (tx) => tx`update public.memories set agent_id = ${bobAgent} where id = ${aliceMemory}`],
    ["template agent",
      (tx) => tx`insert into public.dream_templates (owner_id, agent_id, name, spec) values (${alice}, ${bobAgent}, 'Synthetic', '{}')`,
      (tx) => tx`update public.dream_templates set agent_id = ${bobAgent} where id = ${aliceTemplate}`],
    ["schedule agent",
      (tx) => tx`insert into public.dream_schedules (owner_id, agent_id, template_id, timezone, start_local, end_local, recurrence, max_episodes, spend_cap_micros)
        values (${alice}, ${bobAgent}, ${aliceTemplate}, 'UTC', '01:00', '02:00', 'daily', 1, 0)`,
      (tx) => tx`update public.dream_schedules set agent_id = ${bobAgent} where id = ${aliceSchedule}`],
    ["schedule template",
      (tx) => tx`insert into public.dream_schedules (owner_id, agent_id, template_id, timezone, start_local, end_local, recurrence, max_episodes, spend_cap_micros)
        values (${alice}, ${aliceAgent}, ${bobTemplate}, 'UTC', '01:00', '02:00', 'daily', 1, 0)`,
      (tx) => tx`update public.dream_schedules set template_id = ${bobTemplate} where id = ${aliceSchedule}`],
  ];

  it.each(parentCases)("rejects foreign ownership of %s on insert and update", async (_label, insert, update) => {
    await expect(asUser(alice, insert)).rejects.toMatchObject(rlsDenial);
    await expect(asUser(alice, update)).rejects.toMatchObject(rlsDenial);
  });

  it("requires RLS on all public tables under Supabase-style default grants", async () => {
    const exposed = await asService((tx) => tx`
      select c.relname from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`);
    expect(exposed).toEqual([]);
  });

  it("keeps task and consent transitions server-only even for the owner", async () => {
    await expect(asUser(alice, (tx) => tx`update public.tasks set verified = true where id = ${aliceTask}`))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(alice, (tx) => tx`update public.consents set granted = true where owner_id = ${alice} and kind = 'collective_synthetic'`))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(alice, (tx) => tx`update public.agents set collective_opt_in = true where id = ${aliceAgent}`))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(alice, (tx) => tx`update public.profiles set is_synthetic = false where id = ${alice}`))
      .rejects.toMatchObject({ code: "42501" });
    await expect(asUser(alice, (tx) => tx`select contribution_ids from public.dataset_snapshots`))
      .rejects.toMatchObject({ code: "42501" });
  });

  describe.each(clients)("$role has no privileged access", ({ run }) => {
    it.each(["jobs", "worker_heartbeats", "policy_artifacts", "webhook_events", "rate_limits"])(
      "cannot read or write %s",
      async (table) => {
        await expect(run((tx) => tx`select * from public.${tx(table)}`)).rejects.toMatchObject({ code: "42501" });
        await expect(run((tx) => tx`delete from public.${tx(table)} where false`)).rejects.toMatchObject({ code: "42501" });
      },
    );

    it("cannot execute the service RPCs", async () => {
      await expect(run((tx) => tx`select public.reserve_session_spend(${aliceTask}, 1)`)).rejects.toMatchObject({ code: "42501" });
      await expect(run((tx) => tx`select * from public.claim_job('default', 'synthetic-rls-client', 1)`)).rejects.toMatchObject({ code: "42501" });
      expect(await run((tx) => tx`select has_function_privilege(current_user, 'public.handle_new_user()', 'execute') as executable`))
        .toEqual([{ executable: false }]);
    });

    it("cannot read, reset or advance any public identity sequence", async () => {
      const sequences = await run((tx) => tx<{ sequence: string; readable: boolean; writable: boolean; usable: boolean }[]>`
        select c.oid::regclass::text as sequence,
               has_sequence_privilege(c.oid, 'SELECT') as readable,
               has_sequence_privilege(c.oid, 'UPDATE') as writable,
               has_sequence_privilege(c.oid, 'USAGE') as usable
          from pg_catalog.pg_class c
          join pg_catalog.pg_namespace n on n.oid = c.relnamespace
          join pg_catalog.pg_depend d on d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid
         where n.nspname = 'public' and c.relkind = 'S' and d.deptype = 'i'`);
      expect(sequences.length).toBeGreaterThan(0);
      for (const sequence of sequences) {
        expect(sequence).toMatchObject({ readable: false, writable: false, usable: false });
        await expect(run((tx) => tx`select nextval(${sequence.sequence}::regclass)`))
          .rejects.toMatchObject({ code: "42501", message: expect.stringContaining("permission denied for sequence") });
      }
    });
  });
});
