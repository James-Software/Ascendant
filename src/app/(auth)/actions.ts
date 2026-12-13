"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { resolveAppOrigin } from "@/lib/auth/origin";
import { accessCodeMatches, authMode, devSignIn, devSignUp, guestSignIn, signOut, supabaseServer } from "@/lib/auth/session";
import { withinRateLimit } from "@/lib/server/chat";
import { createHash } from "node:crypto";

export async function authenticate(signup: boolean, _previous: string, data: FormData) {
  const input = z.object({
    name: z.string().trim().min(signup ? 1 : 0).max(80).default(""),
    email: z.email().max(254),
    password: z.string().min(signup ? 8 : 1).max(256),
  }).safeParse(Object.fromEntries(data));
  if (!input.success) return "Check your email, name and password.";
  const { email, name, password } = input.data;
  const failure = signup ? "Couldn’t create the account. Try signing in instead." : "Couldn’t sign in. Check your email and password.";
  try {
    const key = createHash("sha256").update(email.toLowerCase()).digest("hex");
    if (!await withinRateLimit(`auth:${key}`, 8)) return "Too many attempts. Try again in a minute.";
    if (authMode() === "dev") {
      if (signup) await devSignUp(email, password, name);
      else if (!await devSignIn(email, password)) return failure;
    } else {
      const { auth } = await supabaseServer();
      const emailRedirectTo = signup ? `${resolveAppOrigin(await headers())}/auth/callback` : undefined;
      const result = signup
        ? await auth.signUp({ email, password, options: { data: { display_name: name }, emailRedirectTo } })
        : await auth.signInWithPassword({ email, password });
      if (result.error) {
        console.error("[auth] supabase auth rejected:", result.error.code ?? result.error.status ?? "unknown");
        return failure;
      }
      if (!result.data.session) return "Check your email to confirm your account, then sign in.";
    }
  } catch (error) {
    console.error("[auth] authenticate failed:", describeError(error));
    return "Couldn’t access your account. Check the service connection or try signing in.";
  }
  redirect("/");
}

/** Access code: opens a fresh guest account with the normal defaults. */
export async function enterAccessCode(_previous: string, data: FormData) {
  const code = String(data.get("code") ?? "").slice(0, 64);
  try {
    const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const key = createHash("sha256").update(ip).digest("hex");
    if (!await withinRateLimit(`access:${key}`, 10)) return "Too many attempts. Try again in a minute.";
    if (!accessCodeMatches(code)) return "That code didn’t work.";
    await guestSignIn();
  } catch (error) {
    console.error("[auth] access code sign-in failed:", describeError(error));
    return "Couldn’t open a guest account. Try again.";
  }
  redirect("/");
}

export async function logout() {
  await signOut();
  redirect("/sign-in");
}

function describeError(error: unknown): string {
  const e = error as { name?: string; code?: string; message?: string };
  const message = String(e?.message ?? error).replace(/\/\/[^@\s]*@/g, "//***@");
  return [e?.name, e?.code, message].filter(Boolean).join(" | ");
}
