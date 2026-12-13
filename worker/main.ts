/**
 * Ascendant worker. Separate bounded pools so research/benchmark work can never starve
 * or destabilize the live actor:
 *   live (1)  → task_run
 *   dream (N) → dream_session
 *   research  → collective_cycle, scheduler_tick, provider_preflight
 *   benchmark → benchmark_run
 * Run: `npm run worker` (env: DATABASE_URL, optional provider keys). Safe to run many
 * instances: claims are atomic with leases and heartbeats.
 */
import os from "node:os";
import { loadEnv } from "../scripts/load-env";
loadEnv();

import type { Job, JobPool } from "../src/lib/jobs/queue";
const { claim, complete, enqueue, fail, heartbeat, workerSeen } = await import("../src/lib/jobs/queue");
const { executeDreamSession } = await import("../src/lib/dreams/store");
const { runTask } = await import("../src/lib/live/run-task");
const { schedulerTick } = await import("../src/lib/schedule/tick");
const { collectiveCycle } = await import("../src/lib/collective/pipeline");
const { HeuristicProposer } = await import("../src/lib/actor/heuristic-proposer");
const { OpenAIProposer, actorModelConfig } = await import("../src/lib/actor/llm-proposer");
const { runPreflight } = await import("../src/lib/providers/preflight");
const { runBenchmarkJob } = await import("../src/lib/benchmark/runner");

const WORKER_ID = `${os.hostname()}:${process.pid}`;
const VERSION = process.env.ASCENDANT_VERSION ?? "dev";
const POOLS: { pool: JobPool; concurrency: number; lease: number }[] = [
  { pool: "live", concurrency: 1, lease: 120 },
  { pool: "dream", concurrency: Number(process.env.WORKER_DREAM_CONCURRENCY ?? 2), lease: 90 },
  { pool: "research", concurrency: 1, lease: 300 },
  { pool: "benchmark", concurrency: Number(process.env.WORKER_BENCHMARK_CONCURRENCY ?? 1), lease: 600 },
];
const enabledPools = new Set((process.env.WORKER_POOLS ?? "live,dream,research,benchmark").split(","));
let stopping = false;

function log(...a: unknown[]) {
  console.log(new Date().toISOString(), `[worker ${WORKER_ID}]`, ...a);
}

function rolloutProposer() {
  if (process.env.ASCENDANT_DREAM_PROPOSER === "llm" && process.env.OPENAI_API_KEY) {
    const p = new OpenAIProposer(actorModelConfig("rollout"));
    return { proposer: p, worstCase: p.worstCaseMicros() * 16 };
  }
  return { proposer: new HeuristicProposer(), worstCase: 0 };
}

async function handle(job: Job, pool: { lease: number }, workerId: string) {
  const beat = async () => {
    if (!(await heartbeat(job.id, workerId, pool.lease))) {
      throw new Error("Worker no longer owns the job lease");
    }
  };
  switch (job.kind) {
    case "dream_session": {
      const { proposer, worstCase } = rolloutProposer();
      await executeDreamSession(String(job.payload.sessionId), { proposer, worstCaseEpisodeMicros: worstCase, heartbeat: beat });
      return;
    }
    case "task_run":
      await runTask(String(job.payload.taskId), beat);
      return;
    case "scheduler_tick": {
      const r = await schedulerTick();
      if (r.launched || r.skipped || r.expired) log("scheduler tick", r);
      return;
    }
    case "collective_cycle": {
      const r = await collectiveCycle({ seed: Number(job.payload.seed ?? Date.now() % 1000) });
      log("collective cycle", r.status);
      return;
    }
    case "provider_preflight":
      await runPreflight();
      return;
    case "benchmark_run":
      await runBenchmarkJob(String(job.payload.runId), beat);
      return;
    default:
      throw new Error(`unknown job kind ${job.kind}`);
  }
}

async function loop(p: (typeof POOLS)[number], slot: number) {
  while (!stopping) {
    let job: Job | null = null;
    const wid = `${WORKER_ID}#${p.pool}${slot}`;
    try {
      job = await claim(p.pool, wid, p.lease);
    } catch (e) {
      log("claim error", (e as Error).message);
      await sleep(5000);
      continue;
    }
    if (!job) {
      await sleep(1000 + Math.random() * 500);
      continue;
    }
    log(`claimed ${job.kind} ${job.id} (attempt ${job.attempts})`);
    try {
      await handle(job, p, wid);
      await complete(job.id, wid);
      log(`done ${job.kind} ${job.id}`);
    } catch (e) {
      log(`failed ${job.kind} ${job.id}:`, (e as Error).message);
      // Live chores and dreams are never retried automatically (uncertain writes / double spend).
      await fail(job, wid, e, { retryable: job.kind === "scheduler_tick" || job.kind === "provider_preflight" || job.kind === "collective_cycle" });
    }
  }
}

/** Local-only tick source. On Supabase, pg_cron enqueues scheduler ticks (see migrations). */
async function localTicker() {
  if (process.env.ASCENDANT_LOCAL_TICK !== "1") return;
  while (!stopping) {
    const minute = new Date().toISOString().slice(0, 16);
    await enqueue("scheduler_tick", {}, { pool: "research", idempotencyKey: `tick:${minute}`, maxAttempts: 2 }).catch(() => {});
    await sleep(15_000);
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

log(`starting; pools=${[...enabledPools].join(",")}`);
await workerSeen(WORKER_ID, POOLS.filter((p) => enabledPools.has(p.pool)).map((p) => p.pool), VERSION, os.hostname());
setInterval(() => void workerSeen(WORKER_ID, POOLS.filter((p) => enabledPools.has(p.pool)).map((p) => p.pool), VERSION, os.hostname()).catch(() => {}), 15_000).unref();
await Promise.all([
  localTicker(),
  ...POOLS.filter((p) => enabledPools.has(p.pool)).flatMap((p) => Array.from({ length: p.concurrency }, (_, i) => loop(p, i))),
]);
log("stopped");
process.exit(0);
