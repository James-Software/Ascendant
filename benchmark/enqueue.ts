import { loadEnv } from "../scripts/load-env";
import { asService, sql } from "../src/lib/db/client";
import { enqueue } from "../src/lib/jobs/queue";
import { ARMS } from "../src/lib/benchmark/results";
import { prerequisites } from "../src/lib/benchmark/runner";

loadEnv();
const mode = process.argv[2];
const smoke = mode === "smoke";
if (!smoke && !Object.hasOwn(ARMS, mode)) throw new Error("Choose smoke, baseline, policy, prompt or combined");
const arm = smoke ? "baseline" : mode;
const pre = prerequisites(arm);
if (!pre.ok) throw new Error(`Benchmark blocked: ${pre.missing.join("; ")}`);
const totals = smoke ? { tasks: ["cancel-dog-food-subscription"], repeats: 1, concurrency: 1 } : { repeats: 2, concurrency: 1 };
try {
  const runId = await asService(async (tx) => {
    const [run] = await tx<{ id: string }[]>`
      insert into public.benchmark_runs (label, arm, suite, totals, development_informed)
      values (${mode}, ${arm}, 'official_public', ${tx.json(totals)}, ${process.argv.includes("--development-informed")})
      returning id`;
    await enqueue("benchmark_run", { runId: run.id }, { pool: "benchmark", maxAttempts: 1, tx });
    return run.id;
  });
  console.log("Queued benchmark", runId);
} finally {
  await sql().end();
}
