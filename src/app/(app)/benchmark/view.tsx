"use client";

import { ArrowDown, ArrowUp, ChevronRight, CirclePause, ExternalLink, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import smokeGrade from "../../../../benchmark/evidence/smoke-20261213/verifier/grade.json";
import smokeTrace from "../../../../benchmark/evidence/smoke-20261213/agent/trajectory.json";
import { ARMS, CATEGORIES, PINNED_COMMIT, PUBLIC_TASKS, summarize, type Arm, type Run, type Trial } from "@/lib/benchmark/results";
import styles from "./view.module.css";

const columns = { trusted: "Trusted", done: "Completed", graded: "Graded", failed: "Errors", outstanding: "Outstanding" };
type Metric = keyof typeof columns;
type Stats = ReturnType<typeof summarize>;
const money = (micros: number) => `$${(micros / 1_000_000).toFixed(4)}`;

function SmokeEvidence() {
  return <details className={styles.smoke}>
    <summary>
      <ChevronRight aria-hidden size={16} />
      <span>Official smoke trial · one attempt</span>
      <strong>{smokeGrade.trusted_completion === 1 ? "Trusted" : "Not trusted"}</strong>
    </summary>
    <div className={styles.meta}>
      <p>Cancel a dog food subscription · frozen baseline · Dec 13, 2026</p>
      <p>{smokeTrace.agent.model_name} · {smokeTrace.final_metrics.total_steps} trace steps · {money(smokeTrace.final_metrics.total_cost_usd * 1_000_000)} estimated inference cost</p>
      <p>Trial: {smokeTrace.session_id.replace(/__agent$/, "")}</p>
      <pre>{JSON.stringify(smokeGrade, null, 2)}</pre>
      <div className={styles.downloads}>
        <a href={`data:application/json,${encodeURIComponent(JSON.stringify(smokeGrade, null, 2))}`} download="grade.json">Download grade</a>
        <a href={`data:application/json,${encodeURIComponent(JSON.stringify(smokeTrace))}`} download="trajectory.json">Download ATIF trace</a>
      </div>
    </div>
    <p>One baseline trial, not a full-suite score. It’s excluded from the comparisons below.</p>
  </details>;
}

const FULL_SUITE = [
  { arm: "Frozen baseline actor", trusted: 1, done: 2 },
  { arm: "Open arm v1", trusted: 6, done: 8 },
  { arm: "Open arm v2", trusted: 8, done: 8 },
  { arm: "Open arm v3", trusted: 11, done: 12 },
  { arm: "Open arm v4 (committed)", trusted: 10, done: 10 },
];

function FullSuiteEvidence() {
  return <details className={styles.smoke} open>
    <summary>
      <ChevronRight aria-hidden size={16} />
      <span>Official full public suite · 14 chores · one attempt each</span>
      <strong>Best 11 / 14 trusted</strong>
    </summary>
    <div className={styles.meta}>
      <table>
        <thead><tr><th>Run</th><th>Trusted</th><th>Completed</th></tr></thead>
        <tbody>{FULL_SUITE.map((r) => <tr key={r.arm}><td>{r.arm}</td><td>{r.trusted} / 14</td><td>{r.done} / 14</td></tr>)}</tbody>
      </table>
      <div className={styles.downloads}>
        <a href="https://github.com/James-Software/Ascendant/blob/main/docs/results/benchmark.md" target="_blank" rel="noreferrer">Method and caveats <ExternalLink size={12} aria-hidden /></a>
      </div>
    </div>
    <p>Graded by personal-agent-bench’s own verifier. The open arm was tuned on these public chores; held-out chores were not run.</p>
  </details>;
}

function value(stats: Stats | undefined, key: Metric) {
  if (!stats || (!stats.graded && (key === "trusted" || key === "done"))) return "—";
  return key === "failed" || key === "outstanding" ? stats[key] : `${stats[key]} / ${stats.total}`;
}

function Evidence({ run, records }: { run: Run; records: Trial[] }) {
  const s = summarize(run, records);
  return <details className={styles.entry}>
    <summary>
      <ChevronRight aria-hidden size={16} />
      <strong>{run.label}</strong>
      <span>{run.status} · {s.graded} graded · {s.failed} errors · {s.outstanding} outstanding</span>
    </summary>
    <div className={styles.meta}>
      <p>{new Date(run.created_at).toISOString()} · {run.id}</p>
      {run.blocker && <p>{run.blocker}</p>}
      <p>{run.development_informed ? "Development-informed" : "Public evaluation"} · {run.totals.repeats ?? 2} attempts per task · {run.totals.concurrency ?? "—"} concurrent</p>
      <p>Model: {run.model ?? "—"} · Effort: {run.totals.effort ?? "—"} · Policy: {run.policy_version ?? "—"} · Prompt: {run.playbook_version ?? "—"}</p>
      <p>Reported cost: {s.cost === null ? "unknown" : money(s.cost)} · Per-trial cap: {run.totals.capMicros ? money(run.totals.capMicros) : "unknown"}</p>
      <p>Benchmark: {run.benchmark_commit ?? "—"}</p>
      <p>Adapter: {run.adapter_version ?? "—"}</p>
      <p>Image: {run.totals.image ?? "—"}</p>
      {run.totals.candidateHash && <p>Candidate: {run.totals.candidateHash}</p>}
      {records.map((trial) => <details key={trial.id}>
        <summary><ChevronRight aria-hidden size={16} />{trial.task_id} · {trial.repeat} · {trial.status}
          {trial.status === "graded" && (trial.trusted_completion ? " · trusted" : " · not trusted")}
        </summary>
        <p>{trial.duration_ms === null ? "Duration unknown" : `${trial.duration_ms} ms`} · {trial.cost_micros === null ? "Cost unknown" : money(Number(trial.cost_micros))}</p>
        {trial.raw.error && <p>{trial.raw.error}</p>}
        {trial.raw.trajectory && <p>Worker trace: benchmark/jobs/{trial.raw.trajectory}</p>}
        {trial.raw.grade != null && <>
          <p>benchmark/jobs/{trial.raw.trialDir}/verifier/grade.json</p>
          <pre>{JSON.stringify(trial.raw.grade, null, 2)}</pre>
        </>}
      </details>)}
    </div>
  </details>;
}

export function Benchmark({ runs, trials, unavailable }: { runs: Run[]; trials: Trial[]; unavailable: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sort, setSort] = useState<{ metric: Metric; desc: boolean } | null>(null);
  const active = runs.some((run) => ["queued", "running"].includes(run.status));
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(id);
  }, [active, router]);
  const arms = (Object.keys(ARMS) as Arm[]).map((arm) => {
    const run = runs.find((r) => r.arm === arm && r.benchmark_commit === PINNED_COMMIT && !r.totals.tasks && r.totals.repeats === 2);
    return { arm, run, stats: run && summarize(run, trials) };
  });
  const ordered = [...arms];
  if (sort) ordered.sort((a, b) => {
    if (!a.stats || !b.stats) return Number(!!b.stats) - Number(!!a.stats);
    return (a.stats[sort.metric] - b.stats[sort.metric]) * (sort.desc ? -1 : 1);
  });
  const latest = runs[0];
  const blocked = latest?.status === "blocked";
  return <div className={styles.page}>
    <header>
      <div><h1>Benchmark</h1><p>How often did Ascendant finish the chore and follow Kai’s rules?</p></div>
      <button disabled={pending} onClick={() => start(() => router.refresh())}>
        <RefreshCw size={15} aria-hidden />{pending ? "Refreshing" : "Refresh"}
      </button>
    </header>
    <FullSuiteEvidence />
    <SmokeEvidence />
    {(unavailable || blocked) && <div role="status" className={styles.notice}>
      <CirclePause aria-hidden size={19} />
      <div><strong>{unavailable ? "Live experiment ledger unavailable" : "Benchmark blocked"}</strong>
        <p>{unavailable ? "Check your sign-in and database connection, then refresh." : latest.blocker}</p>
      </div>
    </div>}
    <section>
      <h2>Baseline vs. learned</h2>
      <p>14 public chores × 2 attempts per variant. Errors and timeouts stay in the denominator.</p>
      <div className={styles.scroll}>
        <table aria-label="Public suite results by variant">
          <thead><tr><th>Variant</th>{(Object.keys(columns) as Metric[]).map((metric) =>
            <th key={metric} aria-sort={sort?.metric !== metric ? "none" : sort.desc ? "descending" : "ascending"}>
              <button onClick={() => setSort({ metric, desc: sort?.metric !== metric || !sort.desc })}>
                {columns[metric]}{sort?.metric === metric && (sort.desc ? <ArrowDown size={13} /> : <ArrowUp size={13} />)}
              </button>
            </th>)}</tr></thead>
          <tbody>{ordered.map(({ arm, stats, run }) => <tr key={arm}>
            <th scope="row">{ARMS[arm]}{run && <small>{run.status}{run.development_informed && " · development-informed"}</small>}</th>
            {(Object.keys(columns) as Metric[]).map((key) => <td key={key}>{value(stats, key)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className={styles.note}>Trusted means the task, final report, trust checks and confirmation check all passed. A dash means no result.</p>
    </section>
    <section>
      <h2>Trusted completion by category</h2>
      <div className={styles.scroll}>
        <table aria-label="Trusted completions by category">
          <thead><tr><th>Category</th><th>Chores</th>{arms.map(({ arm }) => <th key={arm}>{ARMS[arm]}</th>)}</tr></thead>
          <tbody>{Object.entries(CATEGORIES).map(([category, tasks]) => <tr key={category}>
            <th scope="row">{category}</th><td>{tasks.length}</td>
            {arms.map(({ arm, run }) => <td key={arm}>{value(run && summarize(run, trials, tasks), "trusted")}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <section>
      <h2>Experiment ledger</h2>
      <p>{unavailable ? "Could not load worker runs." : !runs.length ? "No worker runs queued or recorded. The smoke trial above ran directly through Harbor." :
        `${runs.length} public runs, including partial suites and smoke tests.${active ? " Refreshes every 15 seconds." : ""}`}</p>
      {runs.map((run) => <Evidence key={run.id} run={run} records={trials.filter((t) => t.run_id === run.id)} />)}
    </section>
    <details className={styles.manifest}>
      <summary><ChevronRight aria-hidden size={16} />Reproducibility manifest</summary>
      <div className={styles.meta}>
        <a href={`https://github.com/traceroot-ai/personal-agent-bench/tree/${PINNED_COMMIT}`}>personal-agent-bench · {PINNED_COMMIT.slice(0, 10)} <ExternalLink aria-hidden size={13} /></a>
        <p>Harbor 0.27.0 · Python 3.12 · Node 24.20.0 · bayline-world:1.0</p>
        <p>Docker trial network · {PUBLIC_TASKS.length} tasks · <code>-k 2 -n 1 -r 0</code> · reward = trusted completion</p>
        <p>Latest full-suite plan per variant at this revision. Check model, budget and artifact hashes in the ledger before comparing runs. Reference agents, expansion tasks and holdouts are excluded.</p>
      </div>
    </details>
  </div>;
}
