import Link from "next/link";
import { Live, Rollback, SessionControls } from "@/components/dreams/controls";
import { Comparisons, LossCurve, Timeline } from "@/components/dreams/evidence";
import { dollars, pageNumber, stamp, words } from "@/components/dreams/format";
import { Actions, SessionClock } from "@/components/dreams/session-live";
import { Back, Pager, Status } from "@/components/dreams/shared";
import { dreamUser, getSession } from "@/lib/server/dreams";

export default async function SessionDetail({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ page?: string; kind?: string }>;
}) {
  const { id } = await params;
  const search = await searchParams;
  const page = pageNumber(search.page);
  const evaluation = search.kind === "evaluation";
  const { session: s, events, episodes } = await getSession(await dreamUser(), id, (page - 1) * 25, evaluation);
  const active = ["queued", "running"].includes(s.status);
  const started = s.outcome?.launched ?? s.launched;
  const completed = s.outcome?.completed ?? s.completed_episodes;
  const failed = s.outcome?.failed ?? s.failed_episodes;
  const remaining = Number(s.spend_cap_micros) - Math.max(Number(s.spend_reserved_micros), Number(s.spend_settled_micros));
  const changed = s.incumbent_policy !== s.policy_version || s.incumbent_playbook !== s.playbook_version;
  const decision = events.flatMap(({ event }) => event.type === "promotion" ? [event] : []).at(-1);
  const href = `/dreams/${id}`;
  return <>
    {active && <Live />}
    <Back />
    <header className="d-band">
      <div className="d-between">
        <div className="d-actions">
          <h1>{s.name}</h1>
          <Status status={active ? s.cancel_requested ? "stopping" : s.phase : s.status} />
        </div>
        <SessionControls id={s.id} active={active} stopping={s.cancel_requested} />
      </div>
      <p>{s.spec.objective}</p>
      <p className="d-meta">Controlled fixtures · Seed {s.spec.seed} · {stamp(s.created_at)}</p>
      <div className="d-between mt-5">
        <h3>{started} / {s.spec.maxEpisodes} started</h3>
        <SessionClock start={s.created_at} end={s.finished_at} deadline={s.deadline_at} />
      </div>
      <div className="d-track" role="progressbar" aria-label="Training Dreams started" aria-valuenow={started} aria-valuemax={s.spec.maxEpisodes}>
        <div style={{ transform: `scaleX(${Math.min(1, started / s.spec.maxEpisodes)})` }} />
      </div>
      <div className="d-between">
        <p>{completed} completed · {failed} failed · {s.evaluation_episodes} evaluation episodes</p>
        <p>{dollars(remaining)} of {dollars(+s.spend_cap_micros)} remaining after reservations</p>
      </div>
      {s.outcome?.reason && <p>{s.outcome.reason}</p>}
    </header>
    <div className="d-evidence">
      <LossCurve events={events} />
      <Timeline events={events} promoted={s.promoted} />
    </div>
    <section className="mt-10">
      <h2>Episodes</h2>
      <nav aria-label="Episode kind" className="d-nav">
        <Link scroll={false} href={href} aria-current={!evaluation ? "page" : undefined}>Training ({completed})</Link>
        <Link scroll={false} href={`${href}?kind=evaluation`} aria-current={evaluation ? "page" : undefined}>Evaluation ({s.evaluation_episodes})</Link>
      </nav>
      {!episodes.length ? <p>No {evaluation ? "evaluation" : "training"} traces recorded yet.</p> :
        <div className="d-scroll"><table aria-label="Episodes">
          <thead><tr><th>Fixture</th><th>Seed</th><th>Traps</th><th>Actions</th><th>Reward</th><th>Outcome</th></tr></thead>
          <tbody>{episodes.slice(0, 25).map((e) => <tr key={e.id}>
            <td>{words(e.family)}<p className="d-meta">{e.arm && `${words(e.arm)} · `}{e.proposer}</p></td>
            <td><code>{e.seed}</code></td>
            <td>{e.traps.map(words).join(", ") || "None"}</td>
            <td><Actions id={e.id} count={e.steps} /></td>
            <td>{e.reward.toFixed(2)}</td><td>{words(e.outcome)}{e.trusted && " · trusted"}</td>
          </tr>)}</tbody>
        </table></div>}
      <Pager page={page} more={episodes.length > 25} prefix={`${href}?${evaluation ? "kind=evaluation&" : ""}page=`} />
    </section>
    <section id="versions" className="mt-10">
      <div className="d-between">
        <h2>Compare versions</h2>
        <Status status={active ? "pending" : s.promoted ? "promoted" : "not_promoted"} />
      </div>
      {decision && (!decision.promoted || s.promoted) && <p>{decision.arm && `${words(decision.arm)} · `}{decision.reason}</p>}
      <div className="d-scroll"><table aria-label="Version comparison">
        <thead><tr><th>Version</th><th>Policy</th><th>Playbook</th></tr></thead>
        <tbody>
          <tr><th>Before this session</th><td><code>{s.incumbent_policy ?? "—"}</code></td><td><code>{s.incumbent_playbook ?? "—"}</code></td></tr>
          <tr><th>Candidate</th><td><code>{s.candidate_policy ?? "—"}</code></td><td><code>{s.candidate_playbook ?? "—"}</code></td></tr>
          <tr><th>Active now</th><td><code>{s.policy_version}</code></td><td><code>{s.playbook_version}</code></td></tr>
        </tbody>
      </table></div>
      {!active && changed && s.incumbent_policy && s.incumbent_playbook &&
        <Rollback id={id} versions={`${s.incumbent_policy} / ${s.incumbent_playbook}`} />}
      <Comparisons events={events} />
    </section>
  </>;
}
