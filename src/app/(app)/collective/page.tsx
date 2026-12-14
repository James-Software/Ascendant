import { redirect } from "next/navigation";
import { FlaskConical, ReceiptText, BookOpen } from "lucide-react";
import { getSessionUser } from "@/lib/auth/session";
import { asUser } from "@/lib/db/client";
import { FEATURE_SCHEMA } from "@/lib/learning/features";
import { after } from "next/server";
import { bootstrapCollective } from "@/lib/collective/bootstrap";
import { ensureDefaultOptIn } from "@/lib/collective/pipeline";
import { supportsGlobalActor } from "@/app/api/collective/policy";
import { Collective, type Account, type Version } from "@/components/collective/collective";

type Receipt = {
  id: string; created_at: Date; submitted: number; accepted: number;
  quarantined: number; rejected: number; duplicates: number;
};
type Lesson = {
  id: string; text: string; status: string;
  evidence: { snapshot: string; count: number; families: string[] };
};
type Research = {
  id: string; role: string; kind: string; created_at: Date;
  payload: {
    id?: string; versionId?: string; submitted?: number; accepted?: number;
    contributors?: number; contributions?: number; transitions?: number;
    n?: number; baselineTrusted?: number; candidateTrusted?: number;
    reason?: string; reasons?: string[]; modes?: unknown[]; adopted?: boolean;
  };
};

function describe({ kind, payload: p }: Research) {
  switch (kind) {
    case "contribution_batch": return `Accepted ${p.accepted} of ${p.submitted} Dream episodes.`;
    case "opt_out": return "Excluded contributions after an opt-out.";
    case "snapshot": return `Saved ${p.id} with ${p.contributions} episodes from ${p.contributors} contributors.`;
    case "cycle_skipped": return `Skipped training: ${p.reason}.`;
    case "lessons_proposed": return `Identified ${p.modes?.length} failure ${p.modes?.length === 1 ? "pattern" : "patterns"}.`;
    case "trained": return `Trained ${p.versionId} on ${p.transitions} steps.`;
    case "evaluated": return `Trusted successes: ${p.candidateTrusted} vs ${p.baselineTrusted} for baseline on ${p.n} pairs.`;
    case "published": return `Published ${p.versionId}.`;
    case "not_published": return `Held back ${p.versionId}: ${p.reasons?.join("; ").replace("+-", "−")}.`;
    case "synthetic_transfer": return `Synthetic A/B → C test. ${p.adopted ? `C adopted ${p.versionId}.` : "Offline only; C stayed on baseline."}`;
    default: return kind.replaceAll("_", " ");
  }
}

const date = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
});

export const maxDuration = 300;

export default async function CollectivePage() {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in");
  await ensureDefaultOptIn(user.id);
  after(() => bootstrapCollective().then(() => undefined, (e) => console.error("collective bootstrap", e)));
  const { account, receipts, versions, lessons, events } = await asUser(user.id, async (tx) => {
    const [account] = await tx<Account[]>`
      select a.collective_opt_in, a.real_errand_sharing, a.use_global_policy, p.policy_version, p.revision,
             v.scope = 'global' as shared
      from public.agents a join public.policy_assignments p on p.agent_id = a.id
      join public.policy_versions v on v.id = p.policy_version where a.owner_id = ${user.id}`;
    const receipts = await tx<Receipt[]>`
      select id, submitted, accepted, rejected, quarantined, (detail->>'duplicates')::int as duplicates, created_at
      from public.contribution_receipts where owner_id = ${user.id} order by created_at desc limit 10`;
    const versions = await tx<Version[]>`
      select v.id, v.status, v.summary, v.sha256, v.feature_schema = ${FEATURE_SCHEMA} as compatible,
             e.payload->'arms' as transfer
      from public.policy_versions v left join public.research_events e
        on e.kind = 'synthetic_transfer' and e.payload->>'versionId' = v.id
      where v.scope = 'global' and v.kind = 'neural'
      order by v.created_at desc limit 30`;
    const lessons = await tx<Lesson[]>`
      select id, text, evidence, status from public.shared_lessons order by created_at desc`;
    const events = await tx<Research[]>`
      select id, role, kind, payload - 'suite' as payload, created_at from public.research_events order by id desc limit 30`;
    return { account, receipts, versions: [...versions], lessons, events };
  });
  if (!account) return <p className="p-6">Your agent isn’t provisioned yet.</p>;
  return (
    <Collective account={account} versions={versions} actorSupported={supportsGlobalActor()}>
      <section>
        <h2><ReceiptText />Your receipts</h2>
        {!receipts.length && <p>No contributions yet. After you share, each batch gets a receipt.</p>}
        {receipts.map((r) => (
          <details key={r.id}>
            <summary>{r.accepted} of {r.submitted} accepted <small>{date.format(r.created_at)}</small></summary>
            <p>{r.duplicates ?? 0} duplicates · {r.quarantined} quarantined · {r.rejected} rejected</p>
            <code>{r.id}</code>
          </details>
        ))}
      </section>
      <section>
        <h2><BookOpen />Shared lessons</h2>
        {!lessons.length && <p>No findings yet. Lessons appear after a research cycle.</p>}
        {lessons.map((lesson) => (
          <article key={lesson.id}>
            <div>{lesson.text}</div>
            <small><span className="capitalize">{lesson.status}</span> · {lesson.evidence.count} observations</small>
            <p>{lesson.evidence.families.map((family) => family.replaceAll("_", " ")).join(", ")} · <code>{lesson.evidence.snapshot}</code></p>
          </article>
        ))}
      </section>
      <section>
        <h2><FlaskConical />Research timeline</h2>
        {!events.length && <p>No activity recorded. Training requires at least two contributors.</p>}
        <ol>
          {events.map((event) => (
            <li key={event.id}>
              <small><span className="capitalize">{event.role}</span> · {date.format(event.created_at)}</small>
              <div>{describe(event)}</div>
            </li>
          ))}
        </ol>
      </section>
    </Collective>
  );
}
