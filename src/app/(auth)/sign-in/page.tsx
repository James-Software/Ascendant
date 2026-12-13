import { AuthForm } from "../auth-form";
import { configuredAuth } from "@/lib/server/chat";

export const dynamic = "force-dynamic";

export default function SignIn() {
  const mode = configuredAuth();
  if (!mode) return <main className="mx-auto max-w-md p-10">Authentication unconfigured. Set up Supabase or enable local dev auth.</main>;
  return <AuthForm signup={false} dev={mode === "dev"} />;
}
