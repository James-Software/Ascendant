"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth/session";
import { asService } from "@/lib/db/client";
import {
  bindingSecret,
  checkPhotonLive,
  generateVerifyCode,
  hashVerifyCode,
  normalizeHandle,
  photonConfig,
  saveProviderStatus,
  validHandle,
  VERIFY_CODE_TTL_SECONDS,
  type ChannelKind,
  type SendResult,
} from "@/lib/providers/photon";
import { checkPrimitiveLive, loadInboxItem, MAX_REPLY_CHARS, primitiveConfig, replyScopeHash, sendApprovedReply } from "@/lib/providers/primitive";

const PATH = "/settings/channels";

export type BindingState =
  | { kind: "idle" }
  | { kind: "error"; message: string }
  | { kind: "code"; channel: ChannelKind; handle: string; code: string; expiresAt: number };

export async function startBinding(_prev: BindingState, form: FormData): Promise<BindingState> {
  const user = await requireUser();
  const channel = form.get("channel") === "email" ? "email" : "photon";
  const raw = String(form.get("handle") ?? "");
  if (!validHandle(channel, raw)) {
    return { kind: "error", message: channel === "email" ? "Enter an email address." : "Enter a phone number in E.164 form (+14155550123) or an iMessage email." };
  }
  const cfg = channel === "photon" ? photonConfig() : primitiveConfig();
  if (!cfg.configured) return { kind: "error", message: cfg.reason };
  const handle = normalizeHandle(channel, raw);
  const code = generateVerifyCode();
  const expiresAt = Math.floor(Date.now() / 1000) + VERIFY_CODE_TTL_SECONDS;
  const hash = hashVerifyCode(bindingSecret(), channel, handle, code, expiresAt);
  const rows = await asService((tx) => tx`
    insert into public.channel_bindings (owner_id, channel, handle, verified, verify_code_hash)
    values (${user.id}, ${channel}, ${handle}, false, ${hash})
    on conflict (channel, handle) do update
      set owner_id = excluded.owner_id, verified = false, verify_code_hash = excluded.verify_code_hash
      where public.channel_bindings.verified = false or public.channel_bindings.owner_id = excluded.owner_id
    returning id`);
  if (!rows.length) return { kind: "error", message: "That handle is already linked to another account." };
  revalidatePath(PATH);
  return { kind: "code", channel, handle, code, expiresAt };
}

export async function removeBinding(form: FormData) {
  const user = await requireUser();
  const id = String(form.get("id") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  await asService((tx) => tx`delete from public.channel_bindings where id = ${id} and owner_id = ${user.id}`);
  revalidatePath(PATH);
}

export async function checkProvidersNow() {
  await requireUser();
  const [p, m] = await Promise.all([checkPhotonLive(), checkPrimitiveLive()]);
  await saveProviderStatus(p);
  await saveProviderStatus(m);
  revalidatePath(PATH);
}

export type ReplyState =
  | { kind: "idle" }
  | { kind: "error"; message: string }
  | { kind: "review"; eventId: string; to: string; subject: string | null; body: string; scope: string }
  | { kind: "result"; result: SendResult };

export async function reviewReply(_prev: ReplyState, form: FormData): Promise<ReplyState> {
  const user = await requireUser();
  const eventId = String(form.get("eventId") ?? "");
  const body = String(form.get("body") ?? "").trim();
  if (!body) return { kind: "error", message: "Write a reply first." };
  if (body.length > MAX_REPLY_CHARS) return { kind: "error", message: `Replies are limited to ${MAX_REPLY_CHARS} characters.` };
  const item = await loadInboxItem(user.id, eventId);
  if (!item) return { kind: "error", message: "That email is not in your inbox." };
  return { kind: "review", eventId, to: item.from, subject: item.subject, body, scope: replyScopeHash({ eventId, emailId: item.emailId, to: item.from, body }) };
}

export async function sendReply(_prev: ReplyState, form: FormData): Promise<ReplyState> {
  const user = await requireUser();
  const result = await sendApprovedReply({
    ownerId: user.id,
    eventId: String(form.get("eventId") ?? ""),
    body: String(form.get("body") ?? ""),
    approvedScope: String(form.get("scope") ?? ""),
    confirmed: form.get("confirm") === "on",
  });
  revalidatePath(PATH);
  return { kind: "result", result };
}
