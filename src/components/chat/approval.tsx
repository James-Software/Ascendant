"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowUpRight, CircleCheck, ClipboardCheck, ReceiptText } from "lucide-react";
import { active, command, money, useShell } from "@/components/shell/client";
import { amountMinor, paymentApproval } from "@/app/api/chat/mandate";
import type { ChatTask, Thread } from "@/lib/server/chat";

export function Approval({ task, limits, refresh }: {
  task: ChatTask;
  limits: Thread["limits"];
  refresh: () => Promise<void>;
}) {
  const { data, show, refresh: updateShell } = useShell();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [custom, setCustom] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const { mandate, receipt } = task;
  const pending = task.status === "awaiting_approval" && task.approval !== null;
  const { remaining, cap, blocked } = paymentApproval(limits, mandate);
  const selectedCap = custom ?? cap;
  const minimum = amountMinor(mandate.facts.amount) ?? Number.POSITIVE_INFINITY;
  const validCap = selectedCap >= minimum && selectedCap <= cap;
  const draftCap = amountMinor(draft);

  async function decide(approve: boolean) {
    if (!task.conversation_id || !task.approval || busy) return;
    setBusy(true);
    setError("");
    try {
      await command({ action: "decide", id: task.conversation_id, approval: task.approval, approve, cap: selectedCap, limit: cap });
      await refresh();
      updateShell();
    } catch (err) {
      setError((err as Error).message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (task.status === "canceled") return <p className="text-fg-2">Payment canceled. Nothing was submitted.</p>;
  return (
    <section className="chat-approval" aria-label={pending ? "Payment approval" : "Payment status"}>
      <div className="flex items-center gap-2 font-medium">
        {pending ? <ClipboardCheck size={18} /> : task.verified ? <CircleCheck size={18} className="text-success" /> : <ReceiptText size={18} />}
        <h3>{pending ? "Approve payment" : `Payment · ${task.status.replaceAll("_", " ")}`}</h3>
      </div>
      <p className="mt-1 text-[13px] text-fg-2">Development fixture · No real money moves</p>
      {pending ? <>
        <dl className="shell-details my-4">
          <dt>Chore</dt><dd>{mandate.chore[0]?.toUpperCase()}{mandate.chore.slice(1)}</dd>
          <dt>Payee</dt><dd>{mandate.allowedPayees.map(p => `${p.name} ${p.account}`).join(", ")}</dd>
          <dt>From</dt><dd>{task.instruction.split(" from ")[1]?.split(".")[0]}</dd>
          <dt>Payment cap</dt><dd>{money(selectedCap)} {mandate.currency}, including fees</dd>
          <dt>Allowed actions</dt><dd>{mandate.allowedCommitKinds.join(", ")} · No add-ons · {mandate.maxSteps} steps max</dd>
          <dt>Your limits</dt><dd>{money(limits.per_task)} per task · {money(Math.max(0, remaining))} left of {money(limits.account)} over 30 days</dd>
        </dl>
        {blocked && <p className="mb-3 text-[13px] leading-5 text-warning">Your spending limits block this payment. <Link className="text-accent underline" href="/settings">Review limits in Settings</Link></p>}
        {!blocked && !validCap && <p className="mb-3 text-warning">Your limits changed. Edit the cap to continue.</p>}
        {data.paused && <p className="mb-3 text-warning">Resume errands to approve this payment.</p>}
        {editing ? (
          <form onSubmit={e => {
            e.preventDefault();
            if (draftCap === null || draftCap < minimum || draftCap > cap) return;
            setCustom(draftCap);
            setEditing(false);
            requestAnimationFrame(() => editButton.current?.focus());
          }}>
            <label className="block max-w-64">Payment cap in {mandate.currency}
              <input className="shell-input" autoFocus inputMode="decimal" maxLength={12} value={draft} onChange={e => setDraft(e.target.value)} />
            </label>
            <p className="mb-3 mt-1 text-[13px] text-fg-2">Between {money(minimum)} and {money(cap)}. Saving doesn’t approve payment.</p>
            <div className="flex flex-wrap gap-2">
              <button className="shell-button primary" disabled={draftCap === null || draftCap < minimum || draftCap > cap}>Save cap</button>
              <button className="shell-button" type="button" onClick={() => {
                setEditing(false);
                requestAnimationFrame(() => editButton.current?.focus());
              }}>Cancel edit</button>
            </div>
          </form>
        ) : <div className="flex flex-wrap gap-2">
          <button className="shell-button primary" disabled={busy || blocked || !validCap || data.paused} onClick={() => decide(true)}>Approve</button>
          <button ref={editButton} className="shell-button" disabled={busy || blocked} onClick={() => { setDraft((selectedCap / 100).toFixed(2)); setEditing(true); }}>Edit</button>
          <button className="shell-button" disabled={busy} onClick={() => decide(false)}>Not now</button>
        </div>}
      </> : <>
        <dl className="shell-details my-4" aria-live="polite">
          <dt>Chore</dt><dd>{mandate.chore[0]?.toUpperCase()}{mandate.chore.slice(1)}</dd>
          <dt>Approved cap</dt><dd>{money(mandate.transactionCapMinor)} {mandate.currency}</dd>
          {active(task.status) && <><dt>Latest step</dt><dd>{task.event?.replaceAll("_", " ") ?? task.status}</dd></>}
          {task.vm && <><dt>VM ID</dt><dd><code>{task.vm}</code></dd></>}
          <dt>{task.verified ? "Settled" : "Reserved"}</dt><dd>{money(task.verified ? task.settled_minor : task.reserved_minor)}</dd>
          {receipt?.outcome && <><dt>Receipt</dt><dd>{receipt.outcome.replaceAll("_", " ")} · {receipt.steps} steps · {receipt.verification?.replaceAll("_", " ") ?? "Not verified"}</dd></>}
        </dl>
        {task.status === "queued" && <p className="mb-2 text-fg-2">Waiting for a live worker.</p>}
        {["failed", "unverified"].includes(task.status) && <p className="mb-2 text-warning">Payment not verified. Check the evidence before taking further action.</p>}
        <button className="shell-button text-accent" onClick={() => show(task.id, receipt?.outcome ? "Receipts" : "Trace")}>
          {receipt?.outcome ? "View receipt" : "View trace"} <ArrowUpRight size={16} />
        </button>
      </>}
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </section>
  );
}
