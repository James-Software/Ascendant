/**
 * Server-side identity. Two explicit modes:
 *  - "supabase": Supabase Auth via @supabase/ssr (verified claims) — production.
 *  - "dev": LOCAL DEVELOPMENT ONLY email/password against the local auth shim, with an
 *    HMAC-signed httpOnly cookie. Refused when NODE_ENV=production unless explicitly enabled.
 * Authorization never uses editable user metadata; the user id comes from verified claims.
 */
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { asService } from "../db/client";

export type SessionUser = { id: string; email: string | null; mode: AuthMode };
export type AuthMode = "supabase" | "dev";

const COOKIE = "asc_session";

export function authMode(): AuthMode {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) return "supabase";
  if (process.env.ASCENDANT_DEV_AUTH === "1") return "dev";
  throw new Error("No auth configured: set Supabase env vars, or ASCENDANT_DEV_AUTH=1 for local development");
}

export async function supabaseServer() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (toSet) => {
        try {
          toSet.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Called from a Server Component: proxy refreshes the session instead.
        }
      },
    },
  });
}

function secret(): string {
  const s = process.env.ASCENDANT_SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("ASCENDANT_SESSION_SECRET must be at least 32 characters");
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

export function encodeDevSession(userId: string, ttlSeconds = 60 * 60 * 24 * 7): string {
  const payload = Buffer.from(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + ttlSeconds })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeDevSession(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  try {
    const { sub, exp } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { sub: string; exp: number };
    if (typeof sub !== "string" || exp < Date.now() / 1000) return null;
    return sub;
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const mode = authMode();
  if (mode === "supabase") {
    const sb = await supabaseServer();
    const { data } = await sb.auth.getClaims();
    const sub = data?.claims?.sub;
    if (!sub) return null;
    return { id: sub, email: (data.claims.email as string | undefined) ?? null, mode };
  }
  const store = await cookies();
  const id = decodeDevSession(store.get(COOKIE)?.value);
  if (!id) return null;
  const rows = await asService((tx) => tx<{ email: string }[]>`select email from auth.users where id = ${id}`);
  if (!rows.length) return null;
  return { id, email: rows[0]!.email, mode };
}

export async function requireUser(): Promise<SessionUser> {
  const u = await getSessionUser();
  if (!u) throw new UnauthorizedError();
  return u;
}

export class UnauthorizedError extends Error {
  constructor() {
    super("unauthorized");
  }
}

/* ---------------- dev auth (local development only) ---------------- */

export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 32);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored?.startsWith("scrypt$")) return false;
  const [, s, h] = stored.split("$");
  const expected = Buffer.from(h!, "base64url");
  const got = scryptSync(pw, Buffer.from(s!, "base64url"), expected.length);
  return timingSafeEqual(expected, got);
}

function assertDevAllowed() {
  if (authMode() !== "dev") throw new Error("dev auth disabled");
  if (process.env.NODE_ENV === "production" && process.env.ASCENDANT_ALLOW_DEV_AUTH_IN_PRODUCTION !== "1") {
    throw new Error("dev auth is not allowed in production");
  }
}

export async function devSignIn(email: string, password: string): Promise<string | null> {
  assertDevAllowed();
  const rows = await asService((tx) => tx<{ id: string; encrypted_password: string | null }[]>`select id, encrypted_password from auth.users where email = ${email.toLowerCase()}`);
  const row = rows[0];
  if (!row || !verifyPassword(password, row.encrypted_password)) return null;
  await setDevCookie(row.id);
  return row.id;
}

export async function devSignUp(email: string, password: string, displayName: string): Promise<string> {
  assertDevAllowed();
  const id = crypto.randomUUID();
  await asService(
    (tx) => tx`insert into auth.users (id, email, encrypted_password, raw_user_meta_data)
               values (${id}, ${email.toLowerCase()}, ${hashPassword(password)}, ${tx.json({ display_name: displayName })})`,
  );
  await setDevCookie(id);
  return id;
}

async function setDevCookie(userId: string) {
  const store = await cookies();
  store.set(COOKIE, encodeDevSession(userId), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
}

export async function signOut() {
  if (authMode() === "supabase") {
    const sb = await supabaseServer();
    await sb.auth.signOut();
    return;
  }
  (await cookies()).delete(COOKIE);
}
