import { ArrowLeft, ArrowRight, ChevronRight, Moon, Plus } from "lucide-react";
import Link from "next/link";
import type { history } from "@/lib/server/dreams";
import { stamp, words } from "./format";

export function Header({ tab }: { tab: "Overview" | "History" | "Schedules" }) {
  return <>
    <header className="d-between">
      <div>
        <h1>Dreams</h1>
        <p>Practice in controlled fixtures. Only validated changes can go live.</p>
      </div>
      <Link className="d-btn d-primary" href="/dreams/new"><Plus size={16} />New Dream</Link>
    </header>
    <nav aria-label="Dreams" className="d-nav">
      {["Overview", "Schedules", "History"].map((name) => <Link key={name}
        aria-current={name === tab ? "page" : undefined}
        href={name === "Overview" ? "/dreams" : `/dreams/${name.toLowerCase()}`}>{name}</Link>)}
    </nav>
  </>;
}

export function Back() {
  return <Link className="d-link mb-4" href="/dreams"><ArrowLeft size={15} /> Dreams</Link>;
}

export function Status({ status }: { status: string }) {
  return <span className="d-status" data-status={status}>{words(status)}</span>;
}

export function Sessions({ rows }: { rows: Awaited<ReturnType<typeof history>> }) {
  if (!rows.length) return <div className="d-empty">
    <Moon size={22} className="text-dream" />
    <h3>No sessions yet</h3>
    <p>Choose a skill and set limits for your first practice session.</p>
    <Link className="d-link" href="/dreams/new">Create a Dream <ArrowRight size={15} /></Link>
  </div>;
  return <ul>{rows.map((s) =>
    <li key={s.id}>
      <Link className="d-session-row" href={`/dreams/${s.id}`}>
        <div className="min-w-0"><h3 className="truncate">{s.name}</h3><p className="d-meta">{stamp(s.created_at)}</p></div>
        <span className="d-meta">{s.completed_episodes} / {s.max_episodes} completed</span>
        <Status status={s.promoted ? "promoted" : s.status} />
        <ChevronRight size={16} className="text-fg-3" />
      </Link>
    </li>)}</ul>;
}

export function Pager({ page, more, prefix }: { page: number; more: boolean; prefix: string }) {
  if (page === 1 && !more) return null;
  return <nav className="d-actions mt-3" aria-label="Pagination">
    {page > 1 && <Link className="d-link" href={`${prefix}${page - 1}`} scroll={false}><ArrowLeft size={15} /> Previous</Link>}
    <span className="d-meta">Page {page}</span>
    {more && <Link className="d-link" href={`${prefix}${page + 1}`} scroll={false}>Next <ArrowRight size={15} /></Link>}
  </nav>;
}
