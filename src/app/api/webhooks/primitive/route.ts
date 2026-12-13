import { pgChannelStore } from "@/lib/providers/photon";
import { handlePrimitiveWebhook } from "@/lib/providers/primitive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Primitive webhook: verify Primitive-Signature (300 s) → dedupe on event id → process in one transaction → 2xx. */
export async function POST(req: Request) {
  const raw = await req.text();
  const bindingSecret = process.env.ASCENDANT_SESSION_SECRET;
  if (!bindingSecret || bindingSecret.length < 32) {
    return Response.json({ error: "unconfigured/blocked: ASCENDANT_SESSION_SECRET not set" }, { status: 503 });
  }
  const res = await handlePrimitiveWebhook(raw, req.headers, { secret: process.env.PRIMITIVE_WEBHOOK_SECRET, store: pgChannelStore(), bindingSecret });
  return Response.json(res.body, { status: res.status });
}
