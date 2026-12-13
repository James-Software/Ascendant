import { getSessionUser } from "@/lib/auth/session";
import { asUser } from "@/lib/db/client";
import type { Run, Trial } from "@/lib/benchmark/results";
import { Benchmark } from "./view";

export const dynamic = "force-dynamic";

async function ledger() {
  const user = await getSessionUser();
  if (!user) return null;
  return asUser(user.id, async (tx) => {
    const runs = await tx<Run[]>`
      select id, label, status, arm, suite, blocker, benchmark_commit, adapter_version, model,
             playbook_version, policy_version, development_informed, totals, created_at
      from public.benchmark_runs where suite = 'official_public' order by created_at desc`;
    const trials = await tx<Trial[]>`
      select t.id, run_id, task_id, repeat, t.status, trusted_completion, task_completion, duration_ms,
             cost_micros, failed_checks, raw from public.benchmark_trials t
      join public.benchmark_runs r on r.id = t.run_id where r.suite = 'official_public' order by task_id, repeat`;
    return { runs, trials };
  });
}

export default async function BenchmarkPage() {
  const data = await ledger().catch(() => null);
  return <Benchmark runs={data?.runs ?? []} trials={data?.trials ?? []} unavailable={!data} />;
}
