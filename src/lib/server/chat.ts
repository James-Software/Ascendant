import { cache } from "react";
import { redirect } from "next/navigation";
import { z } from "zod";
import OpenAI from "openai";
import { authMode, getSessionUser } from "@/lib/auth/session";
import { actorModelConfig, costMicros } from "@/lib/actor/llm-proposer";
import { asService, asUser, type Tx } from "@/lib/db/client";
import { enqueue } from "@/lib/jobs/queue";
import { makeWorld, type Mandate } from "@/lib/worlds";
import { amountMinor, fixtureRequest, paymentApproval, type Limits } from "@/app/api/chat/mandate";
import { describeCall, placeCall, placeCallTool, TEST_FIRST_MESSAGE, TEST_PURPOSE, type PlaceCallResult } from "@/lib/calls/place-call";
import { describeText, sendText, sendTextTool } from "@/lib/messaging/send-text";
import { linkNumber, numberOwner, recordOutboundText, sendPhotonToHandle } from "@/lib/providers/photon";
import { formatPhone } from "@/lib/phone";

export function configuredAuth() {
  try {
    const mode = authMode();
    if (mode === "dev" && process.env.NODE_ENV === "production" && process.env.ASCENDANT_ALLOW_DEV_AUTH_IN_PRODUCTION !== "1") return null;
    return mode;
  } catch {
    return null;
  }
}

export const currentUser = cache(async () => {
  const user = configuredAuth() && await getSessionUser();
  if (!user) redirect("/sign-in");
  return user;
});

export async function withinRateLimit(key: string, limit: number) {
  const [row] = await asService(tx => tx<{ count: number }[]>`
    insert into public.rate_limits as r (key, window_start, count)
    values (${key}, date_trunc('minute', now()), 1)
    on conflict (key) do update set window_start = excluded.window_start,
      count = case when r.window_start = excluded.window_start then r.count + 1 else 1 end
    returning count`);
  return row.count <= limit;
}

export class ChatError extends Error {}

/** The agent's standing instructions. Over text, replies stay short and conversational. */
export function agentInstructions(agent: { name: string; tone: string }, channel: "web" | "text" = "web") {
  const base = `You are ${agent.name}, a ${agent.tone} personal assistant in Ascendence. Respond in plain text. You cannot give approvals through model replies. You have two actions. The place_call tool phones a number from the Ascendence line. Use it only when the user asks you to call someone or to be called, with the number in E.164 and a short purpose. Ask for the number if you don't have it. Never use a call to pay, buy, cancel, or change an account; those need the user's approval in the web app. The send_text tool sends one iMessage from the Ascendence line to a number in E.164 (for a 10-digit US number, add +1). Use it only when the user asks you to text them or someone, and ask for the number if you don't have it. A number can only be texted after it has texted the Ascendence line (628) 502-4773 once; if a text is blocked for that reason, tell the user to text that line \"hi\" and ask again. Use at most one tool per message and never retry. The app reports the result; never claim a call rang, connected, or was answered, or that a text was delivered or read. To request a test chore, the user can send exactly “Pay my Bayview Power bill (fixture)” and approve its inline request.`;
  return channel === "text"
    ? `${base} You are texting with the user over iMessage right now: reply like a friend would, in one to three short sentences, plain text, no markdown or lists. Your reply is sent back to them automatically, so don't use send_text to reply to this same conversation.`
    : base;
}

type Recent = { id: string; title: string; archived: boolean };
type Activity = { id: string; title: string; status: string; conversation_id: string | null };
export const workspace = cache(async (uid: string) => asUser(uid, async tx => {
  const [profile] = await tx<{ display_name: string; name: string; paused: boolean; timezone: string }[]>`
    select p.display_name, a.name, a.preferences->'paused' = 'true'::jsonb as paused, p.timezone
    from public.profiles p join public.agents a on p.id = a.owner_id where p.id = ${uid}`;
  const recent = await tx<Recent[]>`select id, title, archived from public.conversations order by updated_at desc`;
  const activity = await tx<Activity[]>`select id, title, status, conversation_id from public.tasks
    order by (status in ('running','queued','verifying','awaiting_approval')) desc, created_at desc limit 100`;
  const [running] = await tx<{ count: number }[]>`select count(*)::int as count from public.tasks where status in ('running','verifying')`;
  const [next] = await tx<{ next_run_at: Date }[]>`select next_run_at from public.dream_schedules
    where not paused and next_run_at >= now() order by next_run_at limit 1`;
  const [lesson] = await tx<{ text: string }[]>`select text from public.shared_lessons where status='replicated' order by created_at desc limit 1`;
  return {
    ...profile, paused: Boolean(profile.paused), recent: [...recent], activity: [...activity], running: running.count,
    next: next?.next_run_at.toISOString() ?? null, lesson: lesson?.text ?? null, configured: Boolean(process.env.OPENAI_API_KEY),
    callMe: Boolean(process.env.ASCENDENCE_CALL_ME_NUMBER),
  };
}));
export type Workspace = Awaited<ReturnType<typeof workspace>>;

type Message = {
  id: string; role: string; content: string; status: string; time: string;
  task: string | null;
};
export type ChatTask = Activity & {
  mandate: Mandate & { facts: { amount: string } };
  approval: string | null;
  instruction: string;
  vm: string | null;
  reserved_minor: string;
  settled_minor: string;
  verified: boolean;
  receipt: {
    steps?: number; commits?: number; outcome?: string; verification?: string; durationMs?: number; policyVersion?: string;
    limits?: { transactionCapMinor: number; currency: string };
  } | null;
  event: string | null;
};
async function limits(tx: Tx, uid: string) {
  const [row] = await tx<Limits[]>`
    select transaction_cap_minor as account, per_task_cap_minor as per_task, currency,
      (select coalesce(sum(greatest(reserved, settled)), 0)::bigint from public.usage_ledger
       where owner_id = ${uid} and kind = 'transaction' and status in ('reserved','settled','uncertain')
       and created_at > now() - interval '30 days') as used
    from public.spending_limits where owner_id = ${uid}`;
  return row;
}

export async function thread(uid: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  return asUser(uid, async tx => {
    const [conversation] = await tx<Recent[]>`select id, title, archived from public.conversations where id = ${id}`;
    if (!conversation) return null;
    const messages = await tx<Message[]>`
      select id, role, content, status, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as time,
        case when metadata->>'kind' = 'fixture_approval' then metadata->>'taskId' end as task
      from public.messages where conversation_id = ${id} order by created_at, id`;
    const tasks = await tx<ChatTask[]>`
      select t.id, t.title, t.conversation_id, t.status, t.instruction, t.mandate, a.id as approval,
        t.provider_ids->>'vm_id' as vm, t.reserved_minor, t.settled_minor, t.verified, t.receipt - 'error' as receipt,
        (select kind from public.task_events where task_id=t.id order by id desc limit 1) as event
      from public.tasks t left join public.approvals a on a.task_id=t.id and a.status='pending' and a.kind='mandate'
      where t.conversation_id=${id} and t.target_kind='dev_fixture' and t.family='bill_pay'`;
    return { ...conversation, messages: [...messages], tasks: [...tasks], limits: await limits(tx, uid) };
  });
}
export type Thread = NonNullable<Awaited<ReturnType<typeof thread>>>;

export async function evidence(uid: string, id: string) {
  return asUser(uid, async tx => {
    const [task] = await tx<(Activity & {
      target_kind: string; vm: string | null; verified: boolean; receipt: ChatTask["receipt"];
      reserved_minor: string; settled_minor: string; inference_micros: string;
    })[]>`
      select id, title, status, target_kind, conversation_id, provider_ids->>'vm_id' as vm,
        verified, receipt - 'error' as receipt, reserved_minor, settled_minor, inference_micros
      from public.tasks where id = ${id}`;
    if (!task) return null;
    const events = await tx<{ id: string; kind: string; action: string | null; time: Date }[]>`
      select id, kind, coalesce(payload->'denied'->>'reason',payload->>'action',payload->>'proposer') as action,
        created_at as time from public.task_events where task_id=${id} order by id`;
    return { ...task, events: events.map(e => ({ ...e, time: e.time.toISOString() })) };
  });
}
export type Evidence = NonNullable<Awaited<ReturnType<typeof evidence>>>;

export const commandSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("send"), id: z.uuid(), fresh: z.boolean(), clientId: z.uuid(), text: z.string().trim().min(1).max(4000) }),
  z.object({ action: z.literal("decide"), id: z.uuid(), approval: z.uuid(), approve: z.boolean(), cap: z.int().min(0), limit: z.int().min(0) }),
  z.object({ action: z.literal("pause"), paused: z.boolean() }),
  z.object({ action: z.literal("rename"), id: z.uuid(), title: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal("archive"), id: z.uuid(), archived: z.boolean() }),
  z.object({ action: z.literal("delete"), id: z.uuid() }),
  z.object({ action: z.literal("call_me"), id: z.uuid(), fresh: z.boolean(), clientId: z.uuid() }),
]);
export type Command = z.infer<typeof commandSchema>;

const fixture = { seed: 900002, difficulty: "easy" } as const;

async function decide(uid: string, input: Extract<Command, { action: "decide" }>) {
  return asService(async tx => {
    const [task] = await tx<{ id: string; agent_id: string; paused: boolean; mandate: Mandate & { facts: { amount: string } } }[]>`
      select t.id, t.agent_id, t.mandate, g.preferences->'paused' = 'true'::jsonb as paused
      from public.approvals a join public.tasks t on a.task_id = t.id join public.agents g on g.id = t.agent_id
      where a.id = ${input.approval} and a.owner_id = ${uid} and a.status = 'pending' and a.kind = 'mandate'
        and t.conversation_id = ${input.id} and g.owner_id = ${uid} and t.owner_id = ${uid} and t.status = 'awaiting_approval'
        and t.target_kind = 'dev_fixture' and t.family = 'bill_pay' and a.channel = 'web' and a.params = t.mandate
      for update of a,t,g`;
    if (!task) throw new ChatError("This approval is no longer available. Refresh the conversation.");
    if (input.approve) {
      if (task.paused) throw new ChatError("Resume errands before approving.");
      await tx`select 1 from public.spending_limits where owner_id=${uid} for update`;
      const { cap, blocked } = paymentApproval(await limits(tx, uid), task.mandate);
      if (blocked) {
        throw new ChatError("Your spending limits block this payment. Review them in Settings.");
      }
      if (input.limit !== cap) throw new ChatError("Your spending limits changed. Review the new cap before approving.");
      if (input.cap > cap || input.cap < (amountMinor(task.mandate.facts.amount) ?? Number.POSITIVE_INFINITY)) {
        throw new ChatError("Choose a cap between the bill amount and your current limit.");
      }
      const approvedMandate = tx.json({ ...task.mandate, transactionCapMinor: input.cap });
      await tx`update public.tasks set mandate=${approvedMandate} where id=${task.id}`;
      await tx`update public.approvals set params=${approvedMandate} where id=${input.approval}`;
      await enqueue("task_run", { taskId: task.id }, { tx, ownerId: uid, pool: "live", idempotencyKey: `task_run:${task.id}`, maxAttempts: 1 });
    }
    await tx`update public.approvals set status=${input.approve ? "approved" : "rejected"}, decided_at=now() where id=${input.approval}`;
    await tx`update public.tasks set status=${input.approve ? "queued" : "canceled"} where id=${task.id}`;
    await tx`insert into public.task_events (task_id,owner_id,kind) values (${task.id},${uid},${input.approve ? "approved" : "canceled"})`;
  });
}

/** Runs place_call once. Never retried. Returns the result and the metadata to store with it. */
async function runCall(uid: string, args: unknown) {
  const result: PlaceCallResult = await withinRateLimit(`call:${uid}`, 3)
    ? await placeCall(args)
    : { status: "refused", reason: "Too many calls. Try again in a minute." };
  const call = result.status === "dispatched"
    ? { status: result.status, conversation_id: result.conversation_id, sip_call_id: result.sip_call_id, http_status: result.http_status, to_number: result.to_number }
    : result;
  return { result, metadata: { kind: "place_call", call } };
}

/**
 * A phone number belongs to one Ascendence account. Texting a number links it to this account so
 * replies come back to this agent; a number linked to another account is refused before sending.
 */
const textAndLink: Parameters<typeof sendText>[3]["sendToHandle"] = async (ownerId, handle, text, key, kind) => {
  const owner = await numberOwner(handle);
  if (owner && owner !== ownerId) {
    return { status: "blocked", reason: `${formatPhone(handle)} is already linked to another Ascendence account, so I can't text it from here.` };
  }
  const sent = await sendPhotonToHandle(ownerId, handle, text, key, kind);
  if (sent.status === "sent") {
    await linkNumber(ownerId, handle);
    await recordOutboundText(ownerId, text).catch(() => {});
  }
  return sent;
};

/** Runs send_text once, to the owner only. Never retried. */
async function runText(uid: string, args: unknown, key: string) {
  const result = await withinRateLimit(`text:${uid}`, 5)
    ? await sendText(uid, args, key, { sendToHandle: textAndLink })
    : { status: "refused" as const, reason: "Too many texts. Try again in a minute." };
  const text = result.status === "already_attempted" ? { status: result.status } : result;
  const to = (args as { to_number?: unknown } | null)?.to_number;
  return { line: describeText(result, typeof to === "string" ? to : undefined), metadata: { kind: "send_text", text } };
}

/**
 * One agent turn for a text conversation: reads the thread, asks the model, runs at most one
 * tool, stores the reply, and returns the text to send back. Uses the same compute cap and ledger
 * as web chat. Returns null when there is nothing to send.
 */
export async function replyToText(uid: string, conversationId: string, sourceMessageId: string): Promise<string | null> {
  if (!process.env.OPENAI_API_KEY) return null;
  const turn = await asService(async tx => {
    const [agent] = await tx<{ id: string; name: string; tone: string }[]>`select id,name,tone from public.agents where owner_id=${uid} for update`;
    if (!agent) return null;
    const history = await tx<{ role: "user" | "assistant"; content: string }[]>`
      select role,content from public.messages where conversation_id=${conversationId} and owner_id=${uid}
        and role in ('user','assistant') and status='complete' order by created_at desc limit 12`;
    const instructions = agentInstructions(agent, "text");
    const config = actorModelConfig("live");
    const messages = history.reverse();
    const maxInput = Buffer.byteLength(JSON.stringify(messages) + instructions + JSON.stringify([placeCallTool, sendTextTool])) + 1024;
    const reserved = costMicros(config.model, maxInput, 0, config.maxOutputTokens);
    const [budget] = await tx`select compute_cap_micros from public.spending_limits where owner_id=${uid} for update`;
    const [used] = await tx`select coalesce(sum(case when status='settled' then settled else reserved end),0) as total
      from public.usage_ledger where owner_id=${uid} and kind in ('inference','compute') and status <> 'released'
      and created_at > now() - interval '30 days'`;
    if (Number(used.total) + reserved > Number(budget.compute_cap_micros)) return { capped: true as const };
    const [entry] = await tx<{ id: string }[]>`
      insert into public.usage_ledger (owner_id,agent_id,kind,ref_type,ref_id,reserved)
      values (${uid},${agent.id},'inference','chat',${conversationId},${reserved}) returning id`;
    return { capped: false as const, messages, instructions, config, entryId: entry.id };
  });
  if (!turn) return null;
  if (turn.capped) return "I've hit my compute limit for now. You can raise it in Settings.";
  const { messages, instructions, config, entryId } = turn;
  let content = "";
  let cost: number | null = null;
  let metadata: Record<string, unknown> = { channel: "photon", in_reply_to: sourceMessageId };
  try {
    const client = new OpenAI({ timeout: config.timeoutMs, maxRetries: 0 });
    const reply = await client.responses.create({
      model: config.model, input: messages, instructions, store: false,
      max_output_tokens: config.maxOutputTokens, reasoning: { effort: config.effort as "medium" },
      tools: [placeCallTool, sendTextTool], parallel_tool_calls: false,
    });
    content = reply.output_text ?? "";
    const usage = reply.usage;
    if (usage) cost = costMicros(config.model, usage.input_tokens, usage.input_tokens_details.cached_tokens, usage.output_tokens);
    const call = reply.output.find(item => item.type === "function_call");
    if (call?.type === "function_call") {
      let args: unknown = null;
      try { args = JSON.parse(call.arguments); } catch {}
      if (call.name === "place_call") {
        const ran = await runCall(uid, args);
        metadata = { ...metadata, ...ran.metadata };
        content = content ? `${content}\n\n${describeCall(ran.result)}` : describeCall(ran.result);
      } else if (call.name === "send_text") {
        const ran = await runText(uid, args, `text-turn-${entryId}`);
        metadata = { ...metadata, ...ran.metadata };
        content = content ? `${content}\n\n${ran.line}` : ran.line;
      }
    }
  } catch (e) {
    console.error("[text] agent reply failed:", (e as Error).name);
    content = "";
  } finally {
    await asService(async tx => {
      await tx`update public.usage_ledger set status=${cost === null ? "uncertain" : "settled"}, settled=${cost ?? 0}, updated_at=now()
        where id=${entryId} and owner_id=${uid}`;
      if (content) {
        await tx`insert into public.messages (conversation_id,owner_id,role,content,status,metadata)
          select id,${uid},'assistant',${content.slice(0, 20000)},'complete',${tx.json(metadata as never)}
          from public.conversations where id=${conversationId} and owner_id=${uid}`;
      }
    });
  }
  return content || "Sorry, I couldn't come up with a reply just now. Try me again in a moment.";
}

/** "Call me" button: the same place_call tool, with the configured number. */
async function callMe(uid: string, input: Extract<Command, { action: "call_me" }>) {
  const to = process.env.ASCENDENCE_CALL_ME_NUMBER?.trim();
  if (!to) throw new ChatError("Call me isn't set up. Add ASCENDENCE_CALL_ME_NUMBER on the server.");
  const fresh = await asService(async tx => {
    const [agent] = await tx<{ id: string }[]>`select id from public.agents where owner_id=${uid} for update`;
    if (input.fresh) {
      await tx`insert into public.conversations (id, owner_id, agent_id, title)
        values (${input.id},${uid},${agent.id},'Call me') on conflict (id) do nothing`;
    }
    const [conversation] = await tx`update public.conversations set archived=false
      where id=${input.id} and owner_id=${uid} and agent_id=${agent.id} returning id`;
    if (!conversation) throw new ChatError("Conversation not found.");
    const [message] = await tx`insert into public.messages (conversation_id, owner_id, role, content, client_id)
      values (${input.id},${uid},'user','Call me',${input.clientId}) on conflict (conversation_id, client_id) do nothing returning id`;
    return Boolean(message);
  });
  if (!fresh) return;
  const { result, metadata } = await runCall(uid, { to_number: to, purpose: TEST_PURPOSE, first_message: TEST_FIRST_MESSAGE });
  await asService(tx => tx`insert into public.messages (conversation_id,owner_id,role,content,status,metadata,created_at)
    select id,${uid},'event',${describeCall(result)},'complete',${tx.json(metadata)},clock_timestamp()
    from public.conversations where id=${input.id} and owner_id=${uid}`);
}

export async function change(uid: string, input: Exclude<Command, { action: "send" }>) {
  if (input.action === "call_me") return callMe(uid, input);
  if (input.action === "decide") return decide(uid, input);
  if (input.action === "delete") {
    return asService(async tx => {
      const canceled = await tx<{ task_id: string }[]>`
        update public.approvals set status='rejected', decided_at=now()
        where owner_id=${uid} and status='pending' and channel='web' and task_id in (
          select id from public.tasks where owner_id=${uid} and conversation_id=${input.id} and status='awaiting_approval'
        )
        returning task_id`;
      if (canceled.length) {
        await tx`update public.tasks set status='canceled' where owner_id=${uid} and conversation_id=${input.id}
          and status='awaiting_approval' and id in ${tx(canceled.map(row => row.task_id))}`;
      }
      await tx`delete from public.conversations where id=${input.id} and owner_id=${uid}`;
    });
  }
  return asUser(uid, async tx => {
    switch (input.action) {
      case "pause":
        await tx`update public.agents set preferences = preferences || ${tx.json({ paused: input.paused })} where owner_id=${uid}`;
        break;
      case "rename":
        await tx`update public.conversations set title=${input.title} where id=${input.id}`;
        break;
      case "archive":
        await tx`update public.conversations set archived=${input.archived} where id=${input.id}`;
        break;
    }
  });
}

type Send = Extract<Command, { action: "send" }>;

async function prepare(uid: string, input: Send) {
  const { id, text, fresh, clientId } = input;
  return asService(async tx => {
    const [agent] = await tx<{ id: string; name: string; tone: string }[]>`
      select id,name,tone from public.agents where owner_id=${uid} for update`;
    if (fresh) {
      await tx`insert into public.conversations (id, owner_id, agent_id, title)
        values (${id},${uid},${agent.id},${Array.from(text).slice(0, 96).join("")}) on conflict (id) do nothing`;
    }
    const [conversation] = await tx`update public.conversations set archived=false
      where id=${id} and owner_id=${uid} and agent_id=${agent.id} returning id`;
    if (!conversation) throw new ChatError("Conversation not found.");
    const [message] = await tx`insert into public.messages (conversation_id, owner_id, role, content, client_id)
      values (${id},${uid},'user',${text},${clientId}) on conflict (conversation_id, client_id) do nothing returning id`;
    if (!message) return null;
    if (fixtureRequest.test(text)) {
      const { instruction, mandate, facts } = makeWorld({ family: "bill_pay", ...fixture }).objective;
      const params = tx.json({ ...mandate, facts, fixture });
      const [task] = await tx<{ id: string }[]>`
        insert into public.tasks (owner_id,agent_id,conversation_id,title,instruction,family,target_kind,mandate,idempotency_key)
        values (${uid},${agent.id},${id},'Pay Bayview Power bill (fixture)',${instruction},'bill_pay','dev_fixture',${params},${clientId})
        returning id`;
      await tx`insert into public.approvals (task_id,owner_id,params) values (${task.id},${uid},${params})`;
      await tx`insert into public.messages (conversation_id,owner_id,role,content,metadata,created_at)
        values (${id},${uid},'event','Review this payment before I start.',${tx.json({ kind: "fixture_approval", taskId: task.id })},clock_timestamp())`;
      return null;
    }
    if (!process.env.OPENAI_API_KEY) {
      await tx`insert into public.messages (conversation_id,owner_id,role,content,status,created_at)
        values (${id},${uid},'system','Model unconfigured. Chat needs an OpenAI API key. Fixture tasks are still available.','error',clock_timestamp())`;
      return null;
    }
    const history = await tx<{ role: "user" | "assistant"; content: string }[]>`
      select role,content from public.messages where conversation_id=${id} and owner_id=${uid}
        and role in ('user','assistant') and status='complete' order by created_at desc limit 12`;
    const instructions = agentInstructions(agent);
    const config = actorModelConfig("live");
    const messages = history.reverse();
    const maxInput = Buffer.byteLength(JSON.stringify(messages) + instructions + JSON.stringify([placeCallTool, sendTextTool])) + 1024;
    const reserved = costMicros(config.model, maxInput, 0, config.maxOutputTokens);
    const [budget] = await tx`select compute_cap_micros from public.spending_limits where owner_id=${uid} for update`;
    const [used] = await tx`select coalesce(sum(case when status='settled' then settled else reserved end),0) as total
      from public.usage_ledger where owner_id=${uid} and kind in ('inference','compute') and status <> 'released'
      and created_at > now() - interval '30 days'`;
    if (Number(used.total) + reserved > Number(budget.compute_cap_micros)) throw new ChatError("This reply would exceed your compute limit.");
    const [entry] = await tx<{ id: string }[]>`
      insert into public.usage_ledger (owner_id,agent_id,kind,ref_type,ref_id,reserved)
      values (${uid},${agent.id},'inference','chat',${message.id},${reserved}) returning id`;
    return { messages, instructions, config, entryId: entry.id };
  });
}

export async function send(uid: string, input: Send, signal: AbortSignal) {
  const turn = await prepare(uid, input);
  if (!turn) return new Response(null, { status: 204 });
  const { messages, instructions, config, entryId } = turn;
  const abort = new AbortController();
  const combined = AbortSignal.any([abort.signal, signal]);
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let content = "";
      let status = "error";
      let cost: number | null = null;
      let call: string | null = null;
      let textArgs: string | null = null;
      let metadata: Awaited<ReturnType<typeof runCall>>["metadata"] | Awaited<ReturnType<typeof runText>>["metadata"] | null = null;
      try {
        const client = new OpenAI({ timeout: config.timeoutMs, maxRetries: 0 });
        const reply = await client.responses.create({
          model: config.model, input: messages, instructions, stream: true, store: false,
          max_output_tokens: config.maxOutputTokens, reasoning: { effort: config.effort as "medium" },
          tools: [placeCallTool, sendTextTool], parallel_tool_calls: false,
        }, { signal: combined });
        for await (const event of reply) {
          if (event.type === "response.output_text.delta" || event.type === "response.refusal.delta") {
            content += event.delta;
            controller.enqueue(encoder.encode(event.delta));
          }
          if (event.type === "response.output_item.done" && event.item.type === "function_call" && event.item.name === "place_call") {
            call ??= event.item.arguments;
          }
          if (event.type === "response.output_item.done" && event.item.type === "function_call" && event.item.name === "send_text") {
            textArgs ??= event.item.arguments;
          }
          if (event.type === "response.completed" || event.type === "response.incomplete") {
            const usage = event.response.usage;
            if (usage) cost = costMicros(config.model, usage.input_tokens, usage.input_tokens_details.cached_tokens, usage.output_tokens);
            if (event.type === "response.completed" && content) status = "complete";
          }
        }
        if (call !== null && !combined.aborted) {
          let args: unknown = null;
          try { args = JSON.parse(call); } catch {}
          const ran = await runCall(uid, args);
          metadata = ran.metadata;
          const line = describeCall(ran.result);
          controller.enqueue(encoder.encode(`${content ? "\n\n" : ""}${line}`));
          content = content ? `${content}\n\n${line}` : line;
          status = "complete";
        } else if (textArgs !== null && !combined.aborted) {
          let args: unknown = null;
          try { args = JSON.parse(textArgs); } catch {}
          const ran = await runText(uid, args, `chat-text-${entryId}`);
          metadata = ran.metadata;
          controller.enqueue(encoder.encode(`${content ? "\n\n" : ""}${ran.line}`));
          content = content ? `${content}\n\n${ran.line}` : ran.line;
          status = "complete";
        }
      } catch {
        status = combined.aborted ? "stopped" : "error";
      } finally {
        if (combined.aborted) status = "stopped";
        await asService(async tx => {
          await tx`update public.usage_ledger set status=${cost === null ? "uncertain" : "settled"}, settled=${cost ?? 0}, updated_at=now()
            where id=${entryId} and owner_id=${uid}`;
          await tx`insert into public.messages (conversation_id,owner_id,role,content,status,metadata)
            select id,${uid},${content ? "assistant" : "system"},${content.slice(0, 20000) || (status === "stopped" ? "Reply stopped." : "The model couldn’t reply.")},${status},${tx.json(metadata ?? {})}
            from public.conversations where id=${input.id} and owner_id=${uid}`;
        });
        if (!combined.aborted) controller.close();
      }
    },
    cancel: () => abort.abort(),
  });
  return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });
}
