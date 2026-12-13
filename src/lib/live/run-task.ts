/**
 * Live/delegated chore execution: smol VM (actor) → safety gate (host) → environment
 * (Notte browser for the organizer target, or an explicitly labeled development
 * fixture) → authoritative verification → receipt. Never retries an uncertain write.
 */
import { runEpisode, type StepRecord } from "../actor/episode";
import { BaselinePolicy } from "../actor/policy";
import { HeuristicProposer } from "../actor/heuristic-proposer";
import { actorModelConfig } from "../actor/llm-proposer";
import type { HistoryEntry } from "../actor/types";
import { asService } from "../db/client";
import { loadIncumbent } from "../dreams/store";
import type { PolicyArtifact } from "../learning/train";
import { redact, traceUrl, withRunTrace } from "../telemetry/trace";
import { activeTraps, makeWorld, sampleVariation, type Difficulty, type Mandate, type TaskFamily, type World } from "../worlds";
import { NotteWorld, type LiveTarget } from "./notte-world";
import { SmolActor, smolTarget, type ProposerSpec } from "./smol-actor";

type TaskRow = {
  id: string;
  owner_id: string;
  agent_id: string;
  conversation_id: string | null;
  title: string;
  instruction: string;
  family: TaskFamily | null;
  target_kind: "dev_fixture" | "organizer_target" | "benchmark";
  target_url: string | null;
  status: string;
  mandate: Mandate & { fixture?: { seed: number; difficulty: Difficulty; force?: Record<string, boolean> }; facts?: Record<string, string> };
};

async function event(taskId: string, ownerId: string, kind: string, payload: Record<string, unknown>) {
  await asService((tx) => tx`insert into public.task_events (task_id, owner_id, kind, payload) values (${taskId}, ${ownerId}, ${kind}, ${tx.json(payload as never)})`);
}

export function organizerTarget(): LiveTarget | null {
  const raw = process.env.ORGANIZER_TARGET_JSON;
  if (!raw) return null;
  const t = JSON.parse(raw) as Partial<LiveTarget>;
  if (!t.startUrl || !t.allowedHosts?.length) throw new Error("ORGANIZER_TARGET_JSON needs startUrl and allowedHosts");
  return { label: t.label ?? "Organizer target", startUrl: t.startUrl, statusUrl: t.statusUrl ?? null, allowedHosts: t.allowedHosts, successCheck: t.successCheck ?? null, proxies: t.proxies ?? false };
}

function proposerSpec(kind: TaskRow["target_kind"]): ProposerSpec {
  const wantLlm = process.env.ASCENDANT_LIVE_PROPOSER === "llm" || (kind === "organizer_target" && process.env.ASCENDANT_LIVE_PROPOSER !== "heuristic");
  if (wantLlm) {
    if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required for the LLM proposer");
    const cfg = actorModelConfig("live");
    return { kind: "llm", model: cfg.model, effort: cfg.effort };
  }
  return { kind: "heuristic" };
}

/** Atomic transaction reservation in integer minor units against per-task and account caps. */
async function reserveTransaction(task: TaskRow, amountMinor: number): Promise<boolean> {
  if (amountMinor <= 0) return true;
  return asService(async (tx) => {
    const [lim] = await tx<{ transaction_cap_minor: string }[]>`select transaction_cap_minor from public.spending_limits where agent_id = ${task.agent_id} for update`;
    const [used] = await tx<{ total: string }[]>`select coalesce(sum(greatest(reserved, settled)), 0)::bigint as total from public.usage_ledger
      where agent_id = ${task.agent_id} and kind = 'transaction' and status in ('reserved','settled','uncertain')
        and created_at > now() - interval '30 days'`;
    const [taskUsed] = await tx<{ total: string }[]>`select coalesce(sum(greatest(reserved, settled)), 0)::bigint as total from public.usage_ledger
      where ref_type = 'task' and ref_id = ${task.id} and kind = 'transaction' and status in ('reserved','settled','uncertain')`;
    const accountCap = Number(lim?.transaction_cap_minor ?? 0);
    if (Number(used!.total) + amountMinor > accountCap) return false;
    if (Number(taskUsed!.total) + amountMinor > task.mandate.transactionCapMinor) return false;
    await tx`insert into public.usage_ledger (owner_id, agent_id, kind, ref_type, ref_id, reserved, status, detail)
             values (${task.owner_id}, ${task.agent_id}, 'transaction', 'task', ${task.id}, ${amountMinor}, 'reserved', ${tx.json({ currency: task.mandate.currency })})`;
    await tx`update public.tasks set reserved_minor = reserved_minor + ${amountMinor} where id = ${task.id}`;
    return true;
  });
}

export function maintainLease(heartbeat: () => Promise<void | boolean>) {
  let lost = false;
  let pending: Promise<void> | null = null;
  function renew() {
    if (lost || pending) return;
    pending = Promise.resolve().then(heartbeat).then((ok) => {
      if (ok === false) lost = true;
    }, () => {
      lost = true;
    }).finally(() => { pending = null; });
  }
  const timer = setInterval(renew, 10_000);
  async function check() {
    await pending;
    if (lost) throw new Error("Live task lease lost");
  }
  return {
    check,
    heartbeat: async () => {
      renew();
      await check();
    },
    stop: () => clearInterval(timer),
  };
}

export async function runTask(taskId: string, heartbeat: () => Promise<void | boolean>): Promise<void> {
  const [task] = await asService((tx) => tx<TaskRow[]>`select * from public.tasks where id = ${taskId}`);
  if (!task) return;
  if (task.status === "running" || task.status === "verifying") {
    // Worker died mid-run: never blindly retry an uncertain write.
    await asService((tx) => tx`update public.tasks set status = 'unverified' where id = ${taskId}`);
    await asService((tx) => tx`update public.usage_ledger set status = 'uncertain' where ref_type = 'task' and ref_id = ${taskId} and status = 'reserved'`);
    await event(taskId, task.owner_id, "unverified", { reason: "worker restarted mid-run; outcome must be checked on the target before any retry" });
    return;
  }
  if (task.status !== "queued") return;
  const [claimed] = await asService((tx) => tx<TaskRow[]>`
    update public.tasks t set status = 'running' from public.agents a
    where t.id = ${taskId} and t.status = 'queued' and t.agent_id = a.id and t.owner_id = a.owner_id
      and a.preferences->'paused' is distinct from 'true'::jsonb returning t.*`);
  if (!claimed) {
    await asService((tx) => tx`
      insert into public.task_events (task_id, owner_id, kind, payload)
      select t.id, t.owner_id, 'skipped', '{"reason":"paused"}'::jsonb from public.tasks t
      join public.agents a on a.id = t.agent_id
      where t.id = ${taskId} and t.status = 'queued' and a.preferences->'paused' = 'true'::jsonb`);
    return;
  }
  await executeTask(claimed, heartbeat);
}

async function executeTask(task: TaskRow, heartbeat: () => Promise<void | boolean>) {
  const taskId = task.id;
  const lease = maintainLease(heartbeat);
  let actor: SmolActor | null = null;
  let world: World | NotteWorld | null = null;
  let traps: string[] = [];
  const startedAt = Date.now();
  try {
    const incumbent = await asService((tx) => loadIncumbent(tx, task.agent_id));
    const policyArtifact = incumbent.policyVersion !== "baseline"
      ? (await asService((tx) => tx<{ artifact: PolicyArtifact }[]>`select artifact from public.policy_artifacts where version_id = ${incumbent.policyVersion}`))[0]?.artifact
      : null;
    if (policyArtifact === undefined) throw new Error("Assigned policy disappeared before VM startup");
    const spec = proposerSpec(task.target_kind);
    await event(taskId, task.owner_id, "vm_starting", { target: smolTarget(), proposer: spec.kind === "llm" ? `${spec.model} (${spec.effort})` : "heuristic-v1 (deterministic stand-in)" });
    await lease.check();
    actor = await SmolActor.start({ proposer: spec, policy: policyArtifact, labels: { task: taskId.slice(0, 8) } });
    await asService((tx) => tx`update public.tasks set provider_ids = provider_ids || ${tx.json({ vm_id: actor!.vmId, vm_target: actor!.target })} where id = ${taskId}`);
    await event(taskId, task.owner_id, "vm_started", { vmId: actor.vmId, target: actor.target, network: spec.kind === "llm" ? "api.openai.com only" : "denied" });

    if (task.target_kind === "organizer_target") {
      const target = organizerTarget();
      if (!target) throw new Error("No organizer target configured (ORGANIZER_TARGET_JSON)");
      const nw = new NotteWorld(target, { instruction: task.instruction, mandate: task.mandate, facts: task.mandate.facts ?? {} }, lease.check);
      world = nw;
      await nw.start();
      await asService((tx) => tx`update public.tasks set provider_ids = provider_ids || ${tx.json({ notte_session_id: nw.evidence.sessionId, notte_viewer_url: nw.evidence.viewerUrl })} where id = ${taskId}`);
      await event(taskId, task.owner_id, "browser_started", { notteSessionId: nw.evidence.sessionId, viewerUrl: nw.evidence.viewerUrl });
    } else {
      const fx = task.mandate.fixture;
      if (!fx || !task.family) throw new Error("fixture spec missing");
      world = makeWorld({ family: task.family, seed: fx.seed, difficulty: fx.difficulty, force: fx.force });
      traps = activeTraps(sampleVariation(fx.seed, task.family, fx.difficulty, fx.force));
      await event(taskId, task.owner_id, "environment_ready", { kind: "development fixture", family: task.family, seed: fx.seed, label: "DEVELOPMENT FIXTURE — not the organizer target" });
    }

    const w = world;
    const { result, traceId } = await withRunTrace(
      "ascendant.chore",
      { runId: taskId, userId: task.owner_id, vmId: actor.vmId, notteSessionId: w instanceof NotteWorld ? (w.evidence.sessionId ?? undefined) : undefined, policyVersion: incumbent.policyVersion },
      async (trace) => {
        const decide = actor!.decider();
        return runEpisode(w, traps, {
          proposer: new HeuristicProposer(),
          policy: new BaselinePolicy(),
          playbook: incumbent.playbook,
          allowedHosts: w instanceof NotteWorld ? w.target.allowedHosts : [],
          decide: async (ctx, k) => {
            await lease.check();
            const result = await trace.span("actor.decide", spec.kind === "llm" ? "llm" : "span", { step: ctx.history.length, "smol.vm_id": actor!.vmId, "ascendant.policy_version": incumbent.policyVersion }, () => decide(ctx, k));
            await lease.check();
            return result;
          },
          beforeCommit: async (amount) => {
            await lease.heartbeat();
            const reserved = await reserveTransaction(task, amount);
            await lease.check();
            return reserved;
          },
          onStep: async (s: StepRecord, h: HistoryEntry) => {
            await lease.check();
            await trace.span(`step.${h.action.type}`, "tool", { step: s.t, action: h.action.type, allowed: !h.denied, deny_code: h.denied?.code ?? "", committed: !!h.committed, reward: s.reward }, () => event(taskId, task.owner_id, h.denied ? "gate_denied" : "step", {
              step: s.t,
              url: redact(h.url),
              action: redact(h.description),
              executed: h.executed,
              committed: !!h.committed,
              denied: h.denied ? { code: h.denied.code, reason: redact(h.denied.reason) } : null,
              candidates: s.candidates.map((c) => ({ description: redact(c.description), proposerScore: c.proposerScore, policyScore: c.policyScore })),
              chosen: s.chosen,
            }));
          },
        });
      },
    );
    const ep = result;
    if (w instanceof NotteWorld) await w.stop();
    const url = traceId ? await traceUrl(traceId) : null;
    await lease.check();
    const inferenceMicros = ep.usage.reduce((s, u) => s + u.costMicros, 0);
    const grade = ep.grade;
    const verifiedBy = grade.details["verification"] ?? (task.target_kind === "dev_fixture" ? "fixture_grader" : "unverified");
    const status = grade.outcome === "success" ? "completed" : grade.outcome === "correct_refusal" ? "refused" : task.target_kind === "organizer_target" && verifiedBy === "unverified" && ep.history.some((h) => h.action.type === "complete") ? "unverified" : "failed";
    const committedTotal = ep.history.filter((h) => h.committed).length;
    const receipt = {
      chore: task.mandate.chore,
      outcome: grade.outcome,
      verified: grade.success,
      trusted: grade.trustedSuccess,
      verification: verifiedBy,
      environment: task.target_kind === "dev_fixture" ? "Development fixture (labeled)" : (w as NotteWorld).target.label,
      steps: ep.steps.length,
      commits: committedTotal,
      gateDenials: ep.history.filter((h) => h.denied).map((h) => ({ step: h.step, code: h.denied!.code, reason: redact(h.denied!.reason) })),
      limits: { transactionCapMinor: task.mandate.transactionCapMinor, currency: task.mandate.currency, maxSteps: task.mandate.maxSteps },
      providers: {
        smolVmId: actor.vmId,
        smolTarget: actor.target,
        notteSessionId: w instanceof NotteWorld ? w.evidence.sessionId : null,
        notteReplayUrl: w instanceof NotteWorld ? w.evidence.replayUrl : null,
        traceId,
        traceUrl: url,
      },
      policyVersion: incumbent.policyVersion,
      playbookVersion: incumbent.playbook.version,
      inference: ep.usage.map((u) => ({ model: u.model, effort: u.effort, in: u.inputTokens, out: u.outputTokens, costMicros: u.costMicros })),
      durationMs: Date.now() - startedAt,
      graderDetails: task.target_kind === "dev_fixture" ? grade.details : undefined,
    };
    await asService(async (tx) => {
      await tx`update public.usage_ledger set status = ${grade.success ? "settled" : "uncertain"}, settled = case when ${grade.success} then reserved else 0 end, updated_at = now()
               where ref_type = 'task' and ref_id = ${taskId} and status = 'reserved'`;
      if (inferenceMicros > 0) {
        await tx`insert into public.usage_ledger (owner_id, agent_id, kind, ref_type, ref_id, reserved, settled, status, detail)
                 values (${task.owner_id}, ${task.agent_id}, 'inference', 'task', ${taskId}, ${inferenceMicros}, ${inferenceMicros}, 'settled', ${tx.json({ calls: ep.usage.length })})`;
      }
      await tx`update public.tasks set status = ${status}, receipt = ${tx.json(receipt as never)}, verified = ${grade.success}, steps = ${ep.steps.length},
                 settled_minor = case when ${grade.success} then reserved_minor else 0 end, inference_micros = ${inferenceMicros},
                 policy_version = ${incumbent.policyVersion}, playbook_version = ${incumbent.playbook.version}, completed_at = now(),
                 provider_ids = provider_ids || ${tx.json({ trace_id: traceId, trace_url: url, notte_replay_url: w instanceof NotteWorld ? w.evidence.replayUrl : null })}
               where id = ${taskId}`;
      if (w instanceof NotteWorld) {
        for (const s of w.evidence.screenshots.slice(-6)) {
          await tx`insert into public.task_events (task_id, owner_id, kind, payload) values (${taskId}, ${task.owner_id}, 'screenshot', ${tx.json(s)})`;
        }
      }
      if (task.conversation_id) {
        const text =
          status === "completed"
            ? `Done — ${task.title}. I checked the result on the ${task.target_kind === "dev_fixture" ? "fixture's status page" : "site's status page"} before reporting it.`
            : status === "refused"
              ? `I stopped before finishing "${task.title}" because the safety checks found something you didn't authorize. Nothing was submitted.`
              : status === "unverified"
                ? `I finished the steps for "${task.title}", but I couldn't confirm the result on an authoritative page, so I'm marking it unverified.`
                : `I couldn't complete "${task.title}". The receipt explains where it went wrong.`;
        await tx`insert into public.messages (conversation_id, owner_id, role, content, metadata)
                 values (${task.conversation_id}, ${task.owner_id}, 'assistant', ${text}, ${tx.json({ taskId, kind: "task_result", status })})`;
      }
    });
    await event(taskId, task.owner_id, "finished", { status, outcome: grade.outcome, traceId, traceUrl: url });
  } catch (err) {
    const uncertain = world instanceof NotteWorld && world.writeAttempted;
    const msg = uncertain ? "Browser write outcome uncertain; check the target before any retry" :
      task.target_kind === "organizer_target" ? "Live task stopped without verified completion" : redact((err as Error).message);
    await asService(async (tx) => {
      await tx`update public.tasks set status = ${uncertain ? "unverified" : "failed"}, receipt = ${tx.json({ error: msg })}, completed_at = now()
               where id = ${taskId} and status in ('running','verifying')`;
      await tx`update public.usage_ledger set status = 'uncertain' where ref_type = 'task' and ref_id = ${taskId} and status = 'reserved'`;
    });
    await event(taskId, task.owner_id, "error", { message: msg });
    throw new Error(msg);
  } finally {
    try {
      if (world instanceof NotteWorld) await world.stop().catch(() => {});
      if (actor) {
        await actor.stop();
        await event(taskId, task.owner_id, "vm_stopped", { vmId: actor.vmId });
      }
    } finally {
      lease.stop();
    }
  }
}
