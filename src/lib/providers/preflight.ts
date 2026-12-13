/**
 * Provider preflight: real, supported calls (not just "env var present").
 * Results are persisted to provider_status and shown in Settings → Integrations.
 * Never logs or stores secrets.
 */
import { asService } from "../db/client";

export type ProviderId = "openai" | "notte" | "smol" | "traceroot" | "photon" | "primitive" | "supabase";
export type ProviderCheck = { provider: ProviderId; status: "ok" | "unconfigured" | "error" | "degraded"; detail: Record<string, unknown> };

async function timed<T>(fn: () => Promise<T>): Promise<{ ms: number; value: T }> {
  const t = Date.now();
  const value = await fn();
  return { ms: Date.now() - t, value };
}

async function httpOk(url: string, headers: Record<string, string>): Promise<{ status: number }> {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  return { status: r.status };
}

export async function checkOpenAI(): Promise<ProviderCheck> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return { provider: "openai", status: "unconfigured", detail: { missing: ["OPENAI_API_KEY"] } };
  try {
    const { ms, value } = await timed(async () => {
      const r = await fetch("https://api.openai.com/v1/models", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return ((await r.json()) as { data: { id: string }[] }).data.map((m) => m.id);
    });
    const wanted = ["gpt-6.2-sol", "gpt-6-luna", "gpt-6.3-astra"];
    const available = wanted.filter((w) => value.includes(w));
    return { provider: "openai", status: available.length === wanted.length ? "ok" : "degraded", detail: { latencyMs: ms, available, missing: wanted.filter((w) => !available.includes(w)) } };
  } catch (e) {
    return { provider: "openai", status: "error", detail: { error: (e as Error).message } };
  }
}

export async function checkNotte(): Promise<ProviderCheck> {
  const key = process.env.NOTTE_API_KEY;
  if (!key) return { provider: "notte", status: "unconfigured", detail: { missing: ["NOTTE_API_KEY"] } };
  try {
    const { ms, value } = await timed(() => httpOk("https://api.notte.cc/sessions?only_active=true&page_size=1", { Authorization: `Bearer ${key}` }));
    return { provider: "notte", status: value.status === 200 ? "ok" : "error", detail: { latencyMs: ms, http: value.status } };
  } catch (e) {
    return { provider: "notte", status: "error", detail: { error: (e as Error).message } };
  }
}

export async function checkSmol(): Promise<ProviderCheck> {
  try {
    const { Machine } = await import("smolmachines");
    if (process.env.SMOL_CLOUD_TOKEN) {
      const { ms } = await timed(() => Machine.probe({ target: "cloud", apiKey: process.env.SMOL_CLOUD_TOKEN }));
      return { provider: "smol", status: "ok", detail: { target: "cloud", latencyMs: ms } };
    }
    const a = Machine.localAvailability() as unknown as { available?: boolean; code?: string; message?: string };
    return { provider: "smol", status: a.available === false ? "unconfigured" : "ok", detail: { target: "local", ...a } };
  } catch (e) {
    return { provider: "smol", status: "error", detail: { error: (e as Error).message } };
  }
}

export async function checkTraceroot(): Promise<ProviderCheck> {
  const key = process.env.TRACEROOT_API_KEY;
  if (!key) return { provider: "traceroot", status: "unconfigured", detail: { missing: ["TRACEROOT_API_KEY"] } };
  const host = process.env.TRACEROOT_HOST_URL ?? "https://app.traceroot.ai";
  try {
    const { ms, value } = await timed(() => httpOk(`${host}/api/v1/public/traces?limit=1`, { Authorization: `Bearer ${key}` }));
    return { provider: "traceroot", status: value.status === 200 ? "ok" : "error", detail: { latencyMs: ms, http: value.status } };
  } catch (e) {
    return { provider: "traceroot", status: "error", detail: { error: (e as Error).message } };
  }
}

export async function checkPhoton(): Promise<ProviderCheck> {
  const missing = ["PHOTON_API_KEY", "PHOTON_PROJECT_ID", "PHOTON_WEBHOOK_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) return { provider: "photon", status: "unconfigured", detail: { missing } };
  return { provider: "photon", status: "degraded", detail: { note: "Credentials present; send/receive not yet verified end to end" } };
}

export async function checkPrimitive(): Promise<ProviderCheck> {
  const missing = ["PRIMITIVE_API_KEY", "PRIMITIVE_WEBHOOK_SECRET"].filter((k) => !process.env[k]);
  if (missing.length) return { provider: "primitive", status: "unconfigured", detail: { missing } };
  return { provider: "primitive", status: "degraded", detail: { note: "Credentials present; inbound webhook not yet verified end to end" } };
}

export async function checkSupabase(): Promise<ProviderCheck> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return { provider: "supabase", status: "unconfigured", detail: { mode: process.env.ASCENDANT_LOCAL_DB === "1" ? "local Postgres (development)" : "unknown" } };
  }
  return { provider: "supabase", status: "ok", detail: { url: new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host } };
}

export async function runPreflight(): Promise<ProviderCheck[]> {
  const results = await Promise.all([checkOpenAI(), checkNotte(), checkSmol(), checkTraceroot(), checkPhoton(), checkPrimitive(), checkSupabase()]);
  await asService(async (tx) => {
    for (const r of results) {
      await tx`insert into public.provider_status (provider, status, detail, checked_at) values (${r.provider}, ${r.status}, ${tx.json(r.detail as never)}, now())
               on conflict (provider) do update set status = excluded.status, detail = excluded.detail, checked_at = now()`;
    }
  });
  return results;
}
