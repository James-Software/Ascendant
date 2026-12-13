"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { requestJson } from "./request-json";
import { primary } from "./surface";

export function PreflightButton({ active }: { active: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  return <div>
    <button type="button" className={primary} disabled={busy || active} onClick={async () => {
      setBusy(true);
      setError("");
      setNotice("");
      try {
        const data = await requestJson<{ queued: boolean }>("/api/settings/integrations", "POST");
        setNotice(data.queued ? "Preflight queued." : "A preflight is already queued, running, or ran recently.");
        router.refresh();
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>{busy ? "Queueing…" : active ? "Preflight pending" : "Run preflight"}</button>
    {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    {notice && <p role="status" className="mt-2 text-fg-2">{notice}</p>}
  </div>;
}
