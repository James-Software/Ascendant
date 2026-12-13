import Link from "next/link";
import { CalendarClock, Plus } from "lucide-react";
import { Live, ScheduleControls } from "@/components/dreams/controls";
import { dollars, stamp, words } from "@/components/dreams/format";
import { Header, Status } from "@/components/dreams/shared";
import { describeRule } from "@/lib/schedule/time";
import { dreamUser, getSchedules } from "@/lib/server/dreams";

export default async function Schedules() {
  const rows = await getSchedules(await dreamUser());
  return <>
    <Header tab="Schedules" />
    <Live seconds={30} />
    <div className="d-between">
      <p>Pausing a schedule won’t stop a running session.</p>
      <Link className="d-btn" href="/dreams/new?mode=schedule"><Plus size={16} /> New schedule</Link>
    </div>
    {!rows.length && <div className="d-empty">
      <CalendarClock size={22} className="text-dream" />
      <h3>No schedules yet</h3>
      <p>Choose when to practice, even when your browser is closed.</p>
    </div>}
    {rows.map(({ id, spec, rule, paused, next, history }) => <section className="d-schedule" key={id}>
      <div className="d-between">
        <div className="d-actions"><h2>{spec.name}</h2><Status status={paused ? "paused" : next.length ? "scheduled" : "ended"} /></div>
        <Link href={`/dreams/new?schedule=${id}`} className="d-link">Edit schedule</Link>
      </div>
      <p>{describeRule(rule)} · {rule.timezone}{rule.endDate && ` · through ${rule.endDate}`}</p>
      <p>Up to {spec.maxEpisodes} Dreams · {dollars(spec.spendCapCents * 10_000)} cap · {spec.concurrency} at a time</p>
      <div className="d-between mt-3">
        <details>
          <summary>{next.length ? `Next: ${stamp(next[0].windowStart, rule.timezone)}` : "No upcoming windows"}</summary>
          {next.map((w) => <p key={w.localDate}>{stamp(w.windowStart, rule.timezone)} – {stamp(w.windowEnd, rule.timezone)}
            {w.startAdjusted && " · adjusted for daylight saving"}</p>)}
        </details>
        <ScheduleControls id={id} paused={paused} />
      </div>
      <details>
        <summary>Occurrence history ({history.length})</summary>
        {!history.length && <p>No windows recorded yet.</p>}
        {history.map((w) => <div key={w.local_date} className="d-between border-t border-border py-2">
          <p>{stamp(w.window_start)} – {stamp(w.window_end)}</p>
          <span>{words(w.status)}{w.reason && ` · ${w.reason}`}</span>
          {w.session_id && <Link className="d-link" href={`/dreams/${w.session_id}`}>View session</Link>}
        </div>)}
      </details>
    </section>)}
  </>;
}
