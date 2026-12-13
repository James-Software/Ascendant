"use client";

import { useActionState } from "react";
import { reviewReply, sendReply, type ReplyState } from "./actions";

export function ReplyForm({ eventId, disabledReason }: { eventId: string; disabledReason: string | null }) {
  const [review, reviewAction, reviewing] = useActionState<ReplyState, FormData>(reviewReply, { kind: "idle" });
  const [sent, sendAction, sending] = useActionState<ReplyState, FormData>(sendReply, { kind: "idle" });

  if (sent.kind === "result") {
    const r = sent.result;
    const text =
      r.status === "sent" ? `Sent through Primitive (id ${r.providerId}, status ${r.providerStatus}).`
      : r.status === "already_attempted" ? `This exact reply was already attempted (${String(r.previous.status ?? "unknown")}). It will not be sent again.`
      : r.status === "uncertain" ? `Outcome uncertain (${r.reason}). Not retried; check the thread in Primitive before sending again.`
      : `Not sent: ${r.reason}`;
    return <p role="status" className={`text-[13px] ${r.status === "sent" ? "text-success" : "text-warning"}`}>{text}</p>;
  }

  if (review.kind === "review") {
    return (
      <form action={sendAction} className="flex flex-col gap-2 rounded-md border border-border-strong p-3 text-[13px]">
        <input type="hidden" name="eventId" value={review.eventId} />
        <input type="hidden" name="body" value={review.body} />
        <input type="hidden" name="scope" value={review.scope} />
        <p className="font-medium">Approve this send</p>
        <dl className="grid grid-cols-[80px_1fr] gap-x-2 gap-y-1">
          <dt className="text-fg-3">To</dt><dd>{review.to} (reply only)</dd>
          <dt className="text-fg-3">Subject</dt><dd>Re: {review.subject ?? "(no subject)"}</dd>
          <dt className="text-fg-3">Body</dt><dd className="whitespace-pre-wrap">{review.body}</dd>
          <dt className="text-fg-3">Scope</dt><dd className="font-mono text-fg-3">{review.scope.slice(0, 16)}</dd>
        </dl>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="confirm" required /> I approve sending exactly this reply, once.
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={sending} className="h-8 rounded-md bg-accent-solid px-3 font-medium text-white disabled:opacity-50">
            {sending ? "Sending…" : "Send reply"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form action={reviewAction} className="flex flex-col gap-2">
      <input type="hidden" name="eventId" value={eventId} />
      <textarea
        name="body"
        rows={3}
        required
        disabled={!!disabledReason}
        placeholder="Write a reply…"
        className="rounded-md border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-fg-3 disabled:opacity-60"
      />
      <div className="flex items-center gap-2">
        <button type="submit" disabled={!!disabledReason || reviewing} className="h-8 rounded-md border border-border-strong px-3 text-[13px] font-medium disabled:opacity-50">
          Review reply
        </button>
        {disabledReason ? <span className="text-[13px] text-warning">{disabledReason}</span> : null}
        {review.kind === "error" ? <span role="alert" className="text-[13px] text-danger">{review.message}</span> : null}
      </div>
    </form>
  );
}
