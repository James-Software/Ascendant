import { type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { change, ChatError, commandSchema, configuredAuth, evidence, send, thread, withinRateLimit, workspace } from "@/lib/server/chat";

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function GET(request: NextRequest) {
  const user = configuredAuth() && await getSessionUser();
  if (!user) return failure("Please sign in again.", 401);
  const query = request.nextUrl.searchParams;
  const id = query.get("evidence") ?? query.get("thread");
  if (id !== null && !z.uuid().safeParse(id).success) return failure("Invalid ID.", 400);
  const data = id ? await (query.has("evidence") ? evidence(user.id, id) : thread(user.id, id)) : await workspace(user.id);
  if (!data) return failure("Not found.", 404);
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== request.headers.get("host") ||
      request.headers.get("sec-fetch-site") === "cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) {
    return failure("Invalid request origin.", 403);
  }
  if (Number(request.headers.get("content-length")) > 32000) return failure("Message too large.", 413);
  try {
    const user = configuredAuth() && await getSessionUser();
    if (!user) return failure("Please sign in again.", 401);
    if (!await withinRateLimit(`chat:${user.id}`, 40)) return failure("Too many requests. Try again in a minute.", 429);
    const input = commandSchema.safeParse(await request.json().catch(() => null));
    if (!input.success) return failure("Check your message and try again.", 400);
    if (input.data.action === "send") return await send(user.id, input.data, request.signal);
    await change(user.id, input.data);
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof ChatError) return failure(err.message, 409);
    return failure("Couldn’t confirm the change. Refresh to check the latest status.", 500);
  }
}
