/**
 * Durable Postgres job queue with leases: atomic claims (FOR UPDATE SKIP LOCKED),
 * heartbeats, bounded retries with exponential backoff, dead-lettering and
 * idempotency keys. Only trusted server/worker code can reach the jobs table.
 */
import { asService, type Tx } from "../db/client";

export type JobPool = "live" | "dream" | "eval" | "benchmark" | "research" | "default";

export type JobKind =
  | "dream_session"
  | "task_run"
  | "scheduler_tick"
  | "collective_cycle"
  | "benchmark_run"
  | "provider_preflight"
  | "notify";

export type Job = {
  id: string;
  kind: JobKind;
  owner_id: string | null;
  payload: Record<string, unknown>;
  status: string;
  pool: JobPool;
  attempts: number;
  max_attempts: number;
  locked_by: string | null;
  idempotency_key: string | null;
};

export async function enqueue(
  kind: JobKind,
  payload: Record<string, unknown>,
  opts: { pool?: JobPool; ownerId?: string | null; idempotencyKey?: string; runAt?: Date; priority?: number; maxAttempts?: number; tx?: Tx } = {},
): Promise<string | null> {
  const run = async (tx: Tx) => {
    const rows = await tx<{ id: string }[]>`
      insert into public.jobs (kind, payload, pool, owner_id, idempotency_key, run_at, priority, max_attempts)
      values (${kind}, ${tx.json(payload as never)}, ${opts.pool ?? "default"}, ${opts.ownerId ?? null},
              ${opts.idempotencyKey ?? null}, ${opts.runAt ?? new Date()}, ${opts.priority ?? 100}, ${opts.maxAttempts ?? 3})
      on conflict (idempotency_key) do nothing
      returning id`;
    return rows[0]?.id ?? null;
  };
  return opts.tx ? run(opts.tx) : asService(run);
}

export async function claim(pool: JobPool, workerId: string, leaseSeconds = 60): Promise<Job | null> {
  const rows = await asService((tx) => tx<Job[]>`select * from public.claim_job(${pool}, ${workerId}, ${leaseSeconds})`);
  return rows[0] ?? null;
}

export async function heartbeat(jobId: string, workerId: string, leaseSeconds = 60): Promise<boolean> {
  const rows = await asService(
    (tx) => tx`update public.jobs set heartbeat_at = now(), locked_until = now() + make_interval(secs => ${leaseSeconds})
               where id = ${jobId} and locked_by = ${workerId} and status = 'running' returning id`,
  );
  return rows.length > 0;
}

export async function complete(jobId: string, workerId: string) {
  await asService((tx) => tx`update public.jobs set status = 'succeeded', finished_at = now(), locked_by = null where id = ${jobId} and locked_by = ${workerId}`);
}

export async function fail(job: Job, workerId: string, err: unknown, opts: { retryable: boolean }) {
  const message = (err instanceof Error ? err.message : String(err)).slice(0, 2000);
  const dead = !opts.retryable || job.attempts >= job.max_attempts;
  const backoffSeconds = Math.min(600, 5 * 2 ** job.attempts);
  await asService(
    (tx) => tx`update public.jobs
               set status = ${dead ? "dead" : "queued"}, last_error = ${message}, locked_by = null, locked_until = null,
                   run_at = now() + make_interval(secs => ${backoffSeconds}), finished_at = ${dead ? new Date() : null}
               where id = ${job.id} and locked_by = ${workerId}`,
  );
}

export async function workerSeen(workerId: string, pools: JobPool[], version: string, host: string) {
  await asService(
    (tx) => tx`insert into public.worker_heartbeats (worker_id, pools, host, version)
               values (${workerId}, ${pools}, ${host}, ${version})
               on conflict (worker_id) do update set seen_at = now(), pools = excluded.pools, version = excluded.version`,
  );
}
