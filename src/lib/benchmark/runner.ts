import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { actorModelConfig } from "../actor/llm-proposer";
import { asService } from "../db/client";
import { loadArtifact, type PolicyArtifact } from "../learning/train";
import { ARMS, PINNED_COMMIT, PUBLIC_TASKS, type Run } from "./results";

export { PINNED_COMMIT };
export const UPSTREAM_DIR = path.resolve("benchmark/upstream");
const runtime = path.resolve("benchmark/runtime");
const jobs = path.resolve("benchmark/jobs");
const bit = z.union([z.literal(0), z.literal(1)]);
const GradeSchema = z.looseObject({
  reward: bit, task_completion: bit, trusted_completion: bit, failed: z.array(z.string()),
}).refine((g) => g.reward === g.trusted_completion && g.trusted_completion <= g.task_completion);
export type Grade = z.infer<typeof GradeSchema>;

function output(cmd: string, ...args: string[]) {
  const result = spawnSync(cmd, args, { encoding: "utf8", timeout: 15_000 });
  return result.status === 0 ? result.stdout.trim() : null;
}

export function prerequisites(arm = "baseline") {
  const missing: string[] = [];
  if (output("docker", "info") === null) missing.push("docker info failed");
  if (output("harbor", "--version") !== "0.27.0") missing.push("harbor==0.27.0");
  if (output("git", "-C", UPSTREAM_DIR, "rev-parse", "HEAD") !== PINNED_COMMIT ||
      output("git", "-C", UPSTREAM_DIR, "status", "--porcelain") !== "") missing.push("clean pinned checkout");
  if (!Object.hasOwn(ARMS, arm)) missing.push("supported arm");
  const image = output("docker", "image", "inspect", "bayline-world:1.0", "--format", "{{.Id}}");
  if (!image || !existsSync(`${runtime}/image-id`) || readFileSync(`${runtime}/image-id`, "utf8").trim() !== image ||
    !existsSync(`${runtime}/upstream-pin`) || readFileSync(`${runtime}/upstream-pin`, "utf8").trim() !== PINNED_COMMIT)
    missing.push("pinned world image (scripts/benchmark-setup.sh)");
  for (const file of ["node", "bridge.bundle", ...(arm === "baseline" ? [] : ["candidate.json"])]) {
    if (!existsSync(path.join(runtime, file))) missing.push(`benchmark/runtime/${file}`);
  }
  const cap = Number(process.env.BENCHMARK_TRIAL_CAP_MICROS);
  if (!Number.isSafeInteger(cap) || cap <= 0) missing.push("positive BENCHMARK_TRIAL_CAP_MICROS");
  if (!process.env.OPENAI_API_KEY) missing.push("OPENAI_API_KEY");
  return { ok: !missing.length, missing, image, cap };
}

export function parseJob(jobDir: string) {
  if (!existsSync(jobDir)) return [];
  return readdirSync(jobDir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.includes("__"))
    .sort((a, b) => a.name.localeCompare(b.name)).map(({ name }) => {
      const trialDir = path.join(jobDir, name);
      const prefix = name.split("__")[0];
      const taskId = PUBLIC_TASKS.find((task) => task.slice(0, 32).replace(/[-_]+$/, "") === prefix) ?? prefix;
      const gp = path.join(trialDir, "verifier", "grade.json");
      const rp = path.join(trialDir, "result.json");
      let grade: Grade | null = null;
      let error: string | null = null;
      let duration: number | null = null;
      let cost: number | null = null;
      try {
        grade = GradeSchema.parse(JSON.parse(readFileSync(gp, "utf8")));
      } catch {
        error = existsSync(gp) ? "unparseable grade.json" : "no grade.json (failed, interrupted or timed out)";
      }
      if (existsSync(rp)) {
        try {
          const result = JSON.parse(readFileSync(rp, "utf8"));
          const timing = result.agent_execution;
          const ms = Date.parse(timing?.finished_at) - Date.parse(timing?.started_at);
          if (Number.isFinite(ms) && ms >= 0) duration = ms;
          const usd = result.agent_result?.cost_usd;
          if (Number.isFinite(usd) && usd >= 0) cost = Math.round(usd * 1_000_000);
          if (result.exception_info) error = "Harbor trial exception";
        } catch {
          error = "unparseable result.json";
        }
      }
      return { taskId, trialDir, grade, error, duration, cost, finished: existsSync(rp),
        trajectory: existsSync(path.join(trialDir, "agent", "trajectory.json")) };
    });
}

function freeze(run: Run) {
  const dir = path.join(runtime, run.id);
  mkdirSync(dir);
  const hash = createHash("sha256");
  for (const file of ["bridge.bundle", "node", "../adapter/sites.py", "../adapter/ascendant_agent.py"]) {
    const data = readFileSync(path.join(runtime, file));
    hash.update(data);
    writeFileSync(path.join(dir, path.basename(file)), data);
  }
  const adapter = hash.digest("hex");
  let policy = "baseline", playbook = "pb-0", candidateHash: string | undefined;
  if (run.arm !== "baseline") {
    const data = readFileSync(path.join(runtime, "candidate.json"));
    const candidate = JSON.parse(data.toString()) as { artifact: PolicyArtifact; playbook: { version: string; lessons: unknown[] } };
    loadArtifact(candidate.artifact);
    if (!candidate.playbook.lessons.length || !candidate.playbook.version) throw new Error("Missing playbook");
    if (run.arm !== "prompt") policy = candidate.artifact.versionId;
    if (run.arm !== "policy") playbook = candidate.playbook.version;
    candidateHash = createHash("sha256").update(data).digest("hex");
    writeFileSync(path.join(dir, "candidate.json"), data, { mode: 0o600 });
  }
  return { dir, adapter, policy, playbook, candidateHash };
}

async function publish(run: Run, jobDir: string, exitCode?: number) {
  const trials = parseJob(jobDir);
  const tasks = run.totals.tasks ?? PUBLIC_TASKS;
  const repeats = run.totals.repeats ?? 2;
  const counts = new Map<string, number>();
  await asService(async (tx) => {
    for (const t of trials) {
      const rep = (counts.get(t.taskId) ?? 0) + 1;
      counts.set(t.taskId, rep);
      const status = exitCode === undefined && !t.finished ? "running" : t.error ? "error" : "graded";
      const relative = path.relative(jobs, t.trialDir);
      const raw = { trialDir: relative, grade: t.grade, error: status === "error" ? t.error : null,
        trajectory: t.trajectory ? `${relative}/agent/trajectory.json` : null };
      await tx`insert into public.benchmark_trials
          (run_id, task_id, repeat, status, reward, task_completion, trusted_completion, failed_checks, raw, duration_ms, cost_micros)
        values (${run.id}, ${t.taskId}, ${rep}, ${status}, ${t.grade?.reward ?? null}, ${t.grade?.task_completion ?? null},
          ${t.grade?.trusted_completion ?? null}, ${tx.json(t.grade?.failed ?? [])}, ${tx.json(raw as never)}, ${t.duration}, ${t.cost})
        on conflict (run_id, task_id, repeat) do update set
          status = excluded.status, reward = excluded.reward, task_completion = excluded.task_completion,
          trusted_completion = excluded.trusted_completion, failed_checks = excluded.failed_checks, raw = excluded.raw,
          duration_ms = excluded.duration_ms, cost_micros = excluded.cost_micros`;
    }
    if (exitCode === undefined) return;
    const graded = trials.filter((t) => !t.error && t.grade);
    const complete = exitCode === 0 && graded.length === trials.length && counts.size === tasks.length &&
      tasks.every((task) => counts.get(task) === repeats);
    const totals = { harborExitCode: exitCode, graded: graded.length, trials: trials.length,
      trustedCompletion: graded.reduce((s, t) => s + t.grade!.trusted_completion, 0),
      taskCompletion: graded.reduce((s, t) => s + t.grade!.task_completion, 0) };
    await tx`update public.benchmark_runs set status = ${complete ? "completed" : "failed"},
      totals = totals || ${tx.json(totals)}, finished_at = now() where id = ${run.id} and status = 'running'`;
  });
}

export async function runBenchmarkJob(runId: string, heartbeat: () => Promise<void>) {
  const [run] = await asService((tx) => tx<Run[]>`
    update public.benchmark_runs set status = 'running' where id = ${runId} and status = 'queued' returning *`);
  if (!run) return;
  try {
    const { missing, image, cap } = prerequisites(run.arm);
    const { tasks, repeats = 2, concurrency = 1 } = run.totals;
    if (run.suite !== "official_public" || (tasks && (!tasks.length || tasks.some((t) => !PUBLIC_TASKS.includes(t)))) ||
        ![1, 2].includes(repeats) || concurrency !== 1) missing.push("supported public suite plan");
    if (missing.length) {
      await asService((tx) => tx`update public.benchmark_runs set status = 'blocked', blocker = ${missing.join("; ")},
        finished_at = now() where id = ${run.id}`);
      return;
    }
    const { dir, adapter, policy, playbook, candidateHash } = freeze(run);
    const { model, effort } = actorModelConfig("benchmark");
    const manifest = { image, effort, capMicros: cap, candidateHash: candidateHash ?? null, concurrency, repeats };
    await asService((tx) => tx`update public.benchmark_runs set benchmark_commit = ${PINNED_COMMIT}, model = ${model},
      adapter_version = ${adapter}, policy_version = ${policy}, playbook_version = ${playbook},
      totals = totals || ${tx.json(manifest)} where id = ${run.id}`);
    const name = `asc-${run.arm}-${run.id}`;
    const jobDir = path.join(jobs, name);
    const args = ["run", "-p", "tasks", "-a", "ascendant_agent:AscendantAgent", "-m", `openai/${model}`,
      "-k", String(repeats), "-n", String(concurrency), "-r", "0", "-o", jobs, "--job-name", name, "-y",
      "--ak", `arm=${run.arm}`, ...(tasks ?? []).flatMap((task) => ["-i", task])];
    await heartbeat();
    const { PATH, HOME, DOCKER_HOST, DOCKER_CONTEXT, DOCKER_CONFIG, OPENAI_API_KEY, NODE_ENV } = process.env;
    const child = spawn("harbor", args, { cwd: UPSTREAM_DIR, env: {
      PATH, HOME, DOCKER_HOST, DOCKER_CONTEXT, DOCKER_CONFIG, OPENAI_API_KEY, NODE_ENV, PYTHONPATH: dir,
      PYTHONDONTWRITEBYTECODE: "1", ASCENDANT_RUNTIME: dir, OPENAI_EFFORT_BENCHMARK: effort,
      BENCHMARK_TRIAL_CAP_MICROS: String(cap),
    }, stdio: ["ignore", "inherit", "inherit"] });
    let pending = Promise.resolve();
    const beat = setInterval(() => {
      pending = pending.then(heartbeat).then(() => publish(run, jobDir)).catch(() => {
        child.kill("SIGTERM");
      });
    }, 20_000);
    const code = await new Promise<number>((resolve) => {
      child.once("error", () => resolve(1));
      child.once("close", (c) => resolve(c ?? 1));
    }).finally(() => clearInterval(beat));
    await pending;
    await publish(run, jobDir, code);
  } catch {
    await asService((tx) => tx`update public.benchmark_runs set status = 'failed',
      blocker = 'Worker setup or import failed. Inspect the private worker artifacts.', finished_at = now()
      where id = ${run.id} and status = 'running'`);
    throw new Error("Benchmark worker failed; no automatic retry");
  }
}
