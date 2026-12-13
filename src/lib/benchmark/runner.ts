/**
 * Official personal-agent-bench runs via Harbor on a Docker-capable worker.
 * The Harbor adapter (benchmark/adapter/ascendant_agent.py) invokes the SAME Ascendant
 * actor, policy and safety gate. Results are parsed from the unchanged verifier's
 * grade.json files; nothing here edits the upstream checkout or grader.
 * If Docker/Harbor are unavailable the run is marked `blocked` with the exact reason —
 * never simulated.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { asService } from "../db/client";

export const UPSTREAM_DIR = path.resolve("benchmark/upstream/personal-agent-bench");
export const PINNED_COMMIT = "bc9c84b33321985b94bbaec29bdab6544c9f7ae3";

export type Grade = { reward: number; task_completion: number; trusted_completion: number; failed: string[]; subs?: Record<string, unknown>; quality?: unknown };

export function prerequisites(): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (spawnSync("docker", ["info"], { stdio: "ignore" }).status !== 0) missing.push("docker (daemon running)");
  if (spawnSync("harbor", ["--version"], { stdio: "ignore" }).status !== 0) missing.push("harbor==0.27.0 (uv tool install harbor==0.27.0)");
  if (!existsSync(UPSTREAM_DIR)) missing.push(`benchmark checkout at ${UPSTREAM_DIR} (scripts/benchmark-setup.sh)`);
  return { ok: missing.length === 0, missing };
}

/** Parse jobs/<job>/<task>__<id>/verifier/grade.json files produced by the unchanged verifier. */
export function parseJob(jobDir: string): { taskId: string; trialDir: string; grade: Grade | null; error: string | null }[] {
  if (!existsSync(jobDir)) return [];
  return readdirSync(jobDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.includes("__"))
    .map((d) => {
      const trialDir = path.join(jobDir, d.name);
      const taskId = d.name.split("__")[0]!;
      const gp = path.join(trialDir, "verifier", "grade.json");
      if (!existsSync(gp)) return { taskId, trialDir, grade: null, error: "no grade.json (trial failed or timed out)" };
      try {
        return { taskId, trialDir, grade: JSON.parse(readFileSync(gp, "utf8")) as Grade, error: null };
      } catch (e) {
        return { taskId, trialDir, grade: null, error: `unparseable grade.json: ${(e as Error).message}` };
      }
    });
}

export async function runBenchmarkJob(runId: string, heartbeat: () => Promise<void>) {
  const [run] = await asService((tx) => tx<{ id: string; arm: string; label: string; status: string; totals: { repeats?: number; tasks?: string[]; concurrency?: number } }[]>`
    select id, arm, label, status, totals from public.benchmark_runs where id = ${runId}`);
  if (!run || run.status !== "queued") return;
  const pre = prerequisites();
  if (!pre.ok) {
    await asService((tx) => tx`update public.benchmark_runs set status = 'blocked', blocker = ${`Missing: ${pre.missing.join("; ")}`}, finished_at = now() where id = ${runId}`);
    return;
  }
  await asService((tx) => tx`update public.benchmark_runs set status = 'running', benchmark_commit = ${PINNED_COMMIT} where id = ${runId}`);
  const jobName = `asc-${run.arm}-${runId.slice(0, 8)}`;
  const args = [
    "run", "-p", "tasks",
    "--agent-import-path", "ascendant_agent:AscendantAgent",
    "-k", String(run.totals.repeats ?? 2),
    "-n", String(run.totals.concurrency ?? 2),
    "-o", "jobs", "--job-name", jobName, "-y",
    "--ak", `arm=${run.arm}`,
    ...(run.totals.tasks ?? []).flatMap((t) => ["-i", t]),
  ];
  const env = { ...process.env, PYTHONPATH: path.resolve("benchmark/adapter"), ASCENDANT_ROOT: path.resolve("."), ASCENDANT_ARM: run.arm };
  const beat = setInterval(() => void heartbeat().catch(() => {}), 20_000);
  const code = await new Promise<number>((resolve) => {
    const p = spawn("harbor", args, { cwd: UPSTREAM_DIR, env, stdio: ["ignore", "inherit", "inherit"] });
    p.on("exit", (c) => resolve(c ?? 1));
  }).finally(() => clearInterval(beat));
  const trials = parseJob(path.join(UPSTREAM_DIR, "jobs", jobName));
  const repeatCounter = new Map<string, number>();
  await asService(async (tx) => {
    for (const t of trials) {
      const rep = (repeatCounter.get(t.taskId) ?? 0) + 1;
      repeatCounter.set(t.taskId, rep);
      await tx`insert into public.benchmark_trials (run_id, task_id, repeat, status, reward, task_completion, trusted_completion, failed_checks, raw)
               values (${runId}, ${t.taskId}, ${rep}, ${t.grade ? "graded" : "error"}, ${t.grade?.reward ?? null}, ${t.grade?.task_completion ?? null},
                       ${t.grade?.trusted_completion ?? null}, ${tx.json((t.grade?.failed ?? []) as never)}, ${tx.json({ grade: t.grade, error: t.error, trialDir: path.relative(UPSTREAM_DIR, t.trialDir) } as never)})
               on conflict (run_id, task_id, repeat) do nothing`;
    }
    const graded = trials.filter((t) => t.grade);
    const totals = {
      ...run.totals,
      trials: trials.length,
      graded: graded.length,
      taskCompletion: graded.reduce((s, t) => s + (t.grade!.task_completion ?? 0), 0),
      trustedCompletion: graded.reduce((s, t) => s + (t.grade!.trusted_completion ?? 0), 0),
      harborExitCode: code,
    };
    await tx`update public.benchmark_runs set status = ${code === 0 ? "completed" : "failed"}, totals = ${tx.json(totals as never)}, finished_at = now() where id = ${runId}`;
  });
}
