"use client";

import { useEffect, useState } from "react";
import type { HistoryEntry } from "@/lib/actor/types";

function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0")).join(":");
}

export function SessionClock({ start, end, deadline }: { start: Date; end: Date | null; deadline: Date | null }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (end) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [end]);
  const stop = end?.getTime() ?? now;
  return <span>
    {stop ? duration(stop - +start) : "—"} elapsed
    {deadline && <> · {stop ? duration(+deadline - stop) : "—"} {end ? "unused" : "remaining"}</>}
  </span>;
}

export function Actions({ id, count }: { id: string; count: number }) {
  const [actions, setActions] = useState<HistoryEntry[]>();
  const [error, setError] = useState("");
  async function load() {
    if (actions) return;
    setError("");
    try {
      const response = await fetch(`/api/dreams?episode=${id}`);
      if (!response.ok) throw new Error();
      setActions((await response.json()).actions);
    } catch {
      setError("Could not load this trace.");
    }
  }
  return <details onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
    <summary>{count} {count === 1 ? "action" : "actions"}</summary>
    <div className="d-trace">
      {error ? <p role="alert">{error}</p> : !actions ? <p>Loading trace…</p> : !actions.length ? <p>No actions recorded.</p> :
        <ol>{actions.map((step, i) => <li key={i}>
          {i + 1}. {step.description}
          <p className="d-meta">{step.denied ? `Denied: ${step.denied.reason}` : step.executed ? "Executed" : "Not executed"}
            {step.verified && " · verified"}{step.committed && " · committed"}</p>
        </li>)}</ol>}
    </div>
  </details>;
}
