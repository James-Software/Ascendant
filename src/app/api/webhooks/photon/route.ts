import { after } from "next/server";
import { handlePhotonWebhook, pgChannelStore, sendPhotonText } from "@/lib/providers/photon";
import { replyToText } from "@/lib/server/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Photon webhook: verify (Standard Webhooks, 5 min) → dedupe on webhook-id → process in one transaction → 2xx. */
export async function POST(req: Request) {
  const raw = await req.text();
  const bindingSecret = process.env.ASCENDANT_SESSION_SECRET;
  if (!bindingSecret || bindingSecret.length < 32) {
    return Response.json({ error: "unconfigured/blocked: ASCENDANT_SESSION_SECRET not set" }, { status: 503 });
  }
  const res = await handlePhotonWebhook(raw, req.headers, { secret: process.env.PHOTON_WEBHOOK_SECRET, store: pgChannelStore(), bindingSecret });
  if (res.reply) {
    const sent = await sendPhotonText(res.reply.ownerId, res.reply.route, res.reply.text, res.reply.idempotencyKey, "webhook_reply");
    res.body.reply = sent.status;
  }
  if (res.agentTurn) {
    const t = res.agentTurn;
    // Acknowledge Photon right away; the agent thinks and texts back after the response.
    after(async () => {
      try {
        const text = await replyToText(t.ownerId, t.conversationId, t.route.parentMessageId);
        if (text) await sendPhotonText(t.ownerId, t.route, text, t.idempotencyKey, "agent_reply");
      } catch (e) {
        console.error("[photon] agent reply failed:", (e as Error).name);
      }
    });
  }
  return Response.json(res.body, { status: res.status });
}
