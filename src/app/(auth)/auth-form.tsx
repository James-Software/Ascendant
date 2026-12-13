"use client";

import { useActionState } from "react";
import Link from "next/link";
import { authenticate, enterAccessCode } from "./actions";
import { Brand } from "@/components/shell/brand";

export function AuthForm({ signup, dev, initialMessage = "" }: { signup: boolean; dev: boolean; initialMessage?: string }) {
  const [message, submit, pending] = useActionState(authenticate.bind(null, signup), initialMessage);
  const [codeMessage, submitCode, codePending] = useActionState(enterAccessCode, "");
  const title = signup ? "Create account" : "Sign in";
  return (
    <main className="grid min-h-dvh place-items-center px-6 py-10">
      <div className="w-full max-w-[356px]">
        <Brand />
        <h1 className="mt-10 mb-6 text-[24px] leading-8 font-semibold tracking-[-0.015em]">
          {signup ? "Create your account" : "Welcome back"}
        </h1>
        {!signup && <>
          <form action={submitCode} className="grid gap-3" aria-label="Access code">
            <label>Access code<input className="shell-input" name="code" autoComplete="off" autoCapitalize="none" autoCorrect="off"
              spellCheck={false} maxLength={64} required placeholder="Enter your code" /></label>
            <button disabled={codePending} className="shell-button primary">{codePending ? "Opening…" : "Continue with code"}</button>
            <p role="status" className="min-h-5 text-[13px] leading-5 text-fg-2">{codeMessage}</p>
          </form>
          <p className="mb-4 flex items-center gap-3 text-[13px] text-fg-3"><span className="h-px flex-1 bg-border" />or sign in with email<span className="h-px flex-1 bg-border" /></p>
        </>}
        <form action={submit} className="grid gap-4">
          {signup && <label>Name<input className="shell-input" name="name" autoComplete="name" maxLength={80} required /></label>}
          <label>Email<input className="shell-input" type="email" name="email" autoComplete="email" maxLength={254} required /></label>
          <label>Password<input className="shell-input" type="password" name="password" required
            autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 8 : 1} maxLength={256}
            placeholder={signup ? "At least 8 characters" : undefined} /></label>
          <button disabled={pending} className="shell-button primary mt-2">{pending ? "Please wait…" : title}</button>
          <p role="status" className="min-h-10 text-[13px] leading-5 text-fg-2">{message}</p>
        </form>
        <p>{signup ? "Already have an account?" : "New to Ascendence?"}{" "}
          <Link className="text-accent underline-offset-4 hover:underline" href={signup ? "/sign-in" : "/sign-up"}>
            {signup ? "Sign in" : "Create account"}
          </Link>
        </p>
        {dev && <p className="mt-4 text-[13px] text-fg-3">Dev mode · Local account only</p>}
      </div>
    </main>
  );
}
