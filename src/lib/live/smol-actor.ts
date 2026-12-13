/**
 * Host-side handle for the actor running inside a real smol microVM.
 * - Local target (Apple Silicon / Linux KVM worker) or smol cloud (SMOL_CLOUD_TOKEN).
 * - Network is denied unless the proposer needs the model API (allowHosts only).
 * - The VM receives only the observation/history and, for LLM proposers, a scoped
 *   model key in the exec environment. It never receives target credentials.
 */
import { build } from "esbuild";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { Machine } from "smolmachines";
import type { Decider } from "../actor/episode";
import type { ActorContext, Candidate, ModelUsage } from "../actor/types";
import type { PolicyArtifact } from "../learning/train";

const BUNDLE = path.resolve(".data/bundle/vm-step.mjs");
const ENTRY = path.resolve("src/runner/vm-step.ts");

export async function ensureBundle(): Promise<string> {
  const fresh = existsSync(BUNDLE) && statSync(BUNDLE).mtimeMs > statSync(ENTRY).mtimeMs;
  if (!fresh) {
    mkdirSync(path.dirname(BUNDLE), { recursive: true });
    await build({
      entryPoints: [ENTRY],
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      outfile: BUNDLE,
      banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
      logLevel: "silent",
    });
  }
  return BUNDLE;
}

export type SmolTarget = "local" | "cloud";

export function smolTarget(): SmolTarget {
  return process.env.SMOL_TARGET === "cloud" || (process.env.SMOL_CLOUD_TOKEN && process.env.SMOL_TARGET !== "local") ? "cloud" : "local";
}

export type ProposerSpec = { kind: "heuristic" } | { kind: "llm"; model: string; effort: string };

export class SmolActor {
  private constructor(
    readonly machine: Machine,
    readonly target: SmolTarget,
    private proposer: ProposerSpec,
  ) {}

  get vmId(): string {
    return this.machine.id;
  }

  static async start(opts: { proposer: ProposerSpec; policy?: PolicyArtifact | null; labels?: Record<string, string>; ttlSeconds?: number }): Promise<SmolActor> {
    const target = smolTarget();
    const bundle = await ensureBundle();
    const allowHosts = opts.proposer.kind === "llm" ? ["api.openai.com"] : [];
    const machine = await Machine.create(
      {
        image: "node:24-alpine",
        resources: { cpus: 1, memoryMb: 768, network: allowHosts.length > 0, ...(allowHosts.length ? { allowHosts } : {}) },
        labels: { app: "ascendant", ...(opts.labels ?? {}) },
        ...(target === "cloud" ? { ttlSeconds: opts.ttlSeconds ?? 1800, autoStopSeconds: 300 } : {}),
      },
      { target, ...(target === "cloud" ? { apiKey: process.env.SMOL_CLOUD_TOKEN } : {}), handleSignals: false },
    );
    try {
      await machine.exec(["mkdir", "-p", "/work"], { timeout: 20 });
      await machine.writeFile("/work/vm-step.mjs", readFileSync(bundle));
      if (opts.policy) await machine.writeFile("/work/policy.json", JSON.stringify(opts.policy));
    } catch (e) {
      await machine.delete().catch(() => {});
      throw e;
    }
    return new SmolActor(machine, target, opts.proposer);
  }

  decider(): Decider {
    return async (ctx: ActorContext, k: number) => {
      const env: Record<string, string> = {};
      if (this.proposer.kind === "llm") env.OPENAI_API_KEY = process.env.OPENAI_API_KEY ?? "";
      const res = await this.machine.exec(["node", "/work/vm-step.mjs"], {
        timeout: this.proposer.kind === "llm" ? 120 : 30,
        stdin: JSON.stringify({ ctx, k, proposer: this.proposer }),
        env,
      });
      if (res.exitCode !== 0) throw new Error(`actor in VM failed (exit ${res.exitCode}): ${String(res.stderr).slice(0, 400)}`);
      const out = JSON.parse(String(res.stdout)) as { candidates: Candidate[]; index: number; scores: number[]; features: number[]; usage: ModelUsage | null };
      if (!Number.isInteger(out.index) || out.index < 0 || out.index >= out.candidates.length) throw new Error("actor returned an invalid selection");
      return out;
    };
  }

  async stop() {
    await this.machine.delete().catch(() => {});
  }
}
