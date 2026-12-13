import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import type { HistoryEntry } from "../actor/types";
import { getSessionUser } from "../auth/session";
import { asService, asUser, type Tx } from "../db/client";
import type { DreamEvent } from "../dreams/engine";
import { DreamSpecInput } from "../dreams/spec";
import { agentFor, createDreamSession, requestCancel, rollbackTo } from "../dreams/store";
import { isValidTimeZone, nextOccurrences, occurrenceFor, type ScheduleRule } from "../schedule/time";

export async function dreamUser() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  return user.id;
}

export type Template = { id: string; name: string; spec: DreamSpecInput };
export type Schedule = {
  id: string;
  templateId: string;
  paused: boolean;
  spec: DreamSpecInput;
  rule: ScheduleRule;
};
type WindowRecord = {
  schedule_id: string;
  local_date: string;
  window_start: Date;
  window_end: Date;
  status: string;
  reason: string | null;
  session_id: string | null;
};

function schedules(tx: Tx, owner: string, id?: string) {
  return tx<Schedule[]>`
    select s.id, s.template_id as "templateId", s.paused,
      t.spec || jsonb_build_object('maxEpisodes', s.max_episodes, 'concurrency', s.concurrency,
                                  'spendCapCents', s.spend_cap_micros / 10000) as spec,
      jsonb_build_object('timezone', s.timezone, 'startLocal', to_char(s.start_local, 'HH24:MI'),
        'endLocal', to_char(s.end_local, 'HH24:MI'), 'recurrence', s.recurrence,
        'weekdays', s.weekdays, 'onceDate', s.once_date, 'endDate', s.end_date) as rule
    from public.dream_schedules s join public.dream_templates t on t.id = s.template_id and t.owner_id = s.owner_id
    where s.owner_id = ${owner} ${id ? tx`and s.id = ${id}` : tx``} order by s.created_at desc`;
}

export function getSchedules(owner: string) {
  return asUser(owner, async (tx) => {
    const rows = await schedules(tx, owner);
    const windows = await tx<WindowRecord[]>`
      select schedule_id, local_date::text, window_start, window_end, status, reason, session_id
      from public.dream_occurrences where owner_id = ${owner} order by window_start desc`;
    const now = new Date();
    return rows.map((row) => {
      const history = windows.filter((w) => w.schedule_id === row.id);
      const seen = new Set(history.map((w) => w.local_date));
      const next = !row.paused && isValidTimeZone(row.rule.timezone)
        ? upcoming(row.rule, now).filter((w) => !seen.has(w.localDate)).slice(0, 3)
        : [];
      return { ...row, history, next };
    });
  });
}

function upcoming(rule: ScheduleRule, now: Date) {
  if (rule.recurrence === "once" && rule.onceDate) {
    const window = occurrenceFor(rule, rule.onceDate);
    return window.windowEnd > now && window.windowEnd > window.windowStart ? [window] : [];
  }
  return nextOccurrences(rule, now, 6).filter((w) => w.windowEnd > w.windowStart);
}

export function getBuilder(owner: string, scheduleId?: string) {
  if (scheduleId && !z.uuid().safeParse(scheduleId).success) notFound();
  return asUser(owner, async (tx) => {
    const [profile] = await tx<{ timezone: string }[]>`select timezone from public.profiles where id = ${owner}`;
    const templates = await tx<Template[]>`select id, name, spec from public.dream_templates
      where owner_id = ${owner} order by updated_at desc`;
    const schedule = scheduleId ? (await schedules(tx, owner, scheduleId))[0] : undefined;
    if (scheduleId && !schedule) notFound();
    return { timezone: profile.timezone, templates: [...templates], schedule, now: Date.now() };
  });
}

type SessionSummary = {
  id: string;
  name: string;
  status: string;
  phase: string;
  created_at: Date;
  completed_episodes: number;
  promoted: boolean;
  max_episodes: number;
};

export function history(owner: string, limit: number, offset = 0): Promise<SessionSummary[]> {
  return asUser(owner, (tx) => tx<SessionSummary[]>`
    select id, name, status, phase, created_at, completed_episodes, promoted,
           (spec->>'maxEpisodes')::int as max_episodes
    from public.dream_sessions where owner_id = ${owner} order by created_at desc, id desc
    limit ${limit} offset ${offset}`);
}

export async function overview(owner: string) {
  const [recent, rules, info] = await Promise.all([
    history(owner, 5),
    getSchedules(owner),
    asUser(owner, async (tx) => {
      const [agent] = await tx<{ name: string; paused: boolean }[]>`
        select name, preferences->'paused' = 'true'::jsonb as paused from public.agents where owner_id = ${owner}`;
      const [discovery] = await tx<{ id: string; name: string; finished_at: Date; arm: string | null }[]>`
        select s.id, s.name, s.finished_at, e.payload->>'arm' as arm from public.dream_sessions s
        left join public.dream_events e on e.session_id = s.id and e.kind = 'promotion'
        where s.owner_id = ${owner} and s.promoted and s.status = 'completed'
        order by s.finished_at desc limit 1`;
      return { agent, discovery };
    }),
  ]);
  const next = rules.filter((s) => s.next.length).sort((a, b) => +a.next[0].windowStart - +b.next[0].windowStart)[0];
  return { ...info, recent, next, active: recent.find((s) => ["running", "queued"].includes(s.status)) };
}

type Session = SessionSummary & {
  spec: DreamSpecInput & { seed: number };
  started_at: Date | null;
  deadline_at: Date | null;
  finished_at: Date | null;
  cancel_requested: boolean;
  spend_cap_micros: string;
  spend_reserved_micros: string;
  spend_settled_micros: string;
  launched: number;
  failed_episodes: number;
  evaluation_episodes: number;
  incumbent_policy: string | null;
  incumbent_playbook: string | null;
  candidate_policy: string | null;
  candidate_playbook: string | null;
  policy_version: string;
  playbook_version: string;
  outcome: { reason?: string; launched?: number; failed?: number; completed?: number } | null;
};
type StoredEvent = Exclude<DreamEvent, { type: "checkpoint" | "episode" }>
  | { type: "checkpoint"; versionId: string; sha256: string }
  | { type: "finished"; status: string };
export type EventRow = { id: string; created_at: Date; event: StoredEvent };
export type Episode = {
  id: string;
  idx: number;
  kind: string;
  arm: string | null;
  family: string;
  seed: string;
  traps: string[];
  steps: number;
  reward: number;
  outcome: string;
  trusted: boolean;
  proposer: string;
};

export function getSession(owner: string, id: string, offset: number, evaluation: boolean) {
  if (!z.uuid().safeParse(id).success) notFound();
  return asUser(owner, async (tx) => {
    const [session] = await tx<Session[]>`
      select s.*, (s.spec->>'maxEpisodes')::int as max_episodes, p.policy_version, p.playbook_version
      from public.dream_sessions s join public.policy_assignments p on p.agent_id = s.agent_id
      where s.id = ${id} and s.owner_id = ${owner}`;
    if (!session) notFound();
    const events = await tx<EventRow[]>`
      select id, created_at, payload || jsonb_build_object('type', kind) as event
      from public.dream_events where session_id = ${id} and owner_id = ${owner} order by id`;
    const episodes = await tx<Episode[]>`
      select id, idx, kind, arm, family, seed, traps, steps, reward, outcome, trusted, proposer
      from public.dream_episodes where session_id = ${id} and owner_id = ${owner}
        and (kind = 'training') = ${!evaluation} order by idx, arm limit 26 offset ${offset}`;
    return { session, events, episodes };
  });
}

export async function trace(owner: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const [row] = await asUser(owner, (tx) => tx<{ actions: HistoryEntry[] }[]>`
    select trace->'history' as actions from public.dream_episodes where id = ${id} and owner_id = ${owner}`);
  return row ?? null;
}

const ruleInput = z.object({
  timezone: z.string().trim().max(64).refine((tz) => /^[a-z]/i.test(tz) && isValidTimeZone(tz), "Enter an IANA time zone"),
  startLocal: z.iso.time({ precision: -1 }),
  endLocal: z.iso.time({ precision: -1 }),
  recurrence: z.enum(["daily", "weekdays", "weekends", "custom", "once"]),
  weekdays: z.array(z.int().min(0).max(6)).max(7),
  onceDate: z.iso.date().nullish(),
  endDate: z.iso.date().nullish(),
}).superRefine((rule, ctx) => {
  if (rule.recurrence === "custom" && !rule.weekdays.length)
    ctx.addIssue({ code: "custom", message: "Select at least one weekday" });
  if (rule.recurrence === "once" && !rule.onceDate)
    ctx.addIssue({ code: "custom", message: "Choose a date for this run" });
});

const command = z.discriminatedUnion("action", [
  z.object({ action: z.enum(["run", "template"]), spec: DreamSpecInput }),
  z.object({ action: z.literal("schedule"), spec: DreamSpecInput, rule: ruleInput, id: z.uuid().optional() }),
  z.object({ action: z.enum(["delete", "pause", "resume", "runSchedule", "cancel", "rerun", "rollback"]), id: z.uuid() }),
]);
export type Command = z.infer<typeof command>;
export type Reply = { session?: string; template?: string; schedule?: string; error?: string; message?: string };

async function saveTemplate(tx: Tx, owner: string, agent: string, spec: DreamSpecInput) {
  const json = tx.json(spec);
  const [existing] = await tx<{ id: string }[]>`select id from public.dream_templates
    where owner_id = ${owner} and agent_id = ${agent} and spec = ${json}::jsonb limit 1`;
  if (existing) return existing.id;
  const [row] = await tx<{ id: string }[]>`insert into public.dream_templates (owner_id, agent_id, name, spec)
    values (${owner}, ${agent}, ${spec.name}, ${json}) returning id`;
  return row.id;
}

async function saveSchedule(owner: string, agent: string, { spec, rule, id }: Extract<Command, { action: "schedule" }>) {
  const once = rule.recurrence === "once";
  const next = upcoming(rule, new Date())[0];
  if (!next) return { error: "This rule has no remaining windows. Check the dates and times." };
  return asUser(owner, async (tx) => {
    if (id) {
      const [found] = await tx`select id from public.dream_schedules where id = ${id} and owner_id = ${owner} for update`;
      if (!found) return { error: "Schedule not found" };
    }
    const values = {
      template_id: await saveTemplate(tx, owner, agent, spec),
      timezone: rule.timezone, start_local: rule.startLocal, end_local: rule.endLocal,
      recurrence: rule.recurrence, weekdays: rule.recurrence === "custom" ? [...new Set(rule.weekdays)].sort() : [],
      once_date: once ? rule.onceDate : null, end_date: once ? null : rule.endDate,
      max_episodes: spec.maxEpisodes, spend_cap_micros: spec.spendCapCents * 10_000, concurrency: spec.concurrency,
      next_run_at: next.windowStart,
    };
    if (id) {
      await tx`update public.dream_schedules set ${tx(values)} where id = ${id} and owner_id = ${owner}`;
      return { schedule: id };
    }
    const [row] = await tx<{ id: string }[]>`insert into public.dream_schedules ${tx({ owner_id: owner, agent_id: agent, ...values })} returning id`;
    return { schedule: row.id };
  });
}

async function allowed(owner: string) {
  const rows = await asService((tx) => tx`
    insert into public.rate_limits as r (key, window_start, count) values (${`dreams:${owner}`}, date_trunc('minute', now()), 1)
    on conflict (key) do update set window_start = excluded.window_start,
      count = case when r.window_start < excluded.window_start then 1 else r.count + 1 end
    where r.window_start < excluded.window_start or r.count < 30 returning key`);
  return rows.length > 0;
}

export async function changeDream(owner: string, raw: unknown): Promise<Reply> {
  const result = command.safeParse(raw);
  if (!result.success) return { error: result.error.issues.map((i) => i.message).join("; ") };
  if (!await allowed(owner)) return { error: "Too many changes. Please wait a minute." };
  const cmd = result.data;
  const run = async (spec: DreamSpecInput, origin = {}) => {
    const created = await createDreamSession(owner, spec, origin);
    return "error" in created ? created : { session: created.id };
  };
  if (cmd.action === "run") return run(cmd.spec);
  if (cmd.action === "template" || cmd.action === "schedule") {
    const agent = await agentFor(owner);
    if (cmd.action === "schedule") return saveSchedule(owner, agent.id, cmd);
    return { template: await asUser(owner, (tx) => saveTemplate(tx, owner, agent.id, cmd.spec)) };
  }
  if (!("id" in cmd)) return { error: "Unknown operation" };
  const id = cmd.id;
  if (cmd.action === "cancel")
    return await requestCancel(owner, id) ? { message: "Cancellation requested" } : { error: "No active session found" };
  if (cmd.action === "rerun" || cmd.action === "rollback") {
    const [session] = await asUser(owner, (tx) => tx<Session[]>`select spec, incumbent_policy, incumbent_playbook
      from public.dream_sessions where id = ${id} and owner_id = ${owner}`);
    if (!session) return { error: "Session not found" };
    if (cmd.action === "rerun") return run(session.spec);
    if (!session.incumbent_policy || !session.incumbent_playbook) return { error: "No previous versions recorded" };
    const restored = await rollbackTo(owner, session.incumbent_policy, session.incumbent_playbook);
    return restored.ok ? { message: "Previous versions restored" } : { error: restored.error };
  }
  if (cmd.action === "runSchedule") {
    const [schedule] = await asUser(owner, (tx) => schedules(tx, owner, id));
    if (!schedule) return { error: "Schedule not found" };
    return run(schedule.spec, { scheduleId: id, templateId: schedule.templateId });
  }
  const rows = await asUser(owner, (tx) => cmd.action === "delete"
    ? tx`delete from public.dream_schedules where owner_id = ${owner} and id = ${id} returning id`
    : tx`update public.dream_schedules set paused = ${cmd.action === "pause"} where owner_id = ${owner} and id = ${id} returning id`);
  return rows.length ? { schedule: id } : { error: "Schedule not found" };
}
