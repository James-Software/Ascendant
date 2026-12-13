import { AuthForm } from "../auth-form";
import { configuredAuth } from "@/lib/server/chat";

export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  "verified-signin": "Your email is confirmed. Sign in to continue.",
  "link-invalid": "That verification link is invalid or has expired. Try signing in or creating your account again.",
};

export default async function SignIn({ searchParams }: { searchParams?: Promise<{ notice?: string }> }) {
  const mode = configuredAuth();
  if (!mode) return <main className="mx-auto max-w-md p-10">Authentication unconfigured. Set up Supabase or enable local dev auth.</main>;
  const params = searchParams ? await searchParams : undefined;
  const initialMessage = params?.notice ? (NOTICES[params.notice] ?? "") : "";
  return <AuthForm signup={false} dev={mode === "dev"} initialMessage={initialMessage} />;
}
