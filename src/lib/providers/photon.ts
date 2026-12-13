/**
 * Photon messaging channel (Photon 2.0 Beta, `@photon-ai/api`).
 *
 * - Webhooks: Standard Webhooks signatures (5-minute tolerance, via the SDK's verifier)
 *   plus replay protection on `webhook-id` through `public.webhook_events`.
 * - Identity binding: a one-time code (stored only as an HMAC) in `public.channel_bindings`.
 *   The person texts `VERIFY <code>` from the bound handle to the Photon line.
 * - Verified senders can delegate a request, approve or deny a pending approval by reply,
 *   and receive Dream summaries.
 *
 * Missing credentials are reported as `unconfigured/blocked: <reason>`; nothing is ever mock-sent.
 * Outbound sends are single-attempt with an idempotency key and are never retried when uncertain.
 * This module also holds the channel store shared with the Primitive (email) channel.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { ApiError, Photon, TransportError, verifyWebhook, WebhookVerificationError } from "@photon-ai/api";
import { asService, type Tx } from "../db/client";
import { enqueue } from "../jobs/queue";
import { formatPhone } from "../phone";

/* ------------------------------------------------------------------ configuration */

export type ChannelKind = "photon" | "email";

export type ProviderConfig =
  | { configured: true; missing: [] }
  | { configured: false; missing: string[]; reason: string };

function configFrom(required: readonly string[], env: Record<string, string | undefined>): ProviderConfig {
  const missing = required.filter((k) => !env[k]);
  if (!missing.length) return { configured: true, missing: [] };
  return { configured: false, missing, reason: `unconfigured/blocked: ${missing.join(", ")} not set` };
}

export const PHOTON_ENV = ["PHOTON_API_KEY", "PHOTON_PROJECT_ID", "PHOTON_WEBHOOK_SECRET"] as const;
export const PHOTON_API_VERSION = "2026-07-01";

export function photonConfig(env: Record<string, string | undefined> = process.env): ProviderConfig {
  return configFrom(PHOTON_ENV, env);
}

export { configFrom as providerConfigFrom };

/* ------------------------------------------------------------------ identity binding codes */

export const VERIFY_CODE_TTL_SECONDS = 15 * 60;
export const VERIFY_MAX_ATTEMPTS_PER_HOUR = 5;

export function normalizeHandle(channel: ChannelKind, handle: string): string {
  const h = handle.trim();
  if (channel === "email" || h.includes("@")) return h.toLowerCase();
  return h.replace(/[\s().-]/g, "");
}

export function validHandle(channel: ChannelKind, handle: string): boolean {
  const h = normalizeHandle(channel, handle);
  const email = /^[^\s@]{1,64}@[^\s@]{1,253}\.[a-z]{2,}$/i.test(h);
  if (channel === "email") return email;
  return email || /^\+[1-9]\d{6,14}$/.test(h);
}

export function generateVerifyCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

function codeMac(secret: string, channel: ChannelKind, handle: string, code: string, expiresAt: number): string {
  return createHmac("sha256", secret).update(`asc-verify-v1|${channel}|${normalizeHandle(channel, handle)}|${code}|${expiresAt}`).digest("hex");
}

/** Stored form: `v1$<expiresAtUnixSeconds>$<hex hmac>`. The plain code is never stored. */
export function hashVerifyCode(secret: string, channel: ChannelKind, handle: string, code: string, expiresAt: number): string {
  return `v1$${expiresAt}$${codeMac(secret, channel, handle, code, expiresAt)}`;
}

export function checkVerifyCode(
  stored: string | null,
  secret: string,
  channel: ChannelKind,
  handle: string,
  code: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): "ok" | "expired" | "mismatch" {
  if (!stored) return "mismatch";
  const [v, exp, mac] = stored.split("$");
  const expiresAt = Number(exp);
  if (v !== "v1" || !mac || !Number.isFinite(expiresAt)) return "mismatch";
  const expected = Buffer.from(codeMac(secret, channel, handle, code, expiresAt), "hex");
  const got = Buffer.from(mac, "hex");
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return "mismatch";
  return nowSeconds > expiresAt ? "expired" : "ok";
}

export function verifyCodeExpiry(stored: string | null): number | null {
  const exp = Number(stored?.split("$")[1]);
  return Number.isFinite(exp) ? exp : null;
}

/** Accepts "VERIFY 123456" (case-insensitive) anywhere in the text. */
export function extractVerifyCode(text: string | null | undefined): string | null {
  const m = /\bverify\s*:?\s*(\d{6})\b/i.exec(text ?? "");
  return m ? m[1]! : null;
}

export function bindingSecret(env: Record<string, string | undefined> = process.env): string {
  const s = env.ASCENDANT_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("ASCENDANT_SESSION_SECRET must be at least 32 characters");
  return s;
}

/* ------------------------------------------------------------------ channel store */

export type ChannelBinding = {
  id: string;
  owner_id: string;
  channel: ChannelKind;
  handle: string;
  verified: boolean;
  verify_code_hash: string | null;
};

export type ApprovalDecision =
  | { status: "approved" | "rejected"; approvalId: string; taskId: string; taskQueued: boolean }
  | { status: "not_found" | "ambiguous" | "already_decided"; ref: string };

export interface ChannelTx {
  findBinding(channel: ChannelKind, handle: string): Promise<ChannelBinding | null>;
  markVerified(bindingId: string): Promise<void>;
  /** Increments and returns the verification attempt count in the current hour. */
  countVerifyAttempt(bindingId: string): Promise<number>;
  recordDelegation(ownerId: string, input: { channel: ChannelKind; sourceId: string; text: string }): Promise<{ conversationId: string } | { error: string }>;
  decideApproval(ownerId: string, ref: string, decision: "approved" | "rejected", channel: ChannelKind): Promise<ApprovalDecision>;
}

export type WebhookOutcome = {
  status: "verified" | "delegated" | "approval_decided" | "inbox" | "rejected" | "ignored";
  reason?: string;
  ownerId?: string;
  [k: string]: unknown;
};

export interface ChannelStore {
  /**
   * Records the event (provider, eventId) and runs `fn` in the same transaction.
   * A second delivery of the same event id is reported as a duplicate and never processed again.
   */
  withEvent<T extends WebhookOutcome>(
    provider: string,
    eventId: string,
    event: unknown,
    fn: (tx: ChannelTx) => Promise<T>,
  ): Promise<{ duplicate: true } | { duplicate: false; outcome: T }>;
}

function pgChannelTx(tx: Tx): ChannelTx {
  return {
    async findBinding(channel, handle) {
      const rows = await tx<ChannelBinding[]>`
        select id, owner_id, channel, handle, verified, verify_code_hash from public.channel_bindings
        where channel = ${channel} and handle = ${normalizeHandle(channel, handle)}`;
      return rows[0] ?? null;
    },
    async markVerified(bindingId) {
      await tx`update public.channel_bindings set verified = true, verify_code_hash = null where id = ${bindingId}`;
    },
    async countVerifyAttempt(bindingId) {
      const key = `channel-verify:${bindingId}`;
      const rows = await tx<{ count: number }[]>`
        insert into public.rate_limits (key, window_start, count) values (${key}, now(), 1)
        on conflict (key) do update set
          count = case when public.rate_limits.window_start < now() - interval '1 hour' then 1 else public.rate_limits.count + 1 end,
          window_start = case when public.rate_limits.window_start < now() - interval '1 hour' then now() else public.rate_limits.window_start end
        returning count`;
      return rows[0]!.count;
    },
    async recordDelegation(ownerId, input) {
      const [agent] = await tx<{ id: string }[]>`select id from public.agents where owner_id = ${ownerId} order by created_at limit 1`;
      if (!agent) return { error: "no agent provisioned for this user" };
      const title = input.channel === "photon" ? "Messages via Photon" : "Messages via email";
      let [conv] = await tx<{ id: string }[]>`
        select id from public.conversations where owner_id = ${ownerId} and title = ${title} and not archived order by created_at limit 1`;
      if (!conv) {
        [conv] = await tx<{ id: string }[]>`
          insert into public.conversations (owner_id, agent_id, title) values (${ownerId}, ${agent.id}, ${title}) returning id`;
      }
      await tx`
        insert into public.messages (conversation_id, owner_id, role, content, metadata, client_id)
        values (${conv!.id}, ${ownerId}, 'user', ${input.text.slice(0, 20000)},
                ${tx.json({ channel: input.channel, source_message_id: input.sourceId, delegated: true })}, ${`${input.channel}:${input.sourceId}`})
        on conflict (conversation_id, client_id) do nothing`;
      return { conversationId: conv!.id };
    },
    async decideApproval(ownerId, ref, decision, channel) {
      const prefix = ref.toLowerCase();
      const matches = await tx<{ id: string; task_id: string; status: string }[]>`
        select id, task_id, status from public.approvals
        where owner_id = ${ownerId} and id::text like ${prefix + "%"}
        order by created_at desc limit 5`;
      const pending = matches.filter((m) => m.status === "pending");
      if (!matches.length) return { status: "not_found", ref };
      if (!pending.length) return { status: "already_decided", ref };
      if (pending.length > 1) return { status: "ambiguous", ref };
      const a = pending[0]!;
      const updated = await tx`
        update public.approvals set status = ${decision}, decided_at = now(), channel = ${channel}
        where id = ${a.id} and owner_id = ${ownerId} and status = 'pending' returning id`;
      if (!updated.length) return { status: "already_decided", ref };
      let taskQueued = false;
      if (decision === "approved") {
        const t = await tx`
          update public.tasks set status = 'queued' where id = ${a.task_id} and owner_id = ${ownerId} and status = 'awaiting_approval' returning id`;
        if (t.length) {
          await enqueue("task_run", { taskId: a.task_id }, { pool: "live", ownerId, idempotencyKey: `task_run:${a.task_id}`, tx });
          taskQueued = true;
        }
      } else {
        await tx`update public.tasks set status = 'canceled' where id = ${a.task_id} and owner_id = ${ownerId} and status = 'awaiting_approval'`;
      }
      await tx`
        insert into public.task_events (task_id, owner_id, kind, payload)
        values (${a.task_id}, ${ownerId}, 'approval_decided', ${tx.json({ approvalId: a.id, decision, channel })})`;
      return { status: decision, approvalId: a.id, taskId: a.task_id, taskQueued };
    },
  };
}

/** Postgres-backed store (service role; webhook_events and rate_limits have no client grants). */
export function pgChannelStore(): ChannelStore {
  return {
    async withEvent(provider, eventId, event, fn) {
      return asService(async (tx) => {
        const inserted = await tx`
          insert into public.webhook_events (provider, event_id, payload)
          values (${provider}, ${eventId}, ${tx.json({ event } as never)})
          on conflict (provider, event_id) do nothing returning event_id`;
        if (!inserted.length) return { duplicate: true as const };
        const outcome = await fn(pgChannelTx(tx));
        await tx`
          update public.webhook_events set payload = payload || ${tx.json({ outcome } as never)}
          where provider = ${provider} and event_id = ${eventId}`;
        return { duplicate: false as const, outcome };
      });
    },
  };
}

/* ------------------------------------------------------------------ webhook handling */

export type PhotonRoute = { spaceId: string; agentUserId: string; parentMessageId: string };

export type WebhookResponse = {
  status: number;
  body: Record<string, unknown>;
  /** A reply to send after the event commits (only for verified senders on a configured channel). */
  reply?: { ownerId: string; route: PhotonRoute; text: string; idempotencyKey: string };
  /** A text conversation turn: the agent replies after the webhook is acknowledged. */
  agentTurn?: { ownerId: string; conversationId: string; route: PhotonRoute; idempotencyKey: string };
};

type PhotonEvent = {
  id?: string;
  type?: string;
  data?: { projectId?: string; object?: PhotonMessage };
};
type PhotonMessage = {
  id?: string;
  platform?: string;
  content?: { type?: string; text?: string };
  sentBy?: { id?: string; handle?: string; kind?: string };
  receivedBy?: { id?: string };
  space?: { id?: string };
};

const APPROVAL_COMMAND = /^\s*(approve|yes|deny|no)\s+([0-9a-f]{6,36})\s*\.?\s*$/i;

export async function processPhotonEvent(evt: PhotonEvent, tx: ChannelTx, deps: { bindingSecret: string; nowSeconds?: number }): Promise<WebhookOutcome & { replyText?: string; route?: PhotonRoute }> {
  if (evt.type !== "message.received") return { status: "ignored", reason: `event type ${evt.type ?? "unknown"}` };
  const msg = evt.data?.object;
  const handle = msg?.sentBy?.handle;
  if (!msg?.id || !handle) return { status: "ignored", reason: "message without sender handle" };
  const text = msg.content?.type === "text" ? (msg.content.text ?? "") : "";
  const route = msg.space?.id && msg.receivedBy?.id ? { spaceId: msg.space.id, agentUserId: msg.receivedBy.id, parentMessageId: msg.id } : undefined;

  const binding = await tx.findBinding("photon", handle);
  if (!binding) return { status: "rejected", reason: "unbound_sender" };

  if (!binding.verified && binding.verify_code_hash === null) {
    // Linked when the agent texted this number; replying confirms the person is in the conversation.
    await tx.markVerified(binding.id);
  } else if (!binding.verified) {
    const code = extractVerifyCode(text);
    if (!code) return { status: "rejected", reason: "unverified_sender" };
    if ((await tx.countVerifyAttempt(binding.id)) > VERIFY_MAX_ATTEMPTS_PER_HOUR) return { status: "rejected", reason: "verify_rate_limited" };
    const check = checkVerifyCode(binding.verify_code_hash, deps.bindingSecret, "photon", binding.handle, code, deps.nowSeconds);
    if (check !== "ok") return { status: "rejected", reason: `verify_code_${check}` };
    await tx.markVerified(binding.id);
    return { status: "verified", ownerId: binding.owner_id, route, replyText: "This number is now linked to your Ascendence agent." };
  }

  const cmd = APPROVAL_COMMAND.exec(text);
  if (cmd) {
    const decision = /^(approve|yes)$/i.test(cmd[1]!) ? "approved" : "rejected";
    const r = await tx.decideApproval(binding.owner_id, cmd[2]!, decision, "photon");
    return { status: "approval_decided", ownerId: binding.owner_id, decision: r, route, replyText: approvalReplyText(r) };
  }

  if (!text.trim()) return { status: "ignored", ownerId: binding.owner_id, reason: `unsupported content ${msg.content?.type ?? "unknown"}` };
  const d = await tx.recordDelegation(binding.owner_id, { channel: "photon", sourceId: msg.id, text });
  if ("error" in d) return { status: "rejected", ownerId: binding.owner_id, reason: d.error };
  return {
    status: "delegated",
    ownerId: binding.owner_id,
    conversationId: d.conversationId,
    route,
    agentTurn: true,
  };
}

function approvalReplyText(r: ApprovalDecision): string {
  switch (r.status) {
    case "approved":
      return `Approved ${r.approvalId.slice(0, 8)}. ${r.taskQueued ? "The task is queued." : "The task was not waiting for approval, so nothing was queued."}`;
    case "rejected":
      return `Denied ${r.approvalId.slice(0, 8)}. Nothing will run.`;
    case "ambiguous":
      return `More than one approval matches ${r.ref}. Reply with more characters of the reference.`;
    case "already_decided":
      return `Approval ${r.ref} was already decided.`;
    default:
      return `No approval matches ${r.ref}.`;
  }
}

function headerOf(h: Headers | Record<string, string | undefined>, name: string): string | undefined {
  if (typeof (h as Headers).get === "function") return (h as Headers).get(name) ?? undefined;
  const rec = h as Record<string, string | undefined>;
  return rec[name] ?? rec[name.toLowerCase()];
}

export async function handlePhotonWebhook(
  raw: string,
  headers: Headers | Record<string, string | undefined>,
  deps: { secret: string | undefined; store: ChannelStore; bindingSecret: string; nowSeconds?: number },
): Promise<WebhookResponse> {
  if (!deps.secret) return { status: 503, body: { error: "unconfigured/blocked: PHOTON_WEBHOOK_SECRET not set" } };
  const hdrs = {
    "webhook-id": headerOf(headers, "webhook-id"),
    "webhook-timestamp": headerOf(headers, "webhook-timestamp"),
    "webhook-signature": headerOf(headers, "webhook-signature"),
  };
  try {
    verifyWebhook(raw, hdrs, { secret: deps.secret });
  } catch (e) {
    if (e instanceof WebhookVerificationError) return { status: 400, body: { error: "invalid_signature" } };
    if (e instanceof TypeError) return { status: 503, body: { error: "unconfigured/blocked: PHOTON_WEBHOOK_SECRET is not a whsec_ signing secret" } };
    throw e;
  }
  let evt: PhotonEvent;
  try {
    evt = JSON.parse(raw) as PhotonEvent;
  } catch {
    return { status: 400, body: { error: "invalid_json" } };
  }
  const eventId = hdrs["webhook-id"]!;
  const r = await deps.store.withEvent("photon", eventId, evt, (tx) => processPhotonEvent(evt, tx, deps));
  if (r.duplicate) return { status: 200, body: { status: "duplicate", eventId } };
  const { replyText, route, ...outcome } = r.outcome;
  const res: WebhookResponse = { status: 200, body: { eventId, status: outcome.status, reason: outcome.reason } };
  if (replyText && route && outcome.ownerId) res.reply = { ownerId: outcome.ownerId, route, text: replyText, idempotencyKey: `reply-${route.parentMessageId}` };
  if (outcome.agentTurn && route && outcome.ownerId && typeof outcome.conversationId === "string") {
    res.agentTurn = { ownerId: outcome.ownerId, conversationId: outcome.conversationId, route, idempotencyKey: `reply-${route.parentMessageId}` };
  }
  return res;
}

/* ------------------------------------------------------------------ outbound (real sends only) */

export type SendResult =
  | { status: "sent"; providerId: string; providerStatus: string }
  | { status: "blocked"; reason: string }
  | { status: "failed"; reason: string }
  | { status: "uncertain"; reason: string }
  | { status: "already_attempted"; previous: Record<string, unknown> };

/** Claims an outbound send key. Returns the previous record when the key was already used (never resend). */
export async function claimOutbound(provider: string, key: string, record: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  return asService(async (tx) => {
    const ins = await tx`
      insert into public.webhook_events (provider, event_id, payload) values (${provider}, ${key}, ${tx.json({ ...record, status: "pending" } as never)})
      on conflict (provider, event_id) do nothing returning event_id`;
    if (ins.length) return null;
    const [prev] = await tx<{ payload: Record<string, unknown> }[]>`select payload from public.webhook_events where provider = ${provider} and event_id = ${key}`;
    return prev?.payload ?? {};
  });
}

export async function finishOutbound(provider: string, key: string, result: Record<string, unknown>) {
  await asService((tx) => tx`
    update public.webhook_events set payload = payload || ${tx.json(result as never)} where provider = ${provider} and event_id = ${key}`);
}

function photonClient(): Photon {
  return new Photon({
    headers: { Authorization: `Bearer ${process.env.PHOTON_API_KEY}`, "Photon-Version": PHOTON_API_VERSION },
    timeoutMs: 15_000,
    retry: false,
  });
}

/** Sends one text into an existing Photon Space. Single attempt; a timeout is recorded as uncertain and never retried. */
export async function sendPhotonText(ownerId: string, route: PhotonRoute, text: string, idempotencyKey: string, kind: string): Promise<SendResult> {
  const cfg = photonConfig();
  if (!cfg.configured) return { status: "blocked", reason: cfg.reason };
  const prev = await claimOutbound("photon.outbound", idempotencyKey, { ownerId, kind, spaceId: route.spaceId, at: new Date().toISOString() });
  if (prev) return { status: "already_attempted", previous: prev };
  try {
    const m = await photonClient().projects.sendMessage({
      path: { id: process.env.PHOTON_PROJECT_ID! },
      headers: { idempotencyKey },
      // Conversational replies go in the chat as normal messages, not as threaded iMessage replies.
      body: { spaceId: route.spaceId, senderId: route.agentUserId, ...(kind === "agent_reply" ? {} : { parentMessageId: route.parentMessageId }), content: { type: "text", format: "plain", text } },
    });
    const result = { status: "sent" as const, providerId: String(m.id), providerStatus: String(m.status) };
    await finishOutbound("photon.outbound", idempotencyKey, result);
    return result;
  } catch (e) {
    const result: SendResult = e instanceof ApiError
      ? { status: "failed", reason: `HTTP ${e.status}: ${e.message}`.slice(0, 300) }
      : { status: "uncertain", reason: e instanceof TransportError ? `transport: ${e.message}`.slice(0, 300) : String(e).slice(0, 300) };
    await finishOutbound("photon.outbound", idempotencyKey, result);
    return result;
  }
}

/** The account a phone number is linked to, if any. One number belongs to at most one account. */
export async function numberOwner(handle: string): Promise<string | null> {
  const rows = await asService((tx) => tx<{ owner_id: string }[]>`
    select owner_id from public.channel_bindings where channel = 'photon' and handle = ${normalizeHandle("photon", handle)}`);
  return rows[0]?.owner_id ?? null;
}

/**
 * Links a number the agent texted to this account so replies reach this agent. Never moves a number
 * that is already linked elsewhere. The link has no verify code; it becomes verified when the
 * number first texts back.
 */
export async function linkNumber(ownerId: string, handle: string): Promise<void> {
  await asService((tx) => tx`
    insert into public.channel_bindings (owner_id, channel, handle, verified, verify_code_hash)
    values (${ownerId}, 'photon', ${normalizeHandle("photon", handle)}, false, null)
    on conflict (channel, handle) do nothing`);
}

/** Saves a text the agent sent into the owner's text conversation, so replies have context. */
export async function recordOutboundText(ownerId: string, text: string): Promise<void> {
  await asService(async (tx) => {
    const [agent] = await tx<{ id: string }[]>`select id from public.agents where owner_id = ${ownerId} order by created_at limit 1`;
    if (!agent) return;
    const title = "Messages via Photon";
    let [conv] = await tx<{ id: string }[]>`
      select id from public.conversations where owner_id = ${ownerId} and title = ${title} and not archived order by created_at limit 1`;
    if (!conv) [conv] = await tx<{ id: string }[]>`insert into public.conversations (owner_id, agent_id, title) values (${ownerId}, ${agent.id}, ${title}) returning id`;
    await tx`insert into public.messages (conversation_id, owner_id, role, content, status, metadata)
      values (${conv!.id}, ${ownerId}, 'assistant', ${text.slice(0, 20000)}, 'complete', ${tx.json({ channel: "photon", outbound: true })})`;
  });
}

/** The shared iMessage line Ascendence texts from. Override with PHOTON_IMESSAGE_LINE. */
export function imessageLine(env: Record<string, string | undefined> = process.env): string {
  return env.PHOTON_IMESSAGE_LINE?.trim() || "+16285024773";
}

/**
 * Texts a phone number from the shared iMessage line, starting the direct chat if needed.
 * Photon only opens a chat with a number that has an assignment on the line; otherwise this is
 * `blocked` before anything is sent. Single attempt; never retried.
 */
export async function sendPhotonToHandle(ownerId: string, handle: string, text: string, idempotencyKey: string, kind: string): Promise<SendResult> {
  const cfg = photonConfig();
  if (!cfg.configured) return { status: "blocked", reason: "Texting isn't set up yet." };
  const prev = await claimOutbound("photon.outbound", idempotencyKey, { ownerId, kind, to: handle, at: new Date().toISOString() });
  if (prev) return { status: "already_attempted", previous: prev };
  const id = process.env.PHOTON_PROJECT_ID!;
  const client = photonClient();
  let result: SendResult;
  let spaceId: string;
  let senderId: string;
  try {
    const line = await client.projects.createOrGetUser({ path: { id }, body: { handle: imessageLine(), platform: "imessage" } });
    const peer = await client.projects.createOrGetUser({ path: { id }, body: { handle, platform: "imessage" } });
    const space = await client.projects.createOrGetSpace({ path: { id }, body: { participantIds: [String(line.id), String(peer.id)], platform: "imessage" } });
    if (!space?.id) throw new Error("Photon returned no Space");
    spaceId = String(space.id);
    senderId = String(line.id);
  } catch (e) {
    // Nothing was sent yet, so this is a definite failure, not an uncertain send.
    result = { status: "blocked", reason: e instanceof ApiError && (e.status === 422 || e.status === 403)
      ? `I can't text ${formatPhone(handle)} yet. Have them send "hi" to ${formatPhone(imessageLine())} once, then ask me again.`
      : `I couldn't reach ${formatPhone(handle)} by text right now. Want me to call instead?` };
    await finishOutbound("photon.outbound", idempotencyKey, result);
    return result;
  }
  try {
    const m = await client.projects.sendMessage({
      path: { id },
      headers: { idempotencyKey },
      body: { spaceId, senderId, content: { type: "text", format: "plain", text } },
    });
    result = { status: "sent", providerId: String(m.id), providerStatus: String(m.status) };
  } catch (e) {
    result = e instanceof ApiError && e.status === 403 && /must message this shared line/i.test(e.message)
      ? { status: "blocked", reason: `I can't text ${formatPhone(handle)} yet. Have them send "hi" to ${formatPhone(imessageLine())} once, then ask me again.` }
      : e instanceof ApiError
      ? { status: "failed", reason: `HTTP ${e.status}: ${e.message}`.slice(0, 300) }
      : { status: "uncertain", reason: e instanceof TransportError ? `transport: ${e.message}`.slice(0, 300) : String(e).slice(0, 300) };
  }
  await finishOutbound("photon.outbound", idempotencyKey, result);
  return result;
}


/** The most recent reply route (Space + agent user) from a verified sender, required for proactive sends. */
export async function latestPhotonRoute(ownerId: string): Promise<PhotonRoute | null> {
  const rows = await asService((tx) => tx<{ route: PhotonRoute | null }[]>`
    select payload->'outcome'->'route' as route from public.webhook_events
    where provider = 'photon' and payload->'outcome'->>'ownerId' = ${ownerId} and payload->'outcome' ? 'route'
    order by received_at desc limit 1`);
  return rows[0]?.route ?? null;
}

/** Sends a Dream summary to the owner's verified Photon handle. Facts only, read from the session row. */
export async function sendDreamSummary(sessionId: string): Promise<SendResult> {
  const [s] = await asService((tx) => tx<{ owner_id: string; name: string; status: string; completed_episodes: number; failed_episodes: number; evaluation_episodes: number; promoted: boolean }[]>`
    select owner_id, name, status, completed_episodes, failed_episodes, evaluation_episodes, promoted from public.dream_sessions where id = ${sessionId}`);
  if (!s) return { status: "failed", reason: "dream session not found" };
  const text = dreamSummaryText(s);
  return sendToOwner(s.owner_id, text, `dream-summary-${sessionId}`, "dream_summary");
}

export function dreamSummaryText(s: { name: string; status: string; completed_episodes: number; failed_episodes: number; evaluation_episodes: number; promoted: boolean }): string {
  const verdict = s.promoted ? "A candidate passed the promotion gate and was promoted." : s.status === "no_improvement" ? "No candidate improved, so nothing was promoted." : `Nothing was promoted (status: ${s.status}).`;
  return `Dream "${s.name}" finished: ${s.completed_episodes} practice episodes, ${s.failed_episodes} failed, ${s.evaluation_episodes} evaluation episodes. ${verdict}`;
}

/** Asks the owner to approve or deny a pending approval by reply. */
export async function sendApprovalRequest(approvalId: string, summary: string): Promise<SendResult> {
  const [a] = await asService((tx) => tx<{ owner_id: string; status: string }[]>`select owner_id, status from public.approvals where id = ${approvalId}`);
  if (!a) return { status: "failed", reason: "approval not found" };
  if (a.status !== "pending") return { status: "failed", reason: `approval is ${a.status}` };
  const ref = approvalId.slice(0, 8);
  return sendToOwner(a.owner_id, `${summary}\nReply APPROVE ${ref} or DENY ${ref}.`, `approval-request-${approvalId}`, "approval_request");
}

/** Sends one text to the owner's verified handle, into the Space of their latest inbound message. */
export async function sendToOwner(ownerId: string, text: string, key: string, kind: string): Promise<SendResult> {
  const cfg = photonConfig();
  if (!cfg.configured) return { status: "blocked", reason: cfg.reason };
  const [b] = await asService((tx) => tx`select id from public.channel_bindings where owner_id = ${ownerId} and channel = 'photon' and verified limit 1`);
  if (!b) return { status: "blocked", reason: "no verified Photon handle for this user" };
  const route = await latestPhotonRoute(ownerId);
  if (!route) return { status: "blocked", reason: "no inbound Photon message from this user yet; Photon only sends into an existing Space" };
  return sendPhotonText(ownerId, { ...route }, text, key, kind);
}

/* ------------------------------------------------------------------ live check */

export type LiveCheck = { provider: "photon" | "primitive"; status: "ok" | "unconfigured" | "error"; detail: Record<string, unknown> };

/** Real supported call: GET /v1/projects/{projectId}. */
export async function checkPhotonLive(): Promise<LiveCheck> {
  const cfg = photonConfig();
  if (!cfg.configured) return { provider: "photon", status: "unconfigured", detail: { missing: cfg.missing, reason: cfg.reason } };
  const t = Date.now();
  try {
    const p = await photonClient().projects.get({ path: { projectId: process.env.PHOTON_PROJECT_ID! } });
    return { provider: "photon", status: "ok", detail: { latencyMs: Date.now() - t, projectName: typeof p.name === "string" ? p.name : null, apiVersion: PHOTON_API_VERSION } };
  } catch (e) {
    return { provider: "photon", status: "error", detail: { latencyMs: Date.now() - t, error: e instanceof ApiError ? `HTTP ${e.status}` : (e as Error).message.slice(0, 200) } };
  }
}

export async function saveProviderStatus(c: LiveCheck) {
  await asService((tx) => tx`
    insert into public.provider_status (provider, status, detail, checked_at) values (${c.provider}, ${c.status}, ${tx.json(c.detail as never)}, now())
    on conflict (provider) do update set status = excluded.status, detail = excluded.detail, checked_at = now()`);
}

export function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}
