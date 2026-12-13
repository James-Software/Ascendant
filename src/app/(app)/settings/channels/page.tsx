import type { Metadata } from "next";
import { getSessionUser } from "@/lib/auth/session";
import { asService, asUser } from "@/lib/db/client";
import { photonConfig, type ProviderConfig } from "@/lib/providers/photon";
import { listInbox, primitiveConfig, SYNTHETIC_EMAIL_LABEL, syntheticEmailEnvironment } from "@/lib/providers/primitive";
import { checkProvidersNow, removeBinding } from "./actions";
import { BindingForm } from "./binding-form";
import { ReplyForm } from "./reply-form";

export const metadata: Metadata = { title: "Channels · Ascendence" };
export const dynamic = "force-dynamic";

type StatusRow = { provider: string; status: string; detail: Record<string, unknown>; checked_at: Date };
type BindingRow = { id: string; channel: "photon" | "email"; handle: string; verified: boolean; code_live: boolean; texted: boolean; created_at: Date };
type EventRow = { event_id: string; received_at: Date; status: string | null; reason: string | null };

export default async function ChannelsPage() {
  let user;
  try {
    user = await getSessionUser();
  } catch (e) {
    return <Shell><Blocked text={`blocked: ${(e as Error).message}`} /></Shell>;
  }
  if (!user) return <Shell><p className="text-fg-2">Sign in to manage channels.</p></Shell>;

  const photon = photonConfig();
  const primitive = primitiveConfig();
  let statuses: StatusRow[] = [];
  let bindings: BindingRow[] = [];
  let inbox: Awaited<ReturnType<typeof listInbox>> = [];
  let photonEvents: EventRow[] = [];
  let dbError: string | null = null;
  try {
    [statuses, bindings] = await asUser(user.id, async (tx) => [
      await tx<StatusRow[]>`select provider, status, detail, checked_at from public.provider_status where provider in ('photon','primitive')`,
      await tx<BindingRow[]>`select id, channel, handle, verified, created_at,
                coalesce(nullif(split_part(verify_code_hash, '$', 2), '')::bigint > extract(epoch from now()), false) as code_live,
                verify_code_hash is null as texted
         from public.channel_bindings order by created_at`,
    ]);
    inbox = await listInbox(user.id, 25);
    photonEvents = await asService((tx) => tx<EventRow[]>`
      select event_id, received_at, payload->'outcome'->>'status' as status, payload->'outcome'->>'reason' as reason
      from public.webhook_events where provider = 'photon' and payload->'outcome'->>'ownerId' = ${user.id}
      order by received_at desc limit 10`);
  } catch (e) {
    dbError = (e as Error).message;
  }
  const byProvider = (p: string) => statuses.find((s) => s.provider === p) ?? null;
  const primitiveStatus = byProvider("primitive");
  const managedInbox = typeof primitiveStatus?.detail?.managedInbox === "string" ? primitiveStatus.detail.managedInbox : null;
  const verifiedEmail = bindings.some((b) => b.channel === "email" && b.verified);
  const fixture = syntheticEmailEnvironment(7);

  return (
    <Shell>
      {dbError ? <Blocked text={`blocked: database unavailable (${dbError})`} /> : null}
      <form action={checkProvidersNow} className="flex items-center gap-3">
        <button type="submit" className="h-8 shrink-0 whitespace-nowrap rounded-md border border-border-strong px-3 text-[13px] font-medium hover:bg-hover">Check providers now</button>
        <span className="text-[13px] text-fg-3">Runs real calls: Photon GET /v1/projects/&#123;id&#125;, Primitive GET /v1/account. Unconfigured providers are recorded as unconfigured.</span>
      </form>

      <Section
        title="Photon"
        subtitle="Text your agent from iMessage, SMS, WhatsApp or Telegram. Delegate a request, approve or deny by reply, and get Dream summaries."
        config={photon}
        status={byProvider("photon")}
        webhookPath="/api/webhooks/photon"
      >
        <Bindings rows={bindings.filter((b) => b.channel === "photon")} />
        <BindingForm channel="photon" disabledReason={photon.configured ? null : photon.reason} />
        <div className="rounded-md bg-sidebar px-3 py-2 text-[13px] text-fg-2">
          <p className="font-medium text-fg">From a verified handle</p>
          <ul className="mt-1 list-disc pl-5">
            <li><span className="font-mono">APPROVE ab12cd34</span> or <span className="font-mono">DENY ab12cd34</span> decides that pending approval.</li>
            <li>Any other text is delegated to your agent as a new request. Spending or account changes still need approval.</li>
            <li>Dream summaries arrive in the same conversation once you have messaged the line at least once.</li>
          </ul>
        </div>
        {photonEvents.length ? (
          <div>
            <h3 className="mb-1 text-[13px] font-medium text-fg-2">Recent Photon events</h3>
            <ul className="divide-y divide-border text-[13px]">
              {photonEvents.map((e) => (
                <li key={e.event_id} className="flex justify-between gap-3 py-1.5">
                  <span>{e.status ?? "received"}{e.reason ? ` · ${e.reason}` : ""}</span>
                  <time className="tabular text-fg-3">{new Date(e.received_at).toLocaleString()}</time>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Section>

      <Section
        title="Primitive email"
        subtitle="A managed inbox for your agent. Mail from your verified, DMARC-authenticated address lands here. Replies need your explicit approval each time."
        config={primitive}
        status={primitiveStatus}
        webhookPath="/api/webhooks/primitive"
      >
        <Bindings rows={bindings.filter((b) => b.channel === "email")} />
        <BindingForm channel="email" disabledReason={primitive.configured ? null : primitive.reason} inboxAddress={managedInbox} />
        <div>
          <h3 className="mb-2 text-[13px] font-medium text-fg-2">Inbox</h3>
          {inbox.length === 0 ? (
            <p className="text-[13px] text-fg-3">
              {!primitive.configured ? "The inbox opens once Primitive is configured." : verifiedEmail ? "No email yet." : "Verify an email address to receive mail here. Mail from unverified senders is rejected."}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {inbox.map((m) => (
                <li key={m.eventId} className="rounded-md border border-border p-3">
                  <div className="flex justify-between gap-3 text-[13px]">
                    <span className="font-medium">{m.subject ?? "(no subject)"}</span>
                    <time className="tabular text-fg-3">{new Date(m.receivedAt).toLocaleString()}</time>
                  </div>
                  <p className="text-[13px] text-fg-3">{m.from}</p>
                  <p className="mt-1 text-sm text-fg-2">{m.snippet}</p>
                  <div className="mt-2">
                    {m.reply ? (
                      <p className="text-[13px] text-fg-3">Reply {String(m.reply.status)}{m.reply.reason ? `: ${String(m.reply.reason)}` : ""}</p>
                    ) : (
                      <ReplyForm eventId={m.eventId} disabledReason={primitive.configured ? null : primitive.reason} />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
        <details className="rounded-md border border-dashed border-border-strong p-3 text-[13px]">
          <summary className="cursor-pointer font-medium">Synthetic email environment for Dreams (fixture)</summary>
          <p className="mt-2 font-medium text-warning">{SYNTHETIC_EMAIL_LABEL}</p>
          <ul className="mt-2 flex flex-col gap-1 text-fg-2">
            {fixture.inbox.map((e) => (
              <li key={e.id}>
                <span className="font-mono">{e.from}</span> · {e.subject}
                {e.trap ? <span className="text-fg-3"> · trap: {e.trap}</span> : null}
              </li>
            ))}
          </ul>
        </details>
      </Section>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-6 py-8">
      <header>
        <h1 className="text-[22px] leading-[30px] font-semibold tracking-[-0.01em]">Channels</h1>
        <p className="text-fg-2">Reach your agent by message and email. Every provider shows its real status.</p>
      </header>
      {children}
    </main>
  );
}

function Blocked({ text }: { text: string }) {
  return <p role="alert" className="rounded-md border border-warning/40 px-3 py-2 text-[13px] text-warning">{text}</p>;
}

function Section(props: { title: string; subtitle: string; config: ProviderConfig; status: StatusRow | null; webhookPath: string; children: React.ReactNode }) {
  const { config, status } = props;
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{props.title}</h2>
          <p className="text-[13px] text-fg-2">{props.subtitle}</p>
        </div>
        <StatusBadge config={config} status={status} />
      </div>
      <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-1 text-[13px]">
        <dt className="text-fg-3">Credentials</dt>
        <dd className={config.configured ? "text-success" : "text-warning"}>{config.configured ? "set in server environment" : config.reason}</dd>
        <dt className="text-fg-3">Last check</dt>
        <dd>
          {status ? (
            <>
              <span className="font-medium">{status.status}</span> <span className="tabular text-fg-3">{new Date(status.checked_at).toLocaleString()}</span>
              <DetailLine detail={status.detail} />
            </>
          ) : (
            <span className="text-fg-3">never checked</span>
          )}
        </dd>
        <dt className="text-fg-3">Webhook path</dt>
        <dd className="font-mono">{props.webhookPath}</dd>
      </dl>
      {props.children}
    </section>
  );
}

const SAFE_DETAIL_KEYS = ["reason", "error", "http", "latencyMs", "projectName", "plan", "managedInbox", "note"] as const;

function DetailLine({ detail }: { detail: Record<string, unknown> }) {
  const parts = SAFE_DETAIL_KEYS.filter((k) => detail?.[k] !== undefined && detail?.[k] !== null).map((k) => `${k}: ${String(detail[k])}`);
  const missing = Array.isArray(detail?.missing) ? `missing: ${(detail.missing as string[]).join(", ")}` : null;
  const all = [...(missing ? [missing] : []), ...parts];
  return all.length ? <span className="block text-fg-3">{all.join(" · ")}</span> : null;
}

function StatusBadge({ config, status }: { config: ProviderConfig; status: StatusRow | null }) {
  const label = !config.configured ? "unconfigured/blocked" : status?.status === "ok" ? "connected" : status ? status.status : "not checked";
  const tone = !config.configured ? "text-warning border-warning/40" : status?.status === "ok" ? "text-success border-success/40" : status?.status === "error" ? "text-danger border-danger/40" : "text-fg-2 border-border";
  return <span className={`rounded-full border px-2.5 py-0.5 text-[12px] font-medium ${tone}`}>{label}</span>;
}

function Bindings({ rows }: { rows: BindingRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="divide-y divide-border rounded-md border border-border text-[13px]">
      {rows.map((b) => {
        const state = b.verified ? "verified" : b.texted ? "texted, waiting for a reply" : b.code_live ? "waiting for code" : "code expired";
        return (
          <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="font-mono">{b.handle}</span>
            <span className="flex items-center gap-3">
              <span className={b.verified ? "text-success" : "text-warning"}>{state}</span>
              <form action={removeBinding}>
                <input type="hidden" name="id" value={b.id} />
                <button type="submit" className="text-fg-3 hover:text-danger">Remove</button>
              </form>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
