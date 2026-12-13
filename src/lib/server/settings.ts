import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { actorModelConfig } from "@/lib/actor/llm-proposer";
import type { SessionUser } from "@/lib/auth/session";
import { asService, asUser } from "@/lib/db/client";
import { enqueue } from "@/lib/jobs/queue";

const timezone = z.string().trim().min(1).max(64).refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return !/^[+-]/.test(value);
  } catch {
    return false;
  }
}, "Enter an IANA time zone such as America/Los_Angeles.");

export const profileInput = z.strictObject({
  displayName: z.string().trim().max(80),
  timezone,
  theme: z.enum(["system", "light", "dark"]),
  agentName: z.string().trim().min(1).max(40),
  tone: z.enum(["warm", "concise", "playful", "formal"]),
  instructions: z.string().trim().max(4_000),
});

const amountPattern = /^(0|[1-9]\d{0,15})$/;
const amount = z.string().refine((value) => amountPattern.test(value) && BigInt(value) <= BigInt(Number.MAX_SAFE_INTEGER));
export const limitInput = z.strictObject({
  transactionCapMinor: amount,
  perTaskCapMinor: amount,
  computeCapMicros: amount,
}).refine((value) => !amountPattern.test(value.perTaskCapMinor) || !amountPattern.test(value.transactionCapMinor)
  || BigInt(value.perTaskCapMinor) <= BigInt(value.transactionCapMinor), {
  message: "The per-task cap cannot exceed the 30-day transaction cap.",
});

export async function getSettings(ownerId: string) {
  return asUser(ownerId, async (tx) => {
    const [profile] = await tx<{ display_name: string; timezone: string; theme: "system" | "light" | "dark"; is_synthetic: boolean }[]>`
      select display_name, timezone, theme, is_synthetic from public.profiles where id = ${ownerId}`;
    const [agent] = await tx<{ name: string; tone: "warm" | "concise" | "playful" | "formal"; preferences: Record<string, unknown> }[]>`
      select name, tone, preferences from public.agents where owner_id = ${ownerId}`;
    const [policy] = await tx<{ policy_version: string; playbook_version: string; revision: number }[]>`
      select policy_version, playbook_version, revision from public.policy_assignments where owner_id = ${ownerId}`;
    const consents = await tx<{ kind: string; granted: boolean }[]>`select kind, granted from public.consents where owner_id = ${ownerId}`;
    const models = (["live", "rollout", "benchmark", "research"] as const).map((role) => {
      const { model, effort } = actorModelConfig(role);
      return { role, model, effort };
    });
    return { profile, agent, policy, consents, models };
  });
}

export async function saveProfile(ownerId: string, input: z.infer<typeof profileInput>) {
  return asUser(ownerId, async (tx) => {
    const [profile] = await tx<{ id: string }[]>`
      update public.profiles
      set display_name = ${input.displayName}, timezone = ${input.timezone}, theme = ${input.theme}
      where id = ${ownerId} returning id`;
    const [agent] = await tx<{ id: string }[]>`
      update public.agents set name = ${input.agentName}, tone = ${input.tone},
        preferences = preferences || ${tx.json({ instructions: input.instructions })}
      where owner_id = ${ownerId} returning id`;
    if (!profile || !agent) throw new Error("Account setup incomplete");
  });
}

export async function getLimits(ownerId: string) {
  return asUser(ownerId, async (tx) => {
    const [limits] = await tx<{
      agent_id: string; transaction_cap_minor: string; per_task_cap_minor: string; compute_cap_micros: string; currency: string;
    }[]>`
      select agent_id, transaction_cap_minor::text, per_task_cap_minor::text, compute_cap_micros::text, currency
      from public.spending_limits where owner_id = ${ownerId}`;
    const ledger = await tx<{
      id: string; kind: "transaction" | "inference" | "compute"; ref_type: string; ref_id: string;
      reserved: string; settled: string; status: "reserved" | "settled" | "released" | "uncertain";
      detail: { currency: string | null }; created_at: Date; agent_id: string | null;
    }[]>`
      select id, kind, ref_type, ref_id, reserved::text, settled::text, status, agent_id,
        jsonb_build_object('currency', detail->>'currency') as detail, created_at
      from public.usage_ledger
      where owner_id = ${ownerId} and created_at > now() - interval '30 days'
      order by created_at desc, id desc`;
    return { limits, ledger };
  });
}

export async function saveLimits(ownerId: string, input: z.infer<typeof limitInput>) {
  const rows = await asService((tx) => tx`
    update public.spending_limits
    set transaction_cap_minor = ${input.transactionCapMinor}, per_task_cap_minor = ${input.perTaskCapMinor},
      compute_cap_micros = ${input.computeCapMicros}, updated_at = now()
    where owner_id = ${ownerId} returning agent_id`);
  return rows.length > 0;
}

const providers = {
  openai: "OpenAI",
  notte: "Notte",
  smol: "Smol Machines",
  traceroot: "Traceroot",
  photon: "Photon",
  primitive: "Primitive",
  supabase: "Supabase",
} as const;

function providerDetail(provider: string, status: string, detail: Record<string, unknown>) {
  if (status === "unconfigured") {
    const missing = Array.isArray(detail.missing) ? detail.missing.filter((key): key is string => typeof key === "string" && /^[A-Z][A-Z_0-9]+$/.test(key)) : [];
    if (missing.length) return `Missing ${missing.join(", ")}.`;
    if (provider === "supabase" && detail.mode === "local Postgres (development)") return "Using local Postgres (development only).";
    if (provider === "smol" && detail.target === "local") return "The local runtime was unavailable during preflight.";
    return "The worker has not configured this integration.";
  }
  if (status === "error") {
    if (typeof detail.http === "number") return `Preflight returned HTTP ${detail.http}.`;
    return "The provider check failed. Check worker configuration and rerun preflight.";
  }
  if (provider === "openai") {
    const available = Array.isArray(detail.available) ? detail.available.filter((model): model is string => typeof model === "string" && /^[\w.-]{1,80}$/.test(model)) : [];
    return available.length ? `Models reported available: ${available.join(", ")}.` : "No requested models were reported available.";
  }
  if (provider === "photon" || provider === "primitive") return "Credentials detected; end-to-end delivery has not been verified by preflight.";
  if (provider === "supabase") return "Cloud configuration detected; preflight did not test connectivity.";
  if (provider === "smol" && detail.target === "local") return "Local runtime availability only; no cloud VM verified.";
  return status === "ok" ? "Provider preflight passed." : "The provider is only partially verified.";
}

export async function getIntegrations(ownerId: string) {
  const [job] = await asService((tx) => tx<{ status: string; created_at: Date }[]>`
    select status, created_at from public.jobs where kind = 'provider_preflight' order by created_at desc limit 1`);
  const checks = await asUser(ownerId, (tx) => tx<{
    provider: string; status: "ok" | "unconfigured" | "error" | "degraded"; detail: Record<string, unknown>; checked_at: Date;
  }[]>`select provider, status, detail, checked_at from public.provider_status`);
  return {
    job: job ?? null,
    providers: Object.entries(providers).map(([provider, name]) => {
      const row = checks.find((check) => check.provider === provider);
      return {
        provider, name, checkedAt: row?.checked_at ?? null,
        status: row?.status ?? "unconfigured",
        reason: row ? providerDetail(provider, row.status, row.detail) : "No worker preflight result has been recorded.",
      };
    }),
  };
}

export async function queuePreflight(ownerId: string) {
  return asService(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('ascendant.provider_preflight'))`;
    const [recent] = await tx<{ id: string }[]>`
      select id from public.jobs where kind = 'provider_preflight'
        and (status in ('queued','running') or created_at > now() - interval '1 minute')
      limit 1`;
    if (recent) return false;
    return !!await enqueue("provider_preflight", {}, { ownerId, pool: "research", maxAttempts: 2, tx });
  });
}

const exportTables = [
  "agents", "spending_limits", "conversations", "messages", "tasks", "task_events", "approvals", "memories",
  "dream_templates", "dream_schedules", "dream_sessions", "dream_occurrences", "dream_episodes", "dream_events",
  "policy_versions", "policy_assignments", "policy_assignment_log", "usage_ledger", "consents", "consent_log",
  "contributions", "contribution_receipts", "benchmark_runs",
] as const;

export async function exportAccount(user: SessionUser) {
  return asUser(user.id, async (tx) => {
    const [profile] = await tx<{ data: string | null }[]>`select row_to_json(p)::text as data from public.profiles p where id = ${user.id}`;
    const fields = [
      `"version":1`, `"exportedAt":${JSON.stringify(new Date().toISOString())}`,
      `"account":${JSON.stringify({ id: user.id, email: user.email })}`, `"profile":${profile?.data ?? "null"}`,
    ];
    for (const table of exportTables) {
      const [items] = await tx<{ data: string }[]>`
        select coalesce(json_agg(t), '[]'::json)::text as data from public.${tx(table)} t where owner_id = ${user.id}`;
      fields.push(`${JSON.stringify(table)}:${items!.data}`);
    }
    const [bindings] = await tx<{ data: string }[]>`
      select coalesce(json_agg(b), '[]'::json)::text as data
      from (select id, channel, handle, verified, created_at from public.channel_bindings where owner_id = ${user.id}) b`;
    fields.push(`"channel_bindings":${bindings!.data}`);
    return `{${fields.join(",\n")}}\n`;
  });
}

export function accountDeletionAvailable(user: SessionUser) {
  return user.mode === "dev" ? process.env.ASCENDANT_LOCAL_DB === "1"
    : !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

export async function deleteAccount(user: SessionUser) {
  if (!accountDeletionAvailable(user)) return "unconfigured";
  const check = await asService(async (tx) => {
    const [row] = await tx<{ active: boolean }[]>`select
      exists (select 1 from public.tasks where owner_id = ${user.id} and status in ('queued','running','verifying'))
      or exists (select 1 from public.dream_sessions where owner_id = ${user.id} and status in ('queued','running'))
      or exists (select 1 from public.jobs where owner_id = ${user.id} and kind <> 'provider_preflight' and status in ('queued','running'))
      as active`;
    if (row?.active) return "active";
    if (user.mode === "dev") await tx`delete from auth.users where id = ${user.id}`;
    return "ready";
  });
  if (check !== "ready") return check;
  if (user.mode === "supabase") {
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { error } = await admin.auth.admin.deleteUser(user.id);
    if (error) throw new Error("Supabase could not delete the account");
  }
  return "deleted";
}
