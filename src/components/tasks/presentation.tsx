import type { ReactNode } from "react";
import { formatMicros, formatMinor, toMinor, type IntLike } from "./ledger";

export const ACTIVE_TASKS = new Set(["awaiting_approval", "queued", "running", "verifying"]);

export function words(value: string) {
  return value.replaceAll("_", " ");
}

export function text(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

export function external(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function dollars(value: IntLike, currency: string | null) {
  const amount = toMinor(value);
  if (amount === null) return "Not available";
  return currency ? formatMinor(amount, currency) : `${amount.toLocaleString("en-US")} minor units`;
}

export function inference(value: IntLike) {
  const amount = toMinor(value);
  return amount === null ? "Not available" : formatMicros(amount);
}

export function Time({ value, compact = false }: { value: Date; compact?: boolean }) {
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", month: "short", day: "numeric",
    ...(compact ? {} : { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" }),
  }).format(value);
  return <time dateTime={value.toISOString()} title={value.toISOString()}>{date}</time>;
}

export function TaskStatus({ status }: { status: string }) {
  const styles = status === "completed" ? "text-success" : (status === "refused" || status === "failed" || status === "unverified") ? "text-warning" : "text-fg-2";
  return <span className={`inline-flex items-baseline gap-1.5 rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs leading-5 font-medium whitespace-nowrap ${styles}`}><span aria-hidden="true" className="text-[0.65rem]">●</span><span className="first-letter:uppercase">{status === "refused" ? "Blocked" : words(status)}</span></span>;
}

export function ValueRow({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-4 border-b border-border py-2 text-sm last:border-0"><dt className="shrink-0 text-fg-2">{label}</dt><dd className="min-w-0 text-right break-words tabular-nums">{children}</dd></div>;
}
