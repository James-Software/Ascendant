/**
 * The single scheduler tick (triggered by pg_cron on Supabase, or the worker's tick
 * timer locally). Idempotent: occurrences are unique per (schedule, local date), so
 * duplicate ticks cannot create duplicate sessions. No automatic backfill.
 */
import { asService } from "../db/client";
import { createDreamSession } from "../dreams/store";
import type { DreamSpecInput } from "../dreams/spec";
import { dueOccurrences, nextOccurrences, type ScheduleRule } from "./time";

type ScheduleRow = {
  id: string;
  owner_id: string;
  template_id: string;
  timezone: string;
  start_local: string;
  end_local: string;
  recurrence: ScheduleRule["recurrence"];
  weekdays: number[];
  once_date: string | null;
  end_date: string | null;
  max_episodes: number;
  spend_cap_micros: string;
  concurrency: number;
  spec: DreamSpecInput;
  created_at: Date;
};

export function ruleOf(r: Pick<ScheduleRow, "timezone" | "start_local" | "end_local" | "recurrence" | "weekdays" | "once_date" | "end_date">): ScheduleRule {
  return {
    timezone: r.timezone,
    startLocal: r.start_local.slice(0, 5),
    endLocal: r.end_local.slice(0, 5),
    recurrence: r.recurrence,
    weekdays: r.weekdays ?? [],
    onceDate: r.once_date ? String(r.once_date).slice(0, 10) : null,
    endDate: r.end_date ? String(r.end_date).slice(0, 10) : null,
  };
}

export async function schedulerTick(now = new Date()): Promise<{ launched: number; skipped: number; expired: number }> {
  const rows = await asService((tx) => tx<ScheduleRow[]>`
    select s.id, s.owner_id, s.template_id, s.timezone, s.start_local::text, s.end_local::text, s.recurrence, s.weekdays,
           s.once_date::text, s.end_date::text, s.max_episodes, s.spend_cap_micros, s.concurrency, t.spec, s.created_at
    from public.dream_schedules s join public.dream_templates t on t.id = s.template_id
    where not s.paused`);
  let launched = 0;
  let skipped = 0;
  let expired = 0;
  for (const s of rows) {
    const rule = ruleOf(s);
    const { open, expired: past } = dueOccurrences(rule, now);
    for (const occ of past.filter((o) => o.windowEnd > s.created_at)) {
      const r = await asService((tx) => tx`insert into public.dream_occurrences (schedule_id, owner_id, local_date, window_start, window_end, status, reason)
        values (${s.id}, ${s.owner_id}, ${occ.localDate}, ${occ.windowStart}, ${occ.windowEnd}, 'expired', 'window ended before it could start; not backfilled')
        on conflict (schedule_id, local_date) do nothing returning id`);
      expired += r.length;
    }
    for (const occ of open.filter((o) => o.windowEnd > s.created_at)) {
      const ins = await asService((tx) => tx<{ id: string }[]>`insert into public.dream_occurrences (schedule_id, owner_id, local_date, window_start, window_end)
        values (${s.id}, ${s.owner_id}, ${occ.localDate}, ${occ.windowStart}, ${occ.windowEnd})
        on conflict (schedule_id, local_date) do nothing returning id`);
      if (!ins.length) continue; // duplicate tick
      const remainingMin = Math.max(1, Math.floor((occ.windowEnd.getTime() - now.getTime()) / 60_000));
      const spec = {
        ...s.spec,
        maxEpisodes: s.max_episodes,
        spendCapCents: Math.floor(Number(s.spend_cap_micros) / 10_000),
        concurrency: Math.min(s.concurrency, s.max_episodes),
        durationMinutes: Math.min(remainingMin, 24 * 60), // late start uses remaining time
      };
      const res = await createDreamSession(s.owner_id, spec, { templateId: s.template_id, scheduleId: s.id, occurrenceId: ins[0]!.id, deadlineAt: occ.windowEnd });
      if ("error" in res) {
        skipped++;
        await asService((tx) => tx`update public.dream_occurrences set status = 'skipped', reason = ${res.error} where id = ${ins[0]!.id}`);
      } else {
        launched++;
        await asService((tx) => tx`update public.dream_occurrences set status = 'launched', session_id = ${res.id} where id = ${ins[0]!.id}`);
      }
    }
    const next = nextOccurrences(rule, now, 1)[0];
    await asService((tx) => tx`update public.dream_schedules set next_run_at = ${next?.windowStart ?? null} where id = ${s.id}`);
  }
  return { launched, skipped, expired };
}
