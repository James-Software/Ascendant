"use client";

import { Plus, X } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";
import { ConfirmAction } from "@/components/settings/confirm-action";
import { requestJson } from "@/components/settings/request-json";
import { control, Empty, primary, quiet, secondary } from "@/components/settings/surface";
import type { Memory } from "@/lib/server/memory";

const kinds = ["preference", "lesson", "fact"] as const;
type Entry = Omit<Memory, "created_at" | "updated_at"> & { created_at: string; updated_at: string };
type Draft = { id?: string; kind: Entry["kind"]; content: string };

function sourceLabel(source: Entry["source"]) {
  if (source.kind === "manual") return "Added by you";
  if (source.kind === "restored") return "Restored by you";
  if (typeof source.label === "string" && source.label.trim()) return source.label;
  return typeof source.kind === "string" ? source.kind : "Source not recorded";
}

export function MemoryList({ initial }: { initial: Entry[] }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const fieldId = useId();
  const [entries, setEntries] = useState(initial);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [forgotten, setForgotten] = useState<Entry[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function openDraft(value: Draft) {
    setDraft(value);
    setError("");
    window.requestAnimationFrame(() => area.current?.focus());
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { memory } = await requestJson<{ memory: Entry }>(draft.id ? `/api/memory/${draft.id}` : "/api/memory", draft.id ? "PATCH" : "POST", { kind: draft.kind, content: draft.content });
      setEntries((current) => draft.id ? current.map((entry) => entry.id === memory.id ? memory : entry) : [memory, ...current]);
      setNotice(draft.id ? "Memory updated." : "Memory saved.");
      setDraft(null);
      list.current?.focus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function forget(entry: Entry) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { memory } = await requestJson<{ memory: Entry }>(`/api/memory/${entry.id}`, "DELETE");
      setEntries((current) => current.filter((item) => item.id !== entry.id));
      setForgotten((current) => [memory, ...current]);
      if (draft?.id === entry.id) setDraft(null);
      list.current?.focus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function undo(entry: Entry) {
    setBusy(true);
    setError("");
    try {
      const { memory } = await requestJson<{ memory: Entry }>("/api/memory", "POST", { kind: entry.kind, content: entry.content, restored: true });
      setEntries((current) => [memory, ...current]);
      setForgotten((current) => current.filter((item) => item.id !== entry.id));
      setNotice("Memory restored.");
      list.current?.focus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-fg-2">{entries.length} {entries.length === 1 ? "memory" : "memories"} · Private to your account</p>
        <div className="flex flex-wrap gap-2">
          <ConfirmAction label="Forget all" phrase="FORGET ALL" description="Permanently remove all saved memories. You can’t undo this." disabled={(!entries.length && !forgotten.length) || busy}
            action={async (confirmation) => {
              await requestJson("/api/memory", "DELETE", { confirmation });
              setEntries([]);
              setForgotten([]);
              setDraft(null);
              setError("");
              setNotice("All memories forgotten.");
              window.requestAnimationFrame(() => list.current?.focus());
            }} />
          <button type="button" className={primary} onClick={() => openDraft({ kind: "preference", content: "" })} disabled={busy}><Plus size={16} aria-hidden="true" />Add memory</button>
        </div>
      </div>
      {draft && <form onSubmit={save} className="mb-5 grid gap-3 rounded-xl border border-border bg-surface p-4">
        <h2 className="font-semibold">{draft.id ? "Edit memory" : "New memory"}</h2>
        <label className="grid gap-1 text-sm font-medium sm:max-w-48">Type
          <select className={`${control} capitalize`} value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as Entry["kind"] })} disabled={busy}>
            {kinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </label>
        <label htmlFor={fieldId} className="text-sm font-medium">What should Ascendant remember?</label>
        <textarea id={fieldId} ref={area} className={control} rows={3} maxLength={1_000} required value={draft.content} onChange={(event) => setDraft({ ...draft, content: event.target.value })} disabled={busy} />
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy || !draft.content.trim()}>{busy ? "Saving…" : "Save memory"}</button>
          <button type="button" className={quiet} onClick={() => { setDraft(null); list.current?.focus(); }} disabled={busy}>Cancel</button>
        </div>
      </form>}
      {error && <p role="alert" className="mb-3 text-danger">{error}</p>}
      <p role="status" className={notice ? "mb-3 text-success" : "sr-only"}>{notice}</p>
      <div ref={list} tabIndex={-1} aria-label="Saved memories">
        {entries.length > 0 ? (
          <ul className="divide-y divide-border border-y border-border">
            {entries.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-x-5 gap-y-2 py-4 sm:flex-nowrap">
                <div className="min-w-0">
                  <p className="mb-1 text-xs text-fg-3"><span className="capitalize">{item.kind}</span> · {sourceLabel(item.source)} · <time dateTime={item.created_at}>{new Intl.DateTimeFormat("en-US", { timeZone: "UTC", dateStyle: "medium" }).format(new Date(item.created_at))}</time></p>
                  <p className="whitespace-pre-wrap break-words">{item.content}</p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <button type="button" className={quiet} onClick={() => openDraft(item)} disabled={busy}>Edit</button>
                  <button type="button" className={quiet} onClick={() => void forget(item)} disabled={busy}>Forget</button>
                </div>
              </li>
            ))}
          </ul>
        ) : <Empty title="Nothing saved yet" description="Save a preference, fact, or lesson that will be useful next time." />}
      </div>
      {forgotten.length > 0 && <ul aria-label="Forgotten memories" className="fixed inset-x-4 bottom-4 z-30 ml-auto grid max-h-[40dvh] max-w-sm gap-2 overflow-y-auto p-1 pb-[env(safe-area-inset-bottom)]">
        {forgotten.map((item) => <li key={item.id} className="flex items-center gap-2 rounded-xl border border-border-strong bg-surface p-2 pl-3 shadow-lg">
          <p role="status" className="min-w-0 grow truncate text-sm" title={item.content}>Forgot: {item.content}</p>
          <button type="button" className={secondary} disabled={busy} onClick={() => void undo(item)}>Undo</button>
          <button type="button" className={quiet} aria-label="Dismiss undo notification" onClick={() => setForgotten((current) => current.filter((entry) => entry.id !== item.id))}><X size={16} aria-hidden="true" /></button>
        </li>)}
      </ul>}
    </>
  );
}
