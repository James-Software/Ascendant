import Link from "next/link";
import type { ReactNode } from "react";

export const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-accent-solid px-4 py-2 text-sm font-medium text-white hover:bg-[var(--accent-solid-hover)] disabled:cursor-not-allowed disabled:opacity-60";
export const secondary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-control bg-surface px-4 py-2 text-sm font-medium text-fg hover:bg-hover disabled:cursor-not-allowed disabled:opacity-60";
export const quiet = "inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-medium text-fg-2 hover:bg-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-60";
export const textLink = "text-accent underline decoration-transparent underline-offset-4 hover:decoration-current";
export const control = "min-h-11 min-w-0 w-full rounded-lg border border-control bg-surface px-3 py-2 text-fg placeholder:text-fg-3";
export const kicker = "text-xs font-semibold uppercase tracking-[0.12em] text-fg-3";

export function PageHeader({ label, title, description, action }: { label?: string; title: string; description: string; action?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-7">
      <div className="min-w-0">
        {label && <p className={`${kicker} mb-2`}>{label}</p>}
        <h1 className="text-3xl leading-tight font-semibold tracking-tight text-wrap">{title}</h1>
        <p className="mt-2 max-w-[65ch] text-fg-2">{description}</p>
      </div>
      {action}
    </header>
  );
}

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="border-t border-border py-6">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      {description && <p className="mt-1 max-w-[65ch] text-fg-2">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function SettingsNav({ active }: { active: "account" | "spending" | "integrations" }) {
  return (
    <nav aria-label="Settings sections" className="mb-7 flex flex-wrap gap-x-1 border-b border-border">
      {([
        ["account", "/settings", "Account"],
        ["spending", "/settings/spending", "Spending"],
        ["integrations", "/settings/integrations", "Integrations"],
      ] as const).map(([key, href, label]) => (
        <Link key={key} href={href} aria-current={active === key ? "page" : undefined}
          className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${active === key ? "border-accent text-accent" : "border-transparent text-fg-2 hover:text-fg"}`}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Empty({ title, description }: { title: string; description: string }) {
  return <div className="border-y border-border py-10"><p className="font-medium">{title}</p><p className="mt-1 text-fg-2">{description}</p></div>;
}
