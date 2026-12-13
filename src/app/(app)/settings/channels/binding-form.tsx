"use client";

import { useActionState } from "react";
import { startBinding, type BindingState } from "./actions";

export function BindingForm({ channel, disabledReason, inboxAddress }: { channel: "photon" | "email"; disabledReason: string | null; inboxAddress?: string | null }) {
  const [state, action, pending] = useActionState<BindingState, FormData>(startBinding, { kind: "idle" });
  const label = channel === "photon" ? "Phone number or iMessage email" : "Your email address";
  const placeholder = channel === "photon" ? "+14155550123" : "you@example.com";
  return (
    <div className="flex flex-col gap-2">
      <form action={action} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="channel" value={channel} />
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-[13px] text-fg-2">
          {label}
          <input
            name="handle"
            required
            placeholder={placeholder}
            disabled={!!disabledReason}
            autoComplete={channel === "email" ? "email" : "tel"}
            className="h-9 rounded-md border border-border bg-surface px-3 text-sm text-fg placeholder:text-fg-3 disabled:opacity-60"
          />
        </label>
        <button
          type="submit"
          disabled={!!disabledReason || pending}
          className="h-9 rounded-md bg-accent-solid px-3 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Creating code…" : "Get a verify code"}
        </button>
      </form>
      {state.kind === "error" ? <p role="alert" className="text-[13px] text-danger">{state.message}</p> : null}
      {state.kind === "code" ? (
        <div role="status" className="rounded-md border border-border bg-accent-subtle px-3 py-2 text-[13px]">
          <p>
            {channel === "photon" ? "From " : "Email from "}
            <span className="font-medium">{state.handle}</span>
            {channel === "photon" ? ", text " : inboxAddress ? <> to <span className="font-medium">{inboxAddress}</span> with </> : " to the Primitive managed inbox with "}
            <span className="font-mono font-semibold tracking-wider">VERIFY {state.code}</span>
            {channel === "email" ? " in the subject or body." : " to your Photon line."}
          </p>
          <p className="text-fg-3">
            Shown once. Expires at {new Date(state.expiresAt * 1000).toLocaleTimeString()}. Only a hash is stored. Five attempts per hour.
          </p>
        </div>
      ) : null}
    </div>
  );
}
