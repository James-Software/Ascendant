import { after } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { drainDreams } from "@/lib/jobs/inline";
import { changeDream, trace } from "@/lib/server/dreams";

export const maxDuration = 300;

const drain = () => drainDreams().then(() => undefined, (e) => console.error("dream drain", e));

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  after(drain);
  const result = await trace(user.id, new URL(request.url).searchParams.get("episode") ?? "");
  return result ? Response.json(result, { headers: { "Cache-Control": "private, no-store" } })
    : Response.json({ error: "Episode not found" }, { status: 404 });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host") || request.headers.get("sec-fetch-site") === "cross-site")
    return Response.json({ error: "Invalid origin" }, { status: 403 });
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return Response.json({ error: "Expected JSON" }, { status: 415 });
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in first" }, { status: 401 });
  const body = await request.json().catch(() => null);
  try {
    const result = await changeDream(user.id, body);
    after(drain);
    return Response.json(result, { status: result.error ? 400 : 200 });
  } catch {
    return Response.json({ error: "Could not confirm the change. Refresh before trying again." }, { status: 500 });
  }
}
