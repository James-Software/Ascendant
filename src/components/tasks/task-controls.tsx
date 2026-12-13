"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { requestJson } from "@/components/settings/request-json";
import { primary } from "@/components/settings/surface";

export function TaskRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 4_000);
    return () => clearInterval(timer);
  }, [active, router]);
  return null;
}

export function BlockedDemo() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [navigating, startTransition] = useTransition();
  const [error, setError] = useState("");
  return (
    <div>
      <button type="button" className={primary} disabled={busy || navigating} onClick={async () => {
        setBusy(true);
        setError("");
        try {
          const { id } = await requestJson<{ id: string }>("/api/tasks/blocked-demo", "POST");
          startTransition(() => router.push(`/tasks/${id}`));
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}>{busy || navigating ? "Running fixture…" : "Run blocked unsafe action demo"}</button>
      {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    </div>
  );
}
