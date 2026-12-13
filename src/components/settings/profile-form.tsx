"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ConfirmAction } from "./confirm-action";
import { requestJson } from "./request-json";
import { control, primary, Section, secondary } from "./surface";

type Profile = {
  displayName: string;
  timezone: string;
  theme: "system" | "light" | "dark";
  agentName: string;
  tone: "warm" | "concise" | "playful" | "formal";
  instructions: string;
};

function applyTheme(theme: Profile["theme"]) {
  const resolved = theme === "system" ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : theme;
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = resolved;
  try {
    const oldValue = localStorage.getItem("theme");
    if (oldValue === theme) return;
    localStorage.setItem("theme", theme);
    window.dispatchEvent(new StorageEvent("storage", { key: "theme", oldValue, newValue: theme }));
  } catch { /* The account preference still persists when local storage is unavailable. */ }
}

export function ProfileForm({ initial, email }: { initial: Profile; email: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => applyTheme(initial.theme), [initial.theme]);

  return (
    <form onSubmit={async (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      const data = Object.fromEntries(fields) as Profile;
      setBusy(true);
      setNotice("");
      setError("");
      try {
        await requestJson("/api/settings", "PATCH", data);
        applyTheme(data.theme);
        setNotice("Settings saved.");
        router.refresh();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <Section title="Profile" description={email ?? "Manage how your account appears."}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 font-medium">Display name<input className={control} name="displayName" defaultValue={initial.displayName} maxLength={80} autoComplete="nickname" /></label>
          <label className="grid gap-1.5 font-medium">Time zone<input className={control} name="timezone" defaultValue={initial.timezone} maxLength={64} placeholder="America/Los_Angeles" required /></label>
          <label className="grid gap-1.5 font-medium">Theme<select className={control} name="theme" defaultValue={initial.theme}>
            <option value="system">Follow system</option><option value="light">Light</option><option value="dark">Dark</option>
          </select></label>
        </div>
      </Section>
      <Section title="Personal agent" description="Set your agent’s name, tone, and preferences. These do not change the safety rules.">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 font-medium">Agent name<input className={control} name="agentName" defaultValue={initial.agentName} maxLength={40} required /></label>
          <label className="grid gap-1.5 font-medium">Tone<select className={control} name="tone" defaultValue={initial.tone}>
            <option value="warm">Warm</option><option value="concise">Concise</option><option value="playful">Playful</option><option value="formal">Formal</option>
          </select></label>
          <label className="grid gap-1.5 font-medium sm:col-span-2">Preferences<textarea className={control} name="instructions" defaultValue={initial.instructions} rows={3} maxLength={4_000} placeholder="For example, put deadlines and next steps first." /></label>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button className={primary} disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
          {notice && <p role="status" className="text-success">{notice}</p>}
        </div>
        {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
      </Section>
    </form>
  );
}

export function AccountControls({ canDelete }: { canDelete: boolean }) {
  return <div className="flex flex-wrap items-center gap-3">
    <a href="/api/export" className={secondary} download>Download JSON export</a>
    <ConfirmAction label="Delete account" phrase="DELETE ACCOUNT" disabled={!canDelete}
      description="Permanently delete your account and the personal data stored with it. This does not reverse any actions taken on external sites. Download an export first if you want to keep a copy."
      action={async (confirmation) => {
        await requestJson("/api/account", "DELETE", { confirmation });
        window.location.assign("/");
      }} />
    {!canDelete && <p className="text-sm text-warning">Unconfigured/blocked: account deletion is unavailable in this deployment.</p>}
  </div>;
}
