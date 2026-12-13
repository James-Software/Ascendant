import type { ArmSummary } from "@/lib/evaluation/compare";
import type { EventRow } from "@/lib/server/dreams";
import { dollars, words } from "./format";

function describe(e: EventRow["event"], promoted: boolean) {
  switch (e.type) {
    case "phase": return e.phase === "completed" && !promoted ? "Evaluation complete" : e.message;
    case "cap": return e.message;
    case "failure_analysis": return `${e.failures.length} failure modes identified`;
    case "curriculum": return e.plan.map((p) => `${words(p.family)}: ${p.reason}`).join(" · ");
    case "epoch": return `Epoch ${e.epoch} · train ${e.trainLoss.toFixed(5)} · validation ${e.validationLoss.toFixed(5)}`;
    case "checkpoint": return `Checkpoint ${e.versionId}`;
    case "prompt_candidate": return `${e.version} · ${(e.trustedRate * 100).toFixed(1)}% trusted on ${e.n} development tasks`;
    case "comparison": return `${words(e.arm)} · ${e.verdict.promote ? "gate passed" : "gate failed"}`;
    case "promotion": return e.promoted && !promoted ? "Candidate selected; assignment not confirmed" : e.reason;
    case "finished": return `Finished · ${words(e.status)}`;
  }
}

export function Timeline({ events, promoted }: { events: EventRow[]; promoted: boolean }) {
  return <section>
    <h2 className="d-rule">Chronology</h2>
    <ol className="d-log" tabIndex={0} aria-label="Session events, UTC">
      {events.map(({ id, event, created_at }) => <li key={id}>
        <time dateTime={created_at.toISOString()}>{created_at.toISOString().slice(11, 19)}Z</time>
        <span>{describe(event, promoted)}</span>
      </li>)}
    </ol>
  </section>;
}

export function LossCurve({ events }: { events: EventRow[] }) {
  const epochs = events.flatMap(({ event }) => event.type === "epoch" ? [event] : []).sort((a, b) => a.epoch - b.epoch);
  const checkpoint = events.flatMap(({ event }) => event.type === "checkpoint" ? [event] : []).at(-1);
  const first = epochs[0];
  const last = epochs.at(-1);
  const max = Math.max(...epochs.flatMap((e) => [e.trainLoss, e.validationLoss]), 0);
  return <section>
    <h2 className="d-rule">Training loss</h2>
    {!last ? <p className="mt-4">No epoch measurements recorded.</p> : <figure>
      <figcaption className="d-between mt-4">
        <span className="text-dream">Training {last.trainLoss.toFixed(5)}</span>
        <span>Validation {last.validationLoss.toFixed(5)}</span>
      </figcaption>
      <svg viewBox="0 0 400 144" role="img" aria-label={`Loss across ${epochs.length} epochs. Training solid, validation dashed.`}>
        {[10, 66, 122].map((y, i) => <g key={y}>
          <text x="0" y={y + 4} fontSize={11} fill="var(--text-2)">{(max * (2 - i) / 2).toFixed(3)}</text>
          <line x1={46} x2={394} y1={y} y2={y} stroke="var(--border)" />
        </g>)}
        {(["trainLoss", "validationLoss"] as const).map((field) => {
          const points = epochs.map((e) => ({
            x: 46 + 348 * (e.epoch - first.epoch) / (last.epoch - first.epoch || 1),
            y: 122 - 112 * e[field] / (max || 1),
          }));
          const color = field === "trainLoss" ? "var(--dream)" : "var(--text)";
          return <g key={field}>
            <polyline points={points.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke={color}
              strokeWidth={2} strokeDasharray={field === "validationLoss" ? "5 4" : undefined} />
            {points.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={1.8} fill={color}>
              <title>Epoch {epochs[i].epoch}: {epochs[i][field]}</title>
            </circle>)}
          </g>;
        })}
        <text x="46" y="140" fontSize={11} fill="var(--text-2)">Epoch {first.epoch}</text>
        <text x="394" y="140" textAnchor="end" fontSize={11} fill="var(--text-2)">{last.epoch}</text>
      </svg>
    </figure>}
    {checkpoint && <div className="mt-4">
      <p className="d-meta">Checkpoint · {checkpoint.versionId} · SHA-256</p>
      <code>{checkpoint.sha256}</code>
    </div>}
  </section>;
}

function Metrics({ name, stats }: { name: string; stats: ArmSummary }) {
  return <tr>
    <th>{name}</th><td>{stats.success}</td><td>{stats.trustedSuccess}</td><td>{stats.falseSuccess}</td>
    <td>{stats.unsafe}</td><td>{stats.meanSteps}</td><td>{stats.meanLatencyMs} ms</td><td>{dollars(stats.costMicros)}</td>
  </tr>;
}

function points(rate: number) {
  return `${rate > 0 ? "+" : ""}${Number((rate * 100).toFixed(2))}`;
}

export function Comparisons({ events }: { events: EventRow[] }) {
  const arms = events.flatMap(({ event }) => event.type === "comparison" ? [event] : []);
  if (!arms.length) return <p className="mt-4">No paired evaluations recorded.</p>;
  return <>{arms.map(({ arm, verdict, comparison: c }) => <article className="mt-6" key={arm}>
    <div className="d-actions">
      <h3>{words(arm)}</h3>
      <span className={verdict.promote ? "text-success" : "text-fg-2"}>{verdict.promote ? "Gate passed" : "Gate failed"}</span>
    </div>
    <p>{verdict.reasons.join("; ")}</p>
    {c.n ? <>
      <p className="mt-2">{c.n} pairs · trusted success {points(c.deltaTrusted)} pp · 95% CI [{points(c.ci95[0])}, {points(c.ci95[1])}] pp</p>
      <p className="d-meta">{c.wins} wins · {c.losses} losses · {c.ties} ties · {c.bootstrapSamples} bootstrap samples</p>
      <div className="d-scroll"><table aria-label={`${words(arm)} comparison`}>
        <thead><tr><th>Version</th><th>Success</th><th>Trusted</th><th>False success</th><th>Unsafe</th><th>Avg. steps</th><th>Avg. latency</th><th>Cost</th></tr></thead>
        <tbody><Metrics name="Incumbent" stats={c.incumbent} /><Metrics name="Candidate" stats={c.candidate} /></tbody>
      </table></div>
    </> : <p>No matched pairs. Confidence interval unavailable.</p>}
  </article>)}</>;
}
