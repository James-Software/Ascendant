import { getSessionUser, type SessionUser } from "@/lib/auth/session";

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const privateHeaders = { "Cache-Control": "private, no-store" };

export function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: privateHeaders });
}

export async function body(request: Request): Promise<unknown> {
  if (request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw new RequestError("Send an application/json body.", 415);
  }
  try {
    return await request.json();
  } catch {
    throw new RequestError("The request body is not valid JSON.");
  }
}

export async function withUser(request: Request, handle: (user: SessionUser) => Promise<Response>) {
  try {
    if (request.method !== "GET" && request.method !== "HEAD") {
      const site = request.headers.get("sec-fetch-site");
      const origin = request.headers.get("origin");
      if ((site && site !== "same-origin" && site !== "none") || (origin && origin !== new URL(request.url).origin)) {
        throw new RequestError("Use this action from Ascendant.", 403);
      }
    }
    const user = await getSessionUser();
    if (!user) throw new RequestError("Sign in first.", 401);
    return await handle(user);
  } catch (error) {
    if (error instanceof RequestError) return json({ error: error.message }, error.status);
    return json({ error: "Ascendant couldn't complete this request." }, 500);
  }
}
