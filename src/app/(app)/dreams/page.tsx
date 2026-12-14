import Link from "next/link";
import { after } from "next/server";
import { ArrowRight, CalendarClock, GitCompareArrows, MoonStar, Sun } from "lucide-react";
import { Live } from "@/components/dreams/controls";
import { stamp, words } from "@/components/dreams/format";
import { Header, Sessions } from "@/components/dreams/shared";
import { describeRule } from "@/lib/schedule/time";
import { drainDreams } from "@/lib/jobs/inline";
import { dreamUser, overview } from "@/lib/server/dreams";

export const maxDuration = 300;

export default async function Dreams() {
  const { recent, agent, active, next, discovery } = await overview(await dreamUser());
  if (active?.status === "queued") after(() => drainDreams().then(() => undefined, (e) => console.error("dream drain", e)));
  const Icon = active ? MoonStar : Sun;
  return <>
    <Live seconds={active ? 3 : 30} />
    <Header tab="Overview" />
    <section className="d-band d-between">
      <div className="flex items-center gap-4 min-w-0">
        <Icon size={30} strokeWidth={1.5} className="text-dream shrink-0" />
        <div>
          <h2>{agent.name} is {active ? active.status === "queued" ? "about to start" : "dreaming" : agent.paused ? "paused" : "awake"}</h2>
          {active ? <p>{active.name} · {words(active.phase)} · {active.completed_episodes} / {active.max_episodes} completed</p>
            : <p>{agent.paused ? "New sessions are paused." : "No training session is running."}</p>}
        </div>
      </div>
      {active && <Link className="d-link" href={`/dreams/${active.id}`}>View session <ArrowRight size={15} /></Link>}
    </section>
    <div className="d-overview">
      <section>
        <div className="d-between d-rule"><h2>Recent sessions</h2><Link className="d-link" href="/dreams/history">View history</Link></div>
        <Sessions rows={recent} />
      </section>
      <aside>
        <section>
          <h2><CalendarClock size={18} /> Next window</h2>
          {next ? <>
            <h3>{next.spec.name}</h3>
            <p>{stamp(next.next[0].windowStart, next.rule.timezone)}</p>
            <p className="d-meta">{describeRule(next.rule)}</p>
            {agent.paused && <p>Will skip while paused.</p>}
          </> : <p>No upcoming windows.</p>}
          <Link className="d-link" href={next ? "/dreams/schedules" : "/dreams/new?mode=schedule"}>
            {next ? "Manage schedules" : "Set a schedule"} <ArrowRight size={15} />
          </Link>
        </section>
        <section>
          <h2><GitCompareArrows size={18} /> Latest discovery</h2>
          {discovery ? <>
            <h3>{discovery.name}</h3>
            <p>{discovery.arm ? words(discovery.arm) : "Candidate"} promoted · {stamp(discovery.finished_at)}</p>
            <Link className="d-link" href={`/dreams/${discovery.id}#versions`}>See evidence <ArrowRight size={15} /></Link>
          </> : <p>No changes have passed validation and been promoted yet.</p>}
        </section>
      </aside>
    </div>
  </>;
}
