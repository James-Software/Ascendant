import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { resolveAppOrigin, safeNextPath } from "@/lib/auth/origin";

const OTP_TYPES = new Set<EmailOtpType>(["signup", "invite", "magiclink", "recovery", "email_change", "email"]);

export async function GET(request: NextRequest) {
  const origin = resolveAppOrigin(request.headers);
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"), "/");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return NextResponse.redirect(`${origin}/sign-in`);
  }

  if (searchParams.get("error")) {
    return NextResponse.redirect(`${origin}/sign-in?notice=link-invalid`);
  }

  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");
  const type = rawType && OTP_TYPES.has(rawType as EmailOtpType) ? (rawType as EmailOtpType) : null;

  if (!code && !(tokenHash && type)) {
    return NextResponse.redirect(`${origin}/sign-in`);
  }

  const pendingCookies: { name: string; value: string; options: CookieOptions }[] = [];
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        pendingCookies.push(...toSet);
      },
    },
  });

  const redirectWithCookies = (target: string) => {
    const response = NextResponse.redirect(target);
    for (const { name, value, options } of pendingCookies) {
      response.cookies.set(name, value, options);
    }
    return response;
  };

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return redirectWithCookies(`${origin}${next}`);

    const msg = error.message?.toLowerCase() ?? "";
    const missingVerifier = msg.includes("code verifier") || msg.includes("pkce");
    console.error("[auth] callback exchange failed:", error.code ?? error.status ?? "unknown");
    return redirectWithCookies(`${origin}/sign-in?notice=${missingVerifier ? "verified-signin" : "link-invalid"}`);
  }

  const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash!, type: type! });
  if (!error) return redirectWithCookies(`${origin}${next}`);

  console.error("[auth] callback verifyOtp failed:", error.code ?? error.status ?? "unknown");
  return redirectWithCookies(`${origin}/sign-in?notice=link-invalid`);
}
