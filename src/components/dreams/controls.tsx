"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { Command, Reply } from "@/lib/server/dreams";

export function Live({ seconds = 3 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const timer = setInterval(refresh, seconds * 1000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, seconds]);
  return null;
}

export function useCommand() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [reply, setReply] = useState<Reply>({});
  function send(command: Command) {
    setReply({});
    start(async () => {
      try {
        const response = await fetch("/api/dreams", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(command),
        });
        const result: Reply = await response.json();
        if (result.session) router.push(`/dreams/${result.session}`);
        else if (command.action === "schedule" && result.schedule) router.push("/dreams/schedules");
        else {
          setReply(result);
          if (!result.error) router.refresh();
        }
      } catch {
        setReply({ error: "Could not confirm the change. Refresh before trying again." });
      }
    });
  }
  const feedback = reply.error
    ? <p role="alert">{reply.error === "paused" ? "Your agent is paused. Resume it before running a Dream." : reply.error}</p>
    : <p role="status">{reply.template ? "Template saved" : reply.message}</p>;
  return { send, pending, feedback };
}

export function SessionControls({ id, active, stopping }: { id: string; active: boolean; stopping: boolean }) {
  const { pending, send, feedback } = useCommand();
  return <div>
    <div className="d-actions">
      {active ? <button className="d-btn d-danger" disabled={pending || stopping}
        onClick={() => send({ action: "cancel", id })}>{stopping ? "Stopping…" : "Cancel session"}</button>
        : <button className="d-btn" disabled={pending} onClick={() => send({ action: "rerun", id })}>Rerun with new seed</button>}
      <a className="d-link" href="#versions">Compare versions</a>
    </div>
    {feedback}
  </div>;
}

export function Rollback({ id, versions }: { id: string; versions: string }) {
  const { pending, send, feedback } = useCommand();
  return <div className="mt-3">
    <button className="d-btn" disabled={pending} onClick={() => {
      if (confirm(`Restore ${versions} as your active policy and playbook?`)) send({ action: "rollback", id });
    }}>Roll back to previous versions</button>
    {feedback}
  </div>;
}

export function ScheduleControls({ id, paused }: { id: string; paused: boolean }) {
  const { pending, send, feedback } = useCommand();
  return <div>
    <div className="d-actions">
      <button className="d-btn" disabled={pending} onClick={() => send({ action: "runSchedule", id })}>Run now</button>
      <button className="d-btn" disabled={pending} onClick={() => send({ action: paused ? "resume" : "pause", id })}>
        {paused ? "Resume" : "Pause"}
      </button>
      <button className="d-btn d-danger" disabled={pending} onClick={() => {
        if (confirm("Delete this schedule and its occurrence history? Past and running sessions will be kept.")) send({ action: "delete", id });
      }}>Delete</button>
    </div>
    {feedback}
  </div>;
}
