"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestJson } from "./request-json";
import { control, primary } from "./surface";

function toUnits(input: FormDataEntryValue | null, places: number) {
  const value = typeof input === "string" ? input.trim() : "";
  if (!/^\d{1,16}(?:\.\d{1,6})?$/.test(value)) throw new Error("Enter non-negative amounts without currency symbols or commas.");
  const [whole, cents = ""] = value.split(".");
  if (cents.length > places) throw new Error(`Use up to ${places} decimal places, as shown below each field.`);
  return BigInt(whole! + cents.padEnd(places, "0")).toString();
}

function fromUnits(raw: string, places: number) {
  if (places === 0) return raw;
  const digits = raw.padStart(places + 1, "0");
  return `${digits.slice(0, -places)}.${digits.slice(-places)}`;
}

export function LimitForm({ account, perTask, compute, currency }: { account: string; perTask: string; compute: string; currency: string }) {
  const places = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      setBusy(true);
      setMessage("");
      setError("");
      try {
        await requestJson("/api/settings/limits", "PATCH", {
          transactionCapMinor: toUnits(data.get("account"), places),
          perTaskCapMinor: toUnits(data.get("task"), places),
          computeCapMicros: toUnits(data.get("compute"), 6),
        });
        setMessage("Spending limits saved.");
        router.refresh();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label className="grid gap-1.5 font-medium">30-day transaction cap ({currency})
          <input className={`${control} tabular-nums`} name="account" inputMode="decimal" defaultValue={fromUnits(account, places)} maxLength={24} aria-describedby="transaction-cap-hint" required />
        </label><p id="transaction-cap-hint" className="mt-1 text-xs text-fg-3">Cumulative, up to {places} decimal places.</p></div>
        <div><label className="grid gap-1.5 font-medium">Per-task transaction cap ({currency})
          <input className={`${control} tabular-nums`} name="task" inputMode="decimal" defaultValue={fromUnits(perTask, places)} maxLength={24} aria-describedby="task-cap-hint" required />
        </label><p id="task-cap-hint" className="mt-1 text-xs text-fg-3">Checked for new approvals, up to {places} decimal places.</p></div>
        <div><label className="grid gap-1.5 font-medium">Compute cap (USD)
          <input className={`${control} tabular-nums`} name="compute" inputMode="decimal" defaultValue={fromUnits(compute, 6)} maxLength={24} aria-describedby="compute-cap-hint" required />
        </label><p id="compute-cap-hint" className="mt-1 text-xs text-fg-3">Separate from transaction spend, up to 6 decimal places.</p></div>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button className={primary} disabled={busy}>{busy ? "Saving…" : "Save spending limits"}</button>
        {message && <p role="status" className="text-success">{message}</p>}
      </div>
      {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
    </form>
  );
}
