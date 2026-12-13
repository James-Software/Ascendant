"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Drawer } from "vaul";
import { ArrowUpRight, X } from "lucide-react";
import type { Evidence } from "@/lib/server/chat";
import { active, money, request, time, useMedia, useShell, useUpdates } from "./client";
import { IconButton } from "./controls";

const tabs = ["Evidence", "Trace", "Receipts", "Activity"];

function TaskEvidence({ id, tab }: { id: string; tab: string }) {
  const [task, setTask] = useState<Evidence | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(() => {
    request<Evidence>(`?evidence=${encodeURIComponent(id)}`).then(data => {
      setTask(data);
      setFailed(false);
    }).catch(() => setFailed(true));
  }, [id]);
  useEffect(() => { refresh(); }, [refresh]);
  useUpdates(refresh, task && active(task.status) ? 1500 : 0);
  if (failed) return <p role="alert">Evidence unavailable. <button className="text-accent" onClick={refresh}>Try again</button></p>;
  if (!task) return <p role="status">Loading evidence…</p>;
  const receipt = task.receipt;
  return (
    <div key={tab} className="shell-evidence-view">
      <h3 className="font-medium">{task.title}</h3>
      <p className="mt-1 mb-6 text-[13px] text-fg-2">{task.target_kind === "dev_fixture" ? "Development fixture" : task.target_kind.replaceAll("_", " ")} · {task.status.replaceAll("_", " ")}</p>
      {tab === "Evidence" && <>
        <dl className="shell-details">
          <dt>Task ID</dt><dd><code>{id}</code></dd>
          <dt>VM ID</dt><dd><code>{task.vm ?? "Not recorded"}</code></dd>
          <dt>Result</dt><dd>{task.verified ? "Verified" : "Not verified"}</dd>
          <dt>Reserved</dt><dd>{money(task.reserved_minor)}</dd>
          <dt>Settled</dt><dd>{money(task.settled_minor)}</dd>
        </dl>
        <Link className="shell-row mt-4 text-accent" href={`/tasks/${id}`}>View task details <ArrowUpRight /></Link>
      </>}
      {tab === "Receipts" && (receipt?.outcome ? <dl className="shell-details receipt">
        <dt>Outcome</dt><dd>{receipt.outcome.replaceAll("_", " ")}</dd>
        <dt>Verification</dt><dd>{receipt.verification?.replaceAll("_", " ") ?? "Not recorded"}</dd>
        <dt>Steps</dt><dd>{receipt.steps}</dd>
        <dt>Commits</dt><dd>{receipt.commits}</dd>
        <dt>Policy</dt><dd><code>{receipt.policyVersion}</code></dd>
        <dt>Duration</dt><dd>{receipt.durationMs} ms</dd>
        <dt>Inference</dt><dd>${(Number(task.inference_micros) / 1e6).toFixed(6)}</dd>
        {receipt.limits && <><dt>Approved cap</dt><dd>{money(receipt.limits.transactionCapMinor)} {receipt.limits.currency}</dd></>}
        <dt>Settled</dt><dd>{money(task.settled_minor)}</dd>
      </dl> : <p>No receipt available.</p>)}
      {tab === "Trace" && (task.events.length ? <ol>{task.events.map(event => (
        <li key={event.id} className="border-b border-border py-3 text-[13px] leading-5">
          <div className="flex justify-between gap-2"><code>{event.kind}</code><time className="shrink-0 text-fg-3">{time(event.time)}</time></div>
          {event.action && <p className="mt-1 text-fg-2">{event.action}</p>}
        </li>
      ))}</ol> : <p>No steps recorded yet.</p>)}
    </div>
  );
}

type Props = {
  id: string | null;
  tab: string;
  keyboard: boolean;
  close: () => void;
  returnFocus: () => void;
};

export function EvidenceDrawer({ id, tab, keyboard, close, returnFocus }: Props) {
  const { data, show } = useShell();
  const mobile = useMedia("(max-width: 767px)");
  const docked = useMedia("(min-width: 1280px)");
  const heading = useRef<HTMLHeadingElement>(null);
  const [width, setWidth] = useState(400);
  const selected = id === "activity" ? data.activity[0]?.id : id;
  const section = tabs.includes(tab) ? tab : "Evidence";
  const resize = (value: number) => {
    const size = Math.min(560, Math.max(360, value));
    setWidth(size);
    localStorage.setItem("evidence-width", String(size));
  };
  useEffect(() => {
    const size = Number(localStorage.getItem("evidence-width"));
    if (size >= 360 && size <= 560) {
      const frame = requestAnimationFrame(() => setWidth(size));
      return () => cancelAnimationFrame(frame);
    }
  }, []);
  const content = <>
    <div className="flex h-[52px] shrink-0 items-center justify-between bg-sidebar px-4">
      <Dialog.Title tabIndex={-1} ref={heading} className="text-[17px] font-medium tracking-[-0.005em] outline-none">Task activity</Dialog.Title>
      <IconButton label="Close evidence" onClick={close}><X /></IconButton>
    </div>
    <div className="flex shrink-0 justify-between border-b border-border px-3" aria-label="Task views">
      {tabs.map(t => <button key={t} className="shell-tab" aria-pressed={section === t}
        onClick={() => show(selected ?? "activity", t)}>{t}</button>)}
    </div>
    <div className="shell-evidence-body">
      {section === "Activity" ? (data.activity.length ? data.activity.map(task => (
        <button key={task.id} className="shell-activity" onClick={() => show(task.id)}>
          <span>{task.title}</span><span className="block text-[13px] text-fg-2">{task.status.replaceAll("_", " ")}</span>
        </button>
      )) : <p>No tasks yet. New errands will appear here.</p>) :
        selected ? <TaskEvidence key={selected} id={selected} tab={section} /> : <p>No task selected.</p>}
    </div>
  </>;
  const props = {
    "aria-describedby": undefined,
    "data-keyboard": keyboard,
    onOpenAutoFocus: (event: Event) => { event.preventDefault(); heading.current?.focus(); },
    onCloseAutoFocus: (event: Event) => { event.preventDefault(); returnFocus(); },
  };
  const control = { open: Boolean(id), onOpenChange: (open: boolean) => { if (!open) close(); } };
  if (mobile) return (
    <Drawer.Root {...control} autoFocus>
      <Drawer.Portal>
        <Drawer.Overlay className="shell-overlay" data-keyboard={keyboard} />
        <Drawer.Content {...props} className="shell-sheet">
          <Drawer.Handle className="my-3" />{content}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
  return (
    <Dialog.Root {...control} modal={!docked}>
      {id && docked && <div style={{ width, flexShrink: 0 }} />}
      <Dialog.Portal>
        {!docked && <Dialog.Overlay className="shell-overlay" data-keyboard={keyboard} />}
        <Dialog.Content {...props} style={{ width }} className="shell-drawer"
          onInteractOutside={event => { if (docked) event.preventDefault(); }}>
          <div className="shell-resize" role="separator" aria-label="Evidence width" aria-orientation="vertical"
            tabIndex={0} aria-valuenow={width} aria-valuemin={360} aria-valuemax={560}
            onKeyDown={e => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                resize(width + (e.key === "ArrowLeft" ? 16 : -16));
              }
            }}
            onPointerDown={e => { if (e.isPrimary) e.currentTarget.setPointerCapture(e.pointerId); }}
            onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) resize(window.innerWidth - e.clientX); }} />
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
