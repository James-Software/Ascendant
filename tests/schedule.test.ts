import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import postgres from "postgres";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { asService, type Sql } from "../src/lib/db/client";
import { DreamSpecInput } from "../src/lib/dreams/spec";
import { createDreamSession, executeDreamSession, promote, requestCancel } from "../src/lib/dreams/store";
import { schedulerTick } from "../src/lib/schedule/tick";
import { dueOccurrences, nextOccurrences, occurrenceFor, type ScheduleRule } from "../src/lib/schedule/time";

describe("Dream schedule windows", () => {
  test.each([
    ["America/Los_Angeles", "2026-03-08", "02:10", "04:00", "2026-03-08T10:00:00.000Z", "2026-03-08T11:00:00.000Z"],
    ["America/Los_Angeles", "2026-03-08", "02:30", "04:00", "2026-03-08T10:00:00.000Z", "2026-03-08T11:00:00.000Z"],
    ["Europe/London", "2026-03-29", "01:10", "03:00", "2026-03-29T01:00:00.000Z", "2026-03-29T02:00:00.000Z"],
    ["Europe/London", "2026-03-29", "01:30", "03:00", "2026-03-29T01:00:00.000Z", "2026-03-29T02:00:00.000Z"],
  ])("%s moves the spring gap on %s at %s to the first valid instant", (timezone, date, startLocal, endLocal, start, end) => {
    const rule: ScheduleRule = { timezone, startLocal, endLocal, recurrence: "once", onceDate: date, weekdays: [] };
    const expected = { localDate: date, startAdjusted: true, windowStart: new Date(start), windowEnd: new Date(end) };
    expect(occurrenceFor(rule, date)).toEqual(expected);
    expect(dueOccurrences(rule, new Date(start)).open).toEqual([expected]);
  });

  test.each([
    ["America/Los_Angeles", "2026-11-01", "2026-11-02", "2026-11-01T08:30:00.000Z", "2026-11-01T09:30:00.000Z", "2026-11-01T10:15:00.000Z"],
    ["Europe/London", "2026-10-25", "2026-10-26", "2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z", "2026-10-25T02:15:00.000Z"],
  ])("%s uses the earlier fall overlap on %s, with no second occurrence", (timezone, date, nextDate, first, second, end) => {
    const rule: ScheduleRule = { timezone, startLocal: "01:30", endLocal: "02:15", recurrence: "daily", weekdays: [] };
    const expected = { localDate: date, startAdjusted: false, windowStart: new Date(first), windowEnd: new Date(end) };
    expect(dueOccurrences(rule, new Date(first)).open).toEqual([expected]);
    expect(dueOccurrences(rule, new Date(second)).open).toEqual([expected]);
    const upcoming = nextOccurrences(rule, new Date(second), 2);
    expect(upcoming[0]).toEqual(expected);
    expect(upcoming.map((occ) => occ.localDate)).toEqual([date, nextDate]);
  });

  test.each([
    ["America/Los_Angeles", "2026-03-07", "2026-03-08T06:00:00.000Z", "2026-03-08T13:00:00.000Z"],
    ["Europe/London", "2026-10-24", "2026-10-24T21:00:00.000Z", "2026-10-25T06:00:00.000Z"],
  ])("%s anchors the overnight DST window to its start date %s", (timezone, date, start, end) => {
    const rule: ScheduleRule = { timezone, startLocal: "22:00", endLocal: "06:00", recurrence: "once", onceDate: date, weekdays: [] };
    const expected = { localDate: date, startAdjusted: false, windowStart: new Date(start), windowEnd: new Date(end) };
    const lastInstant = new Date(Date.parse(end) - 1);
    expect(dueOccurrences(rule, lastInstant)).toEqual({ open: [expected], expired: [] });
    expect(nextOccurrences(rule, lastInstant)).toEqual([expected]);
    expect(dueOccurrences(rule, new Date(end))).toEqual({ open: [], expired: [expected] });
    expect(nextOccurrences(rule, new Date(end))).toEqual([]);
  });
});

function localPostgresUrl(): URL | null {
  const localEnv = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  const connection = process.env.DATABASE_URL ?? localEnv.DATABASE_URL;
  if ((process.env.ASCENDANT_LOCAL_DB ?? localEnv.ASCENDANT_LOCAL_DB) !== "1" || !connection || !URL.canParse(connection)) return null;
  const url = new URL(connection);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "localhost"].includes(url.hostname) || url.port !== "54329") return null;
  url.hostname = "127.0.0.1";
  url.search = "";
  url.hash = "";
  url.pathname = "/postgres";
  return url;
}

const localPostgres = localPostgresUrl();

describe.skipIf(!localPostgres)("Scheduled Dreams and durable limits (isolated local PostgreSQL)", () => {
  const database = `ascendant_dream_test_${randomUUID().replaceAll("-", "")}`;
  const appSql = globalThis.__ascendantSql;
  let admin: Sql | undefined;
  let isolated: Sql | undefined;
  let created = false;
  let ownerId: string | undefined;
  const spec = DreamSpecInput.parse({
    name: "Synthetic scheduler test",
    objective: "Practice fixture workflows",
    categories: ["navigation"],
    durationMinutes: 60,
  });
  const date = "2030-01-15";
  const start = new Date(`${date}T22:00:00.000Z`);
  const end = new Date(`${date}T23:00:00.000Z`);
  const lateStart = new Date(`${date}T22:45:00.000Z`);

  beforeAll(async () => {
    const url = new URL(localPostgres!);
    admin = postgres(url.href, { max: 1, connect_timeout: 2, onnotice: () => {} });
    try {
      await admin`select 1`;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ECONNREFUSED" || code === "CONNECT_TIMEOUT") return;
      throw error;
    }
    await admin`create database ${admin(database)} template template0`;
    created = true;
    url.pathname = `/${database}`;
    isolated = postgres(url.href, { max: 5, prepare: false, onnotice: () => {} });
    for (const path of [
      "supabase/local/00_auth_shim.sql",
      "supabase/migrations/20261213100000_init.sql",
      "supabase/migrations/20261213100100_baseline.sql",
    ]) {
      await isolated.unsafe(readFileSync(path, "utf8"));
    }
    globalThis.__ascendantSql = isolated;
  }, 15_000);

  afterAll(async () => {
    if (isolated && globalThis.__ascendantSql === isolated) globalThis.__ascendantSql = appSql;
    try {
      await isolated?.end();
      if (created && admin) await admin`drop database ${admin(database)}`;
    } finally {
      await admin?.end();
    }
  });

  beforeEach(async (ctx) => {
    if (!isolated) {
      ctx.skip("Local PostgreSQL is not running");
      return;
    }
    ownerId = randomUUID();
    await asService((tx) => tx`insert into auth.users (id, email) values (${ownerId}, ${`synthetic-dream-${ownerId}@example.test`})`);
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (!ownerId) return;
    const id = ownerId;
    ownerId = undefined;
    await asService((tx) => tx`delete from auth.users where id = ${id}`);
  });

  async function addSchedule() {
    return asService(async (tx) => {
      const [template] = await tx<{ id: string; agent_id: string }[]>`
        insert into public.dream_templates (owner_id, agent_id, name, spec)
        select owner_id, id, ${spec.name}, ${tx.json(spec)} from public.agents where owner_id = ${ownerId}
        returning id, agent_id`;
      const [schedule] = await tx<{ id: string }[]>`
        insert into public.dream_schedules
          (owner_id, agent_id, template_id, timezone, start_local, end_local, recurrence, once_date, max_episodes, spend_cap_micros, concurrency, created_at)
        values (${ownerId}, ${template!.agent_id}, ${template!.id}, 'UTC', '22:00', '23:00', 'once', ${date}, 3, 50000, 1, '2030-01-14')
        returning id`;
      return schedule!.id;
    });
  }

  function occurrences(scheduleId: string) {
    return asService((tx) => tx`
      select local_date::text, window_start, window_end, status, session_id, reason
      from public.dream_occurrences where schedule_id = ${scheduleId}`);
  }

  function sessions() {
    return asService((tx) => tx`
      select id, status, deadline_at, spec, spend_cap_micros::int, spend_reserved_micros::int, cancel_requested, launched, promoted
      from public.dream_sessions where owner_id = ${ownerId}`);
  }

  function jobs() {
    return asService((tx) => tx`select kind, payload from public.jobs where owner_id = ${ownerId}`);
  }

  function assignments() {
    return asService((tx) => tx<{ agent_id: string; policy_version: string; playbook_version: string; revision: number }[]>`
      select agent_id, policy_version, playbook_version, revision from public.policy_assignments where owner_id = ${ownerId}`);
  }

  test("concurrent duplicate ticks create one occurrence, session, and job with the remaining window budget", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(lateStart);
    const scheduleId = await addSchedule();
    const results = await Promise.all([schedulerTick(lateStart), schedulerTick(lateStart)]);
    expect(results).toEqual(expect.arrayContaining([
      { launched: 1, skipped: 0, expired: 0 },
      { launched: 0, skipped: 0, expired: 0 },
    ]));
    const created = await sessions();
    expect(created).toEqual([expect.objectContaining({
      status: "queued",
      deadline_at: end,
      spend_cap_micros: 50_000,
      spec: expect.objectContaining({ durationMinutes: 15, maxEpisodes: 3, concurrency: 1 }),
    })]);
    expect(await occurrences(scheduleId)).toEqual([{
      local_date: date, window_start: start, window_end: end, status: "launched", session_id: created[0]!.id, reason: null,
    }]);
    expect(await jobs()).toEqual([{ kind: "dream_session", payload: { sessionId: created[0]!.id } }]);
  });

  test("skips a window with a recorded reason when the agent already has an active session", async () => {
    const active = await createDreamSession(ownerId!, spec);
    if (!("id" in active)) throw new Error(active.error);
    const scheduleId = await addSchedule();
    expect(await schedulerTick(lateStart)).toEqual({ launched: 0, skipped: 1, expired: 0 });
    expect(await occurrences(scheduleId)).toEqual([expect.objectContaining({
      status: "skipped", session_id: null, reason: expect.stringMatching(/already dreaming/i),
    })]);
    expect(await sessions()).toEqual([expect.objectContaining({ id: active.id, status: "queued" })]);
    expect(await jobs()).toHaveLength(1);
  });

  test("marks an expired window once and never backfills a session or job", async () => {
    const scheduleId = await addSchedule();
    expect(await schedulerTick(end)).toEqual({ launched: 0, skipped: 0, expired: 1 });
    expect(await schedulerTick(new Date(end.getTime() + 60_000))).toEqual({ launched: 0, skipped: 0, expired: 0 });
    expect(await occurrences(scheduleId)).toEqual([{
      local_date: date, window_start: start, window_end: end, status: "expired", session_id: null,
      reason: expect.stringMatching(/not backfilled/i),
    }]);
    expect(await sessions()).toEqual([]);
    expect(await jobs()).toEqual([]);
  });

  test("a paused agent refuses manual creation and records a skipped scheduled window", async () => {
    const scheduleId = await addSchedule();
    await asService((tx) => tx`update public.agents set preferences = '{"paused": true}' where owner_id = ${ownerId}`);
    expect(await createDreamSession(ownerId!, spec)).toEqual({ error: expect.stringMatching(/paused/i) });
    expect(await schedulerTick(lateStart)).toEqual({ launched: 0, skipped: 1, expired: 0 });
    expect(await occurrences(scheduleId)).toEqual([expect.objectContaining({
      status: "skipped", session_id: null, reason: expect.stringMatching(/paused/i),
    })]);
    expect(await sessions()).toEqual([]);
    expect(await jobs()).toEqual([]);
  });

  test("spend reservations atomically refuse requests over the cap and after cancel", async () => {
    const session = await createDreamSession(ownerId!, { ...spec, spendCapCents: 1 });
    if (!("id" in session)) throw new Error(session.error);
    await asService((tx) => tx`update public.dream_sessions set status = 'running' where id = ${session.id}`);
    const reserve = (amount: number) => asService(async (tx) => {
      const [row] = await tx<{ accepted: boolean }[]>`select public.reserve_session_spend(${session.id}, ${amount}) as accepted`;
      return row!.accepted;
    });
    const contenders = await Promise.all([reserve(6_000), reserve(6_000)]);
    expect(contenders.filter(Boolean)).toHaveLength(1);
    expect(await sessions()).toEqual([expect.objectContaining({ spend_reserved_micros: 6_000 })]);
    expect(await reserve(4_000)).toBe(true);
    expect(await reserve(1)).toBe(false);
    expect(await requestCancel(ownerId!, session.id)).toBe(true);
    expect(await reserve(0)).toBe(false);
    expect(await sessions()).toEqual([expect.objectContaining({ spend_reserved_micros: 10_000, cancel_requested: true })]);
  });

  test("a canceled queued session does not launch or change the active policy when its worker arrives", async () => {
    const session = await createDreamSession(ownerId!, spec);
    if (!("id" in session)) throw new Error(session.error);
    expect(await requestCancel(ownerId!, session.id)).toBe(true);
    const propose = vi.fn();
    await executeDreamSession(session.id, {
      proposer: { id: "synthetic-cancel-test", kind: "heuristic", propose },
      worstCaseEpisodeMicros: 0,
      heartbeat: async () => {},
    });
    expect(propose).not.toHaveBeenCalled();
    expect(await sessions()).toEqual([expect.objectContaining({ status: "canceled", cancel_requested: true, launched: 0, promoted: false })]);
    expect(await assignments()).toEqual([expect.objectContaining({ policy_version: "baseline", playbook_version: "pb-0", revision: 1 })]);
  });

  test("queue time counts toward the session deadline and expired work is never launched", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(start);
    const session = await createDreamSession(ownerId!, spec, { deadlineAt: new Date(+end + 60_000) });
    if (!("id" in session)) throw new Error(session.error);
    expect((await sessions())[0].deadline_at).toEqual(end);
    vi.setSystemTime(end);
    const propose = vi.fn();
    await executeDreamSession(session.id, {
      proposer: { id: "synthetic-expiry-test", kind: "heuristic", propose },
      worstCaseEpisodeMicros: 0,
      heartbeat: async () => {},
    });
    expect(propose).not.toHaveBeenCalled();
    expect(await sessions()).toEqual([expect.objectContaining({ status: "no_improvement", deadline_at: end, launched: 0, promoted: false })]);
  });

  test.each([
    { state: "eligible", applied: true },
    { state: "late", applied: false },
    { state: "canceled", applied: false },
  ])("assignment CAS applies a validated candidate only if the session is eligible: $state", async ({ state, applied }) => {
    const session = await createDreamSession(ownerId!, spec);
    if (!("id" in session)) throw new Error(session.error);
    const [original] = await assignments();
    const candidate = `synthetic-playbook-${session.id}`;
    await asService(async (tx) => {
      await tx`update public.dream_sessions
        set status = 'running', deadline_at = now() + make_interval(days => ${state === "late" ? -1 : 1})
        where id = ${session.id}`;
      await tx`insert into public.policy_versions (id, owner_id, scope, kind, status, session_id)
        values (${candidate}, ${ownerId}, 'personal', 'playbook', 'validated', ${session.id})`;
    });
    if (state === "canceled") expect(await requestCancel(ownerId!, session.id)).toBe(true);
    expect(await promote(ownerId!, original!.agent_id, original!.revision, original!.policy_version, candidate, "Synthetic promotion test", session.id)).toBe(applied);
    const [version] = await asService((tx) => tx`select status from public.policy_versions where id = ${candidate}`);
    expect(version.status).toBe(applied ? "promoted" : "validated");
    const log = await asService((tx) => tx`
      select to_playbook from public.policy_assignment_log where owner_id = ${ownerId}`);
    expect(log).toEqual(applied ? [{ to_playbook: candidate }] : []);
    expect(await assignments()).toEqual(applied ? [{
      ...original!,
      playbook_version: candidate,
      revision: original!.revision + 1,
    }] : [original]);
  });
});
