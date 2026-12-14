"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";

/** One-time iMessage opt-in prompt; the home page hides it once a number is linked. */
export function TextSetup({ line, pretty }: { line: string; pretty: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };
  return (
    <div style={{ margin: "12px auto 0", maxWidth: 640, width: "calc(100% - 32px)", display: "flex", alignItems: "center", gap: 12, padding: "10px 14px", border: "1px solid var(--border, #ddd)", borderRadius: 12, fontSize: 14 }}>
      <span style={{ flex: 1, minWidth: 0 }}>To text your agent, first send “hi” to <strong>{pretty}</strong>, then ask here: “Text me at …”.</span>
      <a href={`sms:${line}&body=hi`} style={{ whiteSpace: "nowrap", textDecoration: "underline" }}>Open Messages</a>
      <button type="button" onClick={copy} aria-label="Copy number" style={{ display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" }}>
        {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}{copied ? "Copied" : "Copy number"}
      </button>
    </div>
  );
}
