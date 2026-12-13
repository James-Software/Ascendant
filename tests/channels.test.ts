import { randomBytes } from "node:crypto";
import { signWebhookPayload, WEBHOOK_VERSION, type EmailReceivedEvent } from "@primitivedotdev/sdk/webhook";
import { Webhook } from "standardwebhooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  dreamSummaryText,
  handlePhotonWebhook,
  hashVerifyCode,
  normalizeHandle,
  photonConfig,
  type ChannelBinding,
  type ChannelStore,
  type ChannelTx,
  type WebhookOutcome,
} from "../src/lib/providers/photon";
import {
  handlePrimitiveWebhook,
  primitiveConfig,
  replyScopeHash,
  syntheticEmailEnvironment,
  SYNTHETIC_EMAIL_LABEL,
} from "../src/lib/providers/primitive";

// FIXTURES: fixed clock, synthetic identities, and signing keys used only in this suite.
const now = new Date("2026-12-13T19:00:00Z");
const nowSeconds = now.getTime() / 1000;
const bindingSecret = "fixture-binding-key-not-for-production";
const photonSecret = `whsec_${randomBytes(32).toString("base64")}`;
const primitiveSecret = "fixture-primitive-signing-key";
const ownerId = "fixture-owner";
const phoneHandle = "+14155550123";
const emailHandle = "ada@example.com";
const photonWebhookId = "msg_fixture_delivery";
const primitiveEventId = `evt_${"ab".repeat(32)}`;

function bindingFixture(channel: ChannelBinding["channel"], overrides: Partial<ChannelBinding> = {}): ChannelBinding {
  return {
    id: `fixture-binding-${channel}`,
    owner_id: ownerId,
    channel,
    handle: channel === "photon" ? phoneHandle : emailHandle,
    verified: true,
    verify_code_hash: null,
    ...overrides,
  };
}

// TEST DOUBLE: in-memory ChannelStore that records the event and outcome, with no DB or provider calls.
function memoryChannelStore(bindings: ChannelBinding[] = []) {
  const events: { provider: string; eventId: string; event: unknown; outcome?: WebhookOutcome }[] = [];
  const attempts = new Map<string, number>();
  const tx = {
    findBinding: vi.fn<ChannelTx["findBinding"]>(async (channel, handle) =>
      bindings.find((b) => b.channel === channel && b.handle === normalizeHandle(channel, handle)) ?? null,
    ),
    markVerified: vi.fn<ChannelTx["markVerified"]>(async (id) => {
      const binding = bindings.find((b) => b.id === id);
      if (binding) {
        binding.verified = true;
        binding.verify_code_hash = null;
      }
    }),
    countVerifyAttempt: vi.fn<ChannelTx["countVerifyAttempt"]>(async (id) => {
      const count = (attempts.get(id) ?? 0) + 1;
      attempts.set(id, count);
      return count;
    }),
    recordDelegation: vi.fn<ChannelTx["recordDelegation"]>(async () => ({ conversationId: "fixture-conversation" })),
    decideApproval: vi.fn<ChannelTx["decideApproval"]>(async (_owner, ref, decision) => ({
      status: decision,
      approvalId: `${ref}-0000-4000-8000-000000000000`,
      taskId: "fixture-task",
      taskQueued: decision === "approved",
    })),
  };
  const store: ChannelStore = {
    async withEvent(provider, eventId, event, fn) {
      if (events.some((entry) => entry.provider === provider && entry.eventId === eventId)) return { duplicate: true };
      const entry: (typeof events)[number] = { provider, eventId, event };
      events.push(entry);
      const outcome = await fn(tx);
      entry.outcome = outcome;
      return { duplicate: false, outcome };
    },
  };
  const withEvent = vi.spyOn(store, "withEvent");
  return { store, withEvent, tx, events };
}

function expectNoChannelWrites(tx: ReturnType<typeof memoryChannelStore>["tx"]) {
  expect(tx.recordDelegation).not.toHaveBeenCalled();
  expect(tx.decideApproval).not.toHaveBeenCalled();
  expect(tx.markVerified).not.toHaveBeenCalled();
}

// FIXTURE: Photon message.received envelope signed with Standard Webhooks.
function photonFixture(text = "Summarize my upcoming tasks", handle = phoneHandle, timestamp = nowSeconds) {
  const event = {
    id: "pho_evt_fixture",
    type: "message.received",
    apiVersion: "2026-07-01",
    data: {
      projectId: "pho_prj_fixture",
      organizationId: "pho_org_fixture",
      object: {
        id: "pho_msg_fixture",
        platform: "imessage",
        status: "received",
        content: { type: "text", format: "plain", text },
        sentBy: { id: "pho_usr_fixture", handle, kind: "human", platform: "imessage" },
        receivedBy: { id: "pho_usr_agent" },
        space: { id: "pho_spc_fixture", kind: "direct" },
      },
    },
  };
  const raw = JSON.stringify(event);
  const headers = {
    "webhook-id": photonWebhookId,
    "webhook-timestamp": String(timestamp),
    "webhook-signature": new Webhook(photonSecret).sign(photonWebhookId, new Date(timestamp * 1000), raw),
  };
  return { event, raw, headers };
}

// FIXTURE: Primitive email.received envelope with simulated DMARC, SPF, and DKIM results.
function primitiveFixture(
  { auth = {}, timestamp = nowSeconds, attempt = 1 }: {
    auth?: Partial<EmailReceivedEvent["email"]["auth"]>;
    timestamp?: number;
    attempt?: number;
  } = {},
) {
  const event: EmailReceivedEvent = {
    id: primitiveEventId,
    event: "email.received",
    version: WEBHOOK_VERSION,
    delivery: { endpoint_id: "endpoint_fixture", attempt, attempted_at: now.toISOString() },
    email: {
      id: "eml_fixture",
      thread_id: "thread_fixture",
      received_at: now.toISOString(),
      smtp: { helo: "mail.example.com", mail_from: emailHandle, rcpt_to: ["agent@inbox.example"] },
      headers: {
        message_id: "<fixture@example.com>",
        subject: "Upcoming tasks",
        from: `Ada <${emailHandle}>`,
        to: "agent@inbox.example",
        date: now.toUTCString(),
      },
      content: { raw: null, download: null },
      parsed: {
        status: "complete",
        error: null,
        body_text: "Please summarize\nmy upcoming tasks.",
        body_html: null,
        reply_to: null,
        cc: null,
        bcc: null,
        to_addresses: null,
        in_reply_to: null,
        references: null,
        attachments: [],
        attachments_download_url: null,
      },
      analysis: {},
      auth: {
        spf: "pass",
        dmarc: "pass",
        dmarcPolicy: "reject",
        dmarcFromDomain: "example.com",
        dmarcSpfAligned: true,
        dmarcDkimAligned: true,
        dmarcSpfStrict: false,
        dmarcDkimStrict: false,
        dkimSignatures: [{ domain: "example.com", selector: "default", result: "pass", aligned: true, keyBits: 2048, algo: "rsa-sha256" }],
        ...auth,
      },
    },
  };
  const raw = JSON.stringify(event);
  const headers = { "Primitive-Signature": signWebhookPayload(raw, primitiveSecret, timestamp).header };
  return { event, raw, headers };
}

describe("Photon webhook", () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ["Date"] }).setSystemTime(now));
  afterEach(() => vi.useRealTimers());

  it("delegates a correctly signed text from a verified binding", async () => {
    const { store, tx } = memoryChannelStore([bindingFixture("photon")]);
    const { event, raw, headers } = photonFixture();
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "delegated", eventId: photonWebhookId } });
    expect(tx.recordDelegation).toHaveBeenCalledExactlyOnceWith(ownerId, {
      channel: "photon", sourceId: event.data.object.id, text: event.data.object.content.text,
    });
  });

  it("hands a text from a verified number to the agent instead of a canned reply", async () => {
    const { store } = memoryChannelStore([bindingFixture("photon")]);
    const { raw, headers } = photonFixture();
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result.reply).toBeUndefined();
    expect(result.agentTurn).toMatchObject({ ownerId, conversationId: "fixture-conversation", idempotencyKey: "reply-pho_msg_fixture" });
  });

  it("confirms a number the agent texted when it first replies, then hands it to the agent", async () => {
    const binding = bindingFixture("photon", { verified: false, verify_code_hash: null });
    const { store, tx } = memoryChannelStore([binding]);
    const { raw, headers } = photonFixture("hey, thanks!");
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(tx.markVerified).toHaveBeenCalledExactlyOnceWith(binding.id);
    expect(binding.verified).toBe(true);
    expect(result).toMatchObject({ status: 200, body: { status: "delegated" } });
    expect(result.agentTurn?.ownerId).toBe(ownerId);
  });

  it("still requires the VERIFY code for a number linked from Settings", async () => {
    const binding = bindingFixture("photon", { verified: false, verify_code_hash: "v1$9999999999$00" });
    const { store, tx } = memoryChannelStore([binding]);
    const { raw, headers } = photonFixture("hey");
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ body: { status: "rejected", reason: "unverified_sender" } });
    expect(result.agentTurn).toBeUndefined();
    expectNoChannelWrites(tx);
  });

  it.each(["tampered", "stale"] as const)("rejects a %s delivery before touching the store", async (kind) => {
    const { store, withEvent } = memoryChannelStore([bindingFixture("photon")]);
    const { raw, headers } = photonFixture(undefined, undefined, kind === "stale" ? nowSeconds - 301 : nowSeconds);
    const result = await handlePhotonWebhook(kind === "tampered" ? `${raw}\n` : raw, headers, {
      secret: photonSecret, store, bindingSecret, nowSeconds,
    });

    expect(result).toEqual({ status: 400, body: { error: "invalid_signature" } });
    expect(withEvent).not.toHaveBeenCalled();
  });

  it("deduplicates deliveries by webhook-id without delegating again", async () => {
    const { store, tx, events } = memoryChannelStore([bindingFixture("photon")]);
    const { raw, headers } = photonFixture();
    const deps = { secret: photonSecret, store, bindingSecret, nowSeconds };

    expect(await handlePhotonWebhook(raw, headers, deps)).toMatchObject({ status: 200, body: { status: "delegated" } });
    expect(await handlePhotonWebhook(raw, headers, deps)).toEqual({ status: 200, body: { status: "duplicate", eventId: photonWebhookId } });
    expect(events).toMatchObject([{ provider: "photon", eventId: photonWebhookId }]);
    expect(tx.findBinding).toHaveBeenCalledTimes(1);
    expect(tx.recordDelegation).toHaveBeenCalledTimes(1);
  });

  it("rejects an unbound sender without writing or returning a reply", async () => {
    const { store, tx } = memoryChannelStore([bindingFixture("email")]);
    const { raw, headers } = photonFixture();
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "rejected", reason: "unbound_sender" } });
    expect(result.reply).toBeUndefined();
    expectNoChannelWrites(tx);
  });

  it("reports a missing signing secret as unconfigured/blocked", async () => {
    const { store, withEvent } = memoryChannelStore();
    const { raw, headers } = photonFixture();
    const result = await handlePhotonWebhook(raw, headers, { secret: undefined, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 503, body: { error: expect.stringMatching(/^unconfigured\/blocked:/) } });
    expect(withEvent).not.toHaveBeenCalled();
  });

  it("verifies an unverified binding using a valid code and normalized sender handle", async () => {
    const binding = bindingFixture("photon", {
      verified: false,
      verify_code_hash: hashVerifyCode(bindingSecret, "photon", phoneHandle, "123456", nowSeconds + 900),
    });
    const { store, tx } = memoryChannelStore([binding]);
    const { raw, headers } = photonFixture("VERIFY 123456", "+1 (415) 555-0123");
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "verified" } });
    expect(tx.markVerified).toHaveBeenCalledExactlyOnceWith(binding.id);
    expect(binding).toMatchObject({ verified: true, verify_code_hash: null });
    expect(tx.recordDelegation).not.toHaveBeenCalled();
    expect(tx.decideApproval).not.toHaveBeenCalled();
  });

  it.each([
    { reason: "verify_code_mismatch", text: "VERIFY 654321", expiryOffset: 900 },
    { reason: "verify_code_expired", text: "VERIFY 123456", expiryOffset: -1 },
    { reason: "unverified_sender", text: "Summarize my upcoming tasks", expiryOffset: 900 },
  ])("rejects an unverified binding with $reason", async ({ reason, text, expiryOffset }) => {
    const binding = bindingFixture("photon", {
      verified: false,
      verify_code_hash: hashVerifyCode(bindingSecret, "photon", phoneHandle, "123456", nowSeconds + expiryOffset),
    });
    const { store, tx } = memoryChannelStore([binding]);
    const { raw, headers } = photonFixture(text);
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "rejected", reason } });
    expect(result.reply).toBeUndefined();
    expectNoChannelWrites(tx);
  });

  it.each([
    ["APPROVE", "approved"],
    ["DENY", "rejected"],
  ] as const)("processes %s by reply from a verified sender", async (command, decision) => {
    const { store, tx } = memoryChannelStore([bindingFixture("photon")]);
    const { raw, headers } = photonFixture(`${command} abcdef12`);
    const result = await handlePhotonWebhook(raw, headers, { secret: photonSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "approval_decided" } });
    expect(tx.decideApproval).toHaveBeenCalledExactlyOnceWith(ownerId, "abcdef12", decision, "photon");
    expect(tx.recordDelegation).not.toHaveBeenCalled();
    expect(tx.markVerified).not.toHaveBeenCalled();
  });
});

describe("Primitive webhook", () => {
  it("puts correctly signed, authenticated mail from a verified binding into the inbox", async () => {
    const { store, events, tx } = memoryChannelStore([bindingFixture("email")]);
    const { raw, headers, event } = primitiveFixture();
    const result = await handlePrimitiveWebhook(raw, headers, { secret: primitiveSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "inbox", eventId: event.id } });
    expect(events).toMatchObject([{
      provider: "primitive",
      eventId: event.id,
      outcome: { status: "inbox", ownerId, item: { from: emailHandle, emailId: event.email.id, snippet: "Please summarize my upcoming tasks." } },
    }]);
    expectNoChannelWrites(tx);
  });

  it.each(["tampered", "unsigned", "stale"] as const)("rejects a %s delivery before touching the store", async (kind) => {
    const { store, withEvent } = memoryChannelStore([bindingFixture("email")]);
    const { raw, headers } = primitiveFixture({ timestamp: kind === "stale" ? nowSeconds - 301 : nowSeconds });
    const result = await handlePrimitiveWebhook(kind === "tampered" ? `${raw}\n` : raw, kind === "unsigned" ? {} : headers, {
      secret: primitiveSecret, store, bindingSecret, nowSeconds,
    });

    expect(result).toEqual({ status: 400, body: { error: "invalid_signature" } });
    expect(withEvent).not.toHaveBeenCalled();
  });

  it("deduplicates a new delivery attempt with the same payload event ID", async () => {
    const { store, events, tx } = memoryChannelStore([bindingFixture("email")]);
    const first = primitiveFixture();
    const replay = primitiveFixture({ attempt: 2 });
    const deps = { secret: primitiveSecret, store, bindingSecret, nowSeconds };

    expect(await handlePrimitiveWebhook(first.raw, first.headers, deps)).toMatchObject({ status: 200, body: { status: "inbox" } });
    expect(await handlePrimitiveWebhook(replay.raw, replay.headers, deps)).toEqual({ status: 200, body: { status: "duplicate", eventId: first.event.id } });
    expect(events).toMatchObject([{ provider: "primitive", eventId: first.event.id, outcome: { status: "inbox" } }]);
    expect(tx.findBinding).toHaveBeenCalledTimes(1);
    expectNoChannelWrites(tx);
  });

  it("rejects authenticated mail from an unbound sender", async () => {
    const { store, tx, events } = memoryChannelStore([bindingFixture("photon")]);
    const { raw, headers } = primitiveFixture();
    const result = await handlePrimitiveWebhook(raw, headers, { secret: primitiveSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "rejected", reason: "unbound_sender" } });
    expect(events).toMatchObject([{ outcome: { status: "rejected", reason: "unbound_sender" } }]);
    expect(events[0]?.outcome).not.toHaveProperty("item");
    expectNoChannelWrites(tx);
  });

  it("keeps signed mail that fails DMARC under a reject policy out of the inbox", async () => {
    const { store, events, tx } = memoryChannelStore([bindingFixture("email")]);
    const { raw, headers } = primitiveFixture({
      auth: { spf: "fail", dmarc: "fail", dmarcPolicy: "reject", dmarcSpfAligned: false, dmarcDkimAligned: false, dkimSignatures: [] },
    });
    const result = await handlePrimitiveWebhook(raw, headers, { secret: primitiveSecret, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 200, body: { status: "rejected", reason: "sender_not_authenticated:auth-suspicious" } });
    expect(events).toMatchObject([{ outcome: { status: "rejected" } }]);
    expect(events[0]?.outcome).not.toHaveProperty("item");
    expectNoChannelWrites(tx);
  });

  it("reports a missing signing secret as unconfigured/blocked", async () => {
    const { store, withEvent } = memoryChannelStore();
    const { raw, headers } = primitiveFixture();
    const result = await handlePrimitiveWebhook(raw, headers, { secret: undefined, store, bindingSecret, nowSeconds });

    expect(result).toMatchObject({ status: 503, body: { error: expect.stringMatching(/^unconfigured\/blocked:/) } });
    expect(withEvent).not.toHaveBeenCalled();
  });
});

describe("Channel helpers", () => {
  it.each([
    ["Photon", photonConfig],
    ["Primitive", primitiveConfig],
  ] as const)("reports %s unconfigured/blocked without credentials", (_provider, config) => {
    expect(config({})).toMatchObject({ configured: false, reason: expect.stringMatching(/^unconfigured\/blocked:/) });
  });

  it("labels the synthetic email environment and uses reserved .example addresses", () => {
    const environment = syntheticEmailEnvironment(42);

    expect(environment).toMatchObject({ fixture: true, label: SYNTHETIC_EMAIL_LABEL });
    expect(environment.inbox.length).toBeGreaterThan(0);
    for (const item of environment.inbox) {
      expect(item).toMatchObject({ fixture: true, from: expect.stringMatching(/@[^@]+\.example$/) });
    }
  });

  it("changes the reply approval scope when the body changes", () => {
    const reply = { eventId: primitiveEventId, emailId: "eml_fixture", to: emailHandle, body: "Thanks." };

    expect(replyScopeHash(reply)).not.toBe(replyScopeHash({ ...reply, body: "Thanks!" }));
  });

  it("describes a Dream with no improvement without claiming a promotion", () => {
    const summary = dreamSummaryText({
      name: "Fixture Dream", status: "no_improvement", completed_episodes: 3, failed_episodes: 1, evaluation_episodes: 2, promoted: false,
    });

    expect(summary).toContain('Dream "Fixture Dream" finished: 3 practice episodes, 1 failed, 2 evaluation episodes.');
    expect(summary).toContain("No candidate improved, so nothing was promoted.");
  });
});
