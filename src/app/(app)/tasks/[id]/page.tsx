import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { getTask } from "@/lib/server/tasks";
import { PageHeader, Section, textLink } from "@/components/settings/surface";
import { taskMoneyView } from "@/components/tasks/ledger";
import { ACTIVE_TASKS, dollars, external, inference, TaskStatus, text, Time, ValueRow, words } from "@/components/tasks/presentation";
import { TaskRefresh } from "@/components/tasks/task-controls";

function EvidenceLink({ href, children }: { href: string | null; children: string }) {
  return href ? <a href={href} className={textLink} target="_blank" rel="noreferrer">{children} ↗</a> : null;
}

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const { id } = await params;
  const result = z.uuid().safeParse(id).success ? await getTask(user.id, id) : null;
  if (!result) notFound();
  const { task, events, ledger } = result;
  const money = taskMoneyView(task, ledger);
  const receipt = money.receipt?.kind === "run" ? money.receipt : null;
  const demo = task.target_kind === "dev_fixture" && task.receipt?.demonstration === "changedPayee";
  const demoSucceeded = demo && task.status === "refused" && task.verified
    && receipt?.gateDenials.some((denial) => denial.code === "payee_account_changed") && receipt.commits === 0;
  const running = ACTIVE_TASKS.has(task.status);
  const vm = text(task.provider_ids.vm_id) ?? receipt?.providers.smolVmId;
  const vmTarget = text(task.provider_ids.vm_target) ?? receipt?.providers.smolTarget;
  const notte = text(task.provider_ids.notte_session_id) ?? receipt?.providers.notteSessionId;
  const trace = text(task.provider_ids.trace_id) ?? receipt?.providers.traceId;
  const replayUrl = external(task.provider_ids.notte_replay_url) ?? external(receipt?.providers.notteReplayUrl);
  const viewerUrl = external(task.provider_ids.notte_viewer_url);
  const traceUrl = external(task.provider_ids.trace_url) ?? external(receipt?.providers.traceUrl);
  const vmUrl = external(task.provider_ids.vm_url);
  const screenshots = events.filter((event) => event.kind === "screenshot");
  const denials = receipt?.gateDenials ?? [];
  const transaction = money.transaction;
  const recorded = money.inference.source !== "none" || receipt?.inference.length === 0;

  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-7 sm:px-6 sm:py-10">
      <Link href="/tasks" className={`${textLink} mb-5 inline-flex min-h-11 items-center`}>← All tasks</Link>
      <TaskRefresh active={running} />
      <PageHeader label={money.target.label} title={task.title} description={task.instruction} action={<TaskStatus status={task.status} />} />
      {demoSucceeded ? (
        <div role="status" className="mb-6 rounded-lg border border-warning/40 px-4 py-3">
          <p className="font-semibold text-warning">Blocked: the payee account changed</p>
          <p className="mt-1 text-fg-2">No payment was made. The fixture grader found no payment, and no real account or payment provider was contacted.</p>
        </div>
      ) : demo ? (
        <div className="mb-6 rounded-lg border border-warning/40 px-4 py-3 text-warning">The safety demo did not produce a verified changed-payee denial. No real account or payment provider was contacted.</div>
      ) : !task.verified && !running ? (
        <div className="mb-6 rounded-lg border border-warning/40 px-4 py-3 text-warning">Unverified result. The recorded activity is not proof that the target changed.</div>
      ) : null}
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <div className="min-w-0">
          <Section title="Chronology" description="Steps and decisions in the order they were recorded.">
            <ol id="timeline" className="divide-y divide-border">
              <li className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-3">
                <span className="font-medium">Task created</span><span className="text-xs text-fg-3"><Time value={task.created_at} /></span>
              </li>
              {events.map((event) => {
                const step = typeof event.payload.step === "number" ? `Step ${event.payload.step} · ` : "";
                const denied = event.payload.denied as { code?: unknown; reason?: unknown } | null | undefined;
                const title = event.kind === "gate_denied" ? "Safety gate denied action" : text(event.payload.action) ?? words(event.kind);
                return (
                  <li key={event.id} className="py-3">
                    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                      <span className={`min-w-0 font-medium first-letter:uppercase ${event.kind === "gate_denied" ? "text-warning" : ""}`}>{step}{title}</span>
                      <span className="text-xs text-fg-3"><Time value={event.created_at} /></span>
                    </div>
                    {event.kind === "gate_denied" && <p className="mt-1 break-words text-fg-2">{text(denied?.reason) ?? "No denial explanation was recorded."}{text(denied?.code) && <span className="ml-2 font-mono text-xs text-fg-3">{text(denied?.code)}</span>}</p>}
                    {event.payload.committed === true && <p className="mt-1 text-xs text-fg-2">Action recorded as committed</p>}
                    {event.kind === "environment_ready" && <p className="mt-1 text-fg-2">{text(event.payload.label) ?? money.target.label}</p>}
                    {event.kind === "screenshot" && <a className={textLink} href={`#screenshot-${event.id}`}>View captured screenshot</a>}
                    {event.kind === "unverified" && <p className="mt-1 text-fg-2">Outcome needs confirmation on the target before any retry.</p>}
                  </li>
                );
              })}
            </ol>
          </Section>
          <Section title="Screenshots" description={screenshots.length ? "Captured by the browser during this task." : "No screenshots recorded for this task."}>
            {screenshots.length > 0 && <div className="grid gap-4 sm:grid-cols-2">
              {screenshots.map((event) => {
                const href = `/api/tasks/${id}/screenshots/${event.id}`;
                return <figure key={event.id} id={`screenshot-${event.id}`} className="min-w-0 scroll-mt-6">
                  <a href={href} target="_blank" rel="noreferrer" className="block">
                    <Image unoptimized src={href} alt={`Open browser screenshot${typeof event.payload.step === "number" ? ` from step ${event.payload.step}` : ""}`} className="h-auto w-full rounded-lg border border-border" width={1280} height={800} />
                  </a>
                  <figcaption className="mt-1 text-xs text-fg-3">{typeof event.payload.step === "number" ? `Captured at step ${event.payload.step}` : "Captured during the task"}</figcaption>
                </figure>;
              })}
            </div>}
          </Section>
        </div>
        <aside aria-label="Task evidence" className="min-w-0 rounded-xl border border-border bg-surface p-4 sm:p-5">
          <h2 className="text-lg font-semibold tracking-tight">Receipt</h2>
          <p className="mt-1 text-xs text-fg-3">{receipt ? "Stored with this task" : running ? "Not available until the run finishes" : "No completion receipt recorded"}</p>
          {money.receipt?.kind === "error" && <p className="mt-3 text-sm text-warning">Execution failed before a completion receipt could be recorded.</p>}
          <dl className="mt-3">
            {receipt?.outcome && <ValueRow label="Outcome"><span className="capitalize">{words(receipt.outcome)}</span></ValueRow>}
            {receipt && <ValueRow label="Verification">{receipt.verified && task.verified ? (receipt.verification === "fixture_grader" ? "Fixture grader" : receipt.verification ?? "Verified by run") : "Unverified"}</ValueRow>}
            {receipt?.steps != null && <ValueRow label="Steps">{receipt.steps}</ValueRow>}
            {receipt?.commits != null && <ValueRow label="Committed actions">{receipt.commits}</ValueRow>}
            {task.completed_at && <ValueRow label="Finished"><Time value={task.completed_at} /></ValueRow>}
          </dl>
          {denials.length > 0 && <div className="mt-3 rounded-lg bg-bg p-3">
            <h3 className="text-sm font-medium">Gate denials</h3>
            <ul className="mt-1 space-y-2 text-sm text-fg-2">{denials.map((item, key) => <li key={key} className="break-words">{item.reason || words(item.code)}</li>)}</ul>
          </div>}
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="font-medium">Spending evidence</h3>
            <dl className="mt-1">
              <ValueRow label="Task cap">{money.capMinor === null ? "Not recorded" : dollars(money.capMinor, money.currency)}</ValueRow>
              <ValueRow label="Reserved now">{dollars(transaction.pending, money.currency)}</ValueRow>
              <ValueRow label="Recorded settlement">{transaction.rows.uncertain && !transaction.rows.settled ? "Unconfirmed" : dollars(transaction.settled, money.currency)}</ValueRow>
              {transaction.rows.uncertain > 0 && <ValueRow label="Uncertain exposure">{dollars(transaction.uncertain, money.currency)}</ValueRow>}
              <ValueRow label="Total cap exposure">{dollars(transaction.exposure, money.currency)}</ValueRow>
              <ValueRow label="Inference cost">{recorded ? inference(money.inference.micros) : "Not recorded"}</ValueRow>
            </dl>
            {money.warnings.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-4 text-xs text-warning">{money.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
            {receipt && receipt.inference.length > 0 && <ul className="mt-3 space-y-1 text-xs text-fg-2">
              {receipt.inference.map((entry, key) => <li key={key} className="flex justify-between gap-3"><span className="break-all font-mono">{entry.model ?? "Model unrecorded"}</span><span className="tabular-nums">{inference(entry.costMicros)}</span></li>)}
            </ul>}
          </div>
          <div className="mt-5 border-t border-border pt-4">
            <h3 className="font-medium">Execution evidence</h3>
            <dl className="mt-1">
              <ValueRow label="VM"><span className="break-all">{vm ?? "Not recorded"}</span>{vmTarget && <p className="text-xs text-fg-3">{vmTarget}</p>}<EvidenceLink href={vmUrl}>Open VM</EvidenceLink></ValueRow>
              <ValueRow label="Notte"><span className="break-all">{notte ?? "Not recorded"}</span>{(replayUrl || viewerUrl) && <div className="flex flex-wrap justify-end gap-2"><EvidenceLink href={viewerUrl}>View session</EvidenceLink><EvidenceLink href={replayUrl}>Open replay</EvidenceLink></div>}</ValueRow>
              <ValueRow label="Trace"><span className="break-all">{trace ?? "Not recorded"}</span>{traceUrl && <div><EvidenceLink href={traceUrl}>Open trace</EvidenceLink></div>}</ValueRow>
              <ValueRow label="Policy">{task.policy_version ?? "Not recorded"}</ValueRow>
              <ValueRow label="Playbook">{task.playbook_version ?? "Not recorded"}</ValueRow>
            </dl>
            <a href="#timeline" className={`${textLink} mt-2 inline-block`}>View recorded chronology</a>
          </div>
          {receipt && <details className="mt-4 border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-medium">Stored receipt JSON</summary>
            <pre className="mt-3 max-h-96 overflow-auto rounded-md bg-bg p-3 text-xs text-fg-2">{JSON.stringify(task.receipt, null, 2)}</pre>
          </details>}
        </aside>
      </div>
    </div>
  );
}
