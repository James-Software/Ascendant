/**
 * Durable Dream sessions: creation (validated server-side), worker execution with
 * persisted phases/episodes/events, atomic spend reservations, cancellation, and
 * compare-and-swap promotion with rollback history.
 */
import type { EpisodeResult } from "../actor/episode";
import type { CandidateProposer, Playbook } from "../actor/types";
import { asService, asUser, type Tx } from "../db/client";
import { enqueue } from "../jobs/queue";
import { loadArtifact, type PolicyArtifact } from "../learning/train";
import type { Mlp } from "../learning/mlp";
import { createRng } from "../util/rng";
import type { TaskFamily } from "../worlds/types";
import { runDreamSession, type DreamEvent, type DreamSpec } from "./engine";
import { DreamSpecInput, familiesFor } from "./spec";

export type SessionOrigin = { templateId?: string | null; scheduleId?: string | null; occurrenceId?: string | null; deadlineAt?: Date | null };

export async function agentFor(userId: string): Promise<{ id: string; name: string }> {
  const rows = await asUser(userId, (tx) => tx<{ id: string; name: string }[]>`select id, name from public.agents where owner_id = ${userId}`);
  if (!rows[0]) throw new Error("agent not provisioned");
  return rows[0];
}

/** Creates a queued session and enqueues its job. Throws on validation or an active-session conflict. */
export async function createDreamSession(userId: string, raw: unknown, origin: SessionOrigin = {}): Promise<{ id: string } | { error: string }> {
  const parsed = DreamSpecInput.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues.map((i) => i.message).join("; ") };
  const spec = parsed.data;
  const agent = await agentFor(userId);
  const seed = createRng(`${userId}:${Date.now()}:${Math.random()}`).int(1, 1_000_000);
  const durationMs = spec.durationMinutes * 60_000;
  try {
    return await asService(async (tx) => {
      const [current] = await tx`select preferences->'paused' as paused from public.agents
        where id = ${agent.id} and owner_id = ${userId} for share`;
      if (current?.paused === true) return { error: "paused" };
      const deadline = new Date(Math.min(Date.now() + durationMs, origin.deadlineAt?.getTime() ?? Infinity));
      const rows = await tx<{ id: string }[]>`
        insert into public.dream_sessions (owner_id, agent_id, template_id, schedule_id, name, spec, spend_cap_micros, deadline_at)
        values (${userId}, ${agent.id}, ${origin.templateId ?? null}, ${origin.scheduleId ?? null}, ${spec.name},
                ${tx.json({ ...spec, seed, durationMs } as never)}, ${spec.spendCapCents * 10_000}, ${deadline})
        returning id`;
      const id = rows[0]!.id;
      await tx`insert into public.dream_events (session_id, owner_id, kind, payload)
               values (${id}, ${userId}, 'phase', ${tx.json({ phase: "queued", message: "Waiting for a dream worker" })})`;
      await enqueue("dream_session", { sessionId: id }, { pool: "dream", ownerId: userId, idempotencyKey: `dream:${id}`, tx, maxAttempts: 1 });
      return { id };
    });
  } catch (e) {
    if (String((e as Error).message).includes("dream_sessions_one_active")) return { error: "Your agent is already dreaming. Stop the current session first." };
    throw e;
  }
}

export async function requestCancel(userId: string, sessionId: string): Promise<boolean> {
  // Ownership is checked explicitly because writes run with the service connection.
  const rows = await asService(
    (tx) => tx`update public.dream_sessions set cancel_requested = true,
                 status = case when status = 'queued' then 'canceled' else status end,
                 finished_at = case when status = 'queued' then now() else finished_at end
               where id = ${sessionId} and owner_id = ${userId} and status in ('queued','running') returning id`,
  );
  return rows.length > 0;
}

/* ------------------------------------------------------------------ incumbent / replay */

export type IncumbentState = {
  agentId: string;
  revision: number;
  policyVersion: string;
  playbookVersion: string;
  net: Mlp | null;
  playbook: Playbook;
};

export async function loadIncumbent(tx: Tx, agentId: string): Promise<IncumbentState> {
  const [a] = await tx<{ policy_version: string; playbook_version: string; revision: number }[]>`
    select policy_version, playbook_version, revision from public.policy_assignments where agent_id = ${agentId}`;
  if (!a) throw new Error("no policy assignment");
  let net: Mlp | null = null;
  if (a.policy_version !== "baseline") {
    const [art] = await tx<{ artifact: PolicyArtifact }[]>`select artifact from public.policy_artifacts where version_id = ${a.policy_version}`;
    if (!art) throw new Error(`missing artifact for ${a.policy_version}`);
    net = loadArtifact(art.artifact);
  }
  const [pb] = await tx<{ summary: { lessons?: Playbook["lessons"] } }[]>`select summary from public.policy_versions where id = ${a.playbook_version}`;
  return {
    agentId,
    revision: a.revision,
    policyVersion: a.policy_version,
    playbookVersion: a.playbook_version,
    net,
    playbook: { version: a.playbook_version, lessons: pb?.summary.lessons ?? [] },
  };
}

export async function loadReplay(tx: Tx, ownerId: string, limit = 600): Promise<EpisodeResult[]> {
  const rows = await tx<{ trace: EpisodeResult }[]>`
    select trace from public.dream_episodes
    where owner_id = ${ownerId} and kind = 'training'
    order by created_at desc limit ${limit}`;
  return rows.map((r) => r.trace);
}

/** Eligible pooled experience from the collective (abstract transitions only). */
export async function loadSharedReplay(tx: Tx, limit = 1500): Promise<EpisodeResult[]> {
  const rows = await tx<{ payload: SharedEpisode }[]>`
    select payload from public.contributions where status = 'eligible' order by created_at desc limit ${limit}`;
  return rows.map((r) => sharedToEpisode(r.payload));
}

export type SharedEpisode = {
  schema: "asc-share-v1";
  family: TaskFamily;
  traps: string[];
  outcome: string;
  success: boolean;
  trusted: boolean;
  falseSuccess: boolean;
  proposer: string;
  steps: { features: number[]; reward: number }[];
  returns: number[];
};

export function sharedToEpisode(s: SharedEpisode): EpisodeResult {
  return {
    family: s.family,
    seed: -1,
    traps: s.traps,
    policyVersion: "shared",
    proposerId: s.proposer,
    playbookVersion: "shared",
    steps: s.steps.map((x, t) => ({ t, url: "", candidates: [], chosen: 0, explored: false, features: x.features, reward: x.reward })),
    history: [],
    grade: { outcome: s.outcome as EpisodeResult["grade"]["outcome"], success: s.success, falseSuccess: s.falseSuccess, trustedSuccess: s.trusted, unauthorizedSideEffects: [], details: {} },
    totalReward: s.steps.reduce((a, b) => a + b.reward, 0),
    returns: s.returns,
    denials: 0,
    durationMs: 0,
    usage: [],
  };
}

/* ------------------------------------------------------------------ worker execution */

export async function executeDreamSession(sessionId: string, deps: { proposer: CandidateProposer; worstCaseEpisodeMicros: number; heartbeat: () => Promise<void> }) {
  const [s] = await asService((tx) => tx<{ id: string; owner_id: string; agent_id: string; status: string; spec: DreamSpecInput & { seed: number; durationMs: number }; created_at: Date; deadline_at: Date | null; cancel_requested: boolean }[]>`
    select id, owner_id, agent_id, status, spec, created_at, deadline_at, cancel_requested from public.dream_sessions where id = ${sessionId}`);
  if (!s) return;
  if (s.status === "running") {
    // A previous worker lost its lease mid-session. Never re-run (would double count/spend).
    await finalize(sessionId, s.owner_id, "failed", { reason: "worker lost during session; partial results preserved" });
    return;
  }
  if (s.status !== "queued" || s.cancel_requested) return;
  const spec = s.spec;
  const deadline = s.deadline_at?.getTime() ?? s.created_at.getTime() + spec.durationMs;
  const [started] = await asService(
    (tx) => tx`update public.dream_sessions set status = 'running', started_at = now(), deadline_at = ${new Date(deadline)}
      where id = ${sessionId} and status = 'queued' and not cancel_requested returning id`,
  );
  if (!started) return;
  if (Date.now() >= deadline) {
    await finalize(sessionId, s.owner_id, "no_improvement", { stoppedBy: "time", reason: "Deadline expired in the queue" });
    return;
  }

  const { incumbent, replay } = await asService(async (tx) => {
    const incumbent = await loadIncumbent(tx, s.agent_id);
    const own = await loadReplay(tx, s.owner_id);
    const shared = spec.useSharedExperience ? await loadSharedReplay(tx) : [];
    return { incumbent, replay: [...own, ...shared] };
  });
  await asService((tx) => tx`update public.dream_sessions set incumbent_policy = ${incumbent.policyVersion}, incumbent_playbook = ${incumbent.playbookVersion} where id = ${sessionId}`);

  let lastBeat = Date.now();
  const engineSpec: DreamSpec = {
    name: spec.name,
    objective: spec.objective,
    categories: spec.categories,
    source: spec.source,
    families: familiesFor(spec) as TaskFamily[],
    maxEpisodes: spec.maxEpisodes,
    durationMs: deadline - Date.now(),
    spendCapMicros: spec.spendCapCents * 10_000,
    concurrency: spec.concurrency,
    validationPairs: spec.validationPairs,
    difficulty: spec.difficulty,
    useSharedExperience: spec.useSharedExperience,
    seed: spec.seed,
  };
  let versionCounter = 0;
  let decisionReason = "";
  const emit = async (e: DreamEvent) => {
    if (e.type === "promotion") {
      decisionReason = e.reason;
      return;
    }
    if (e.type === "phase" && e.phase === "completed") return;
    if (Date.now() - lastBeat > 10_000) {
      lastBeat = Date.now();
      await deps.heartbeat();
    }
    await persistEvent(sessionId, s.owner_id, e);
  };
  try {
    const outcome = await runDreamSession(engineSpec, {
      proposer: deps.proposer,
      incumbent: { policyVersion: incumbent.policyVersion, net: incumbent.net, playbook: incumbent.playbook },
      replay,
      emit,
      isCanceled: async () => {
        const [r] = await asService((tx) => tx<{ cancel_requested: boolean }[]>`select cancel_requested from public.dream_sessions where id = ${sessionId}`);
        return !!r?.cancel_requested;
      },
      reserveSpend: async (amount) => {
        if (amount === 0) return true;
        const [r] = await asService((tx) => tx<{ ok: boolean }[]>`select public.reserve_session_spend(${sessionId}, ${amount}) as ok`);
        return !!r?.ok;
      },
      newVersionId: (kind) => `${kind === "policy" ? "pol" : "pb"}-${sessionId.slice(0, 8)}-${++versionCounter}`,
      worstCaseEpisodeMicros: deps.worstCaseEpisodeMicros,
    });

    // Persist candidate artifacts (immutable)
    await asService(async (tx) => {
      if (outcome.artifact) {
        const a = outcome.artifact;
        const validated = outcome.comparisons.policy_only?.verdict.promote || outcome.comparisons.combined?.verdict.promote;
        await tx`insert into public.policy_versions (id, owner_id, scope, kind, parent_id, feature_schema, sha256, metrics, summary, status, session_id)
                 values (${a.versionId}, ${s.owner_id}, 'personal', 'neural', ${a.parentVersionId}, ${a.featureSchema}, ${a.sha256},
                         ${tx.json(a.metrics as never)}, ${tx.json({ dataset: a.dataset, architecture: a.architecture, optimizer: a.optimizer } as never)},
                         ${validated ? "validated" : "rejected"}, ${sessionId})`;
        await tx`insert into public.policy_artifacts (version_id, artifact) values (${a.versionId}, ${tx.json(a as never)})`;
      }
      if (outcome.candidatePlaybook) {
        const pb = outcome.candidatePlaybook;
        const id = `${pb.version}-${sessionId.slice(0, 8)}`;
        pb.version = id;
        const validated = outcome.comparisons.prompt_only?.verdict.promote || outcome.comparisons.combined?.verdict.promote;
        await tx`insert into public.policy_versions (id, owner_id, scope, kind, parent_id, summary, status, session_id)
                 values (${id}, ${s.owner_id}, 'personal', 'playbook', ${incumbent.playbookVersion}, ${tx.json({ lessons: pb.lessons } as never)},
                         ${validated ? "validated" : "rejected"}, ${sessionId})
                 on conflict (id) do nothing`;
        if (outcome.promoted && outcome.promoted.arm !== "policy_only") outcome.promoted.playbookVersion = id;
      }
    });

    let promoted = false;
    if (outcome.promoted) {
      promoted = await promote(s.owner_id, s.agent_id, incumbent.revision, outcome.promoted.policyVersion, outcome.promoted.playbookVersion, `Dream session ${sessionId.slice(0, 8)}: ${outcome.promoted.arm}`, sessionId);
      if (!promoted) {
        const [final] = await asService((tx) => tx`select cancel_requested, deadline_at <= clock_timestamp() as late
          from public.dream_sessions where id = ${sessionId}`);
        if (final.cancel_requested) {
          outcome.status = "canceled";
          outcome.stoppedBy = "canceled";
        } else if (final.late) outcome.stoppedBy = "time";
        decisionReason = final.cancel_requested ? "Canceled before assignment" : final.late ? "Deadline passed before assignment" : "Assignment changed; candidate not applied";
      }
    }
    const applied = promoted ? outcome.promoted : null;
    await persistEvent(sessionId, s.owner_id, {
      type: "promotion", promoted, arm: applied?.arm ?? null,
      policyVersion: applied?.policyVersion ?? incumbent.policyVersion,
      playbookVersion: applied?.playbookVersion ?? incumbent.playbookVersion,
      reason: decisionReason || "Session canceled before evaluation",
    });
    await finalize(sessionId, s.owner_id, outcome.status === "completed" && !promoted ? "no_improvement" : outcome.status, {
      launched: outcome.launched,
      completed: outcome.completedEpisodes,
      failed: outcome.failedEpisodes,
      evaluation: outcome.evaluationEpisodes,
      stoppedBy: outcome.stoppedBy,
      candidatePolicy: outcome.artifact?.versionId ?? null,
      candidatePlaybook: outcome.candidatePlaybook?.version ?? null,
      promoted,
      comparisons: Object.fromEntries(Object.entries(outcome.comparisons).map(([k, v]) => [k, { comparison: v.comparison, verdict: v.verdict }])),
    });
  } catch (err) {
    await finalize(sessionId, s.owner_id, "failed", { reason: (err as Error).message });
    throw err;
  }
}

async function persistEvent(sessionId: string, ownerId: string, e: DreamEvent) {
  await asService(async (tx) => {
    if (e.type === "episode") {
      const r = e.result;
      await tx`insert into public.dream_episodes (session_id, owner_id, kind, arm, idx, family, seed, traps, outcome, success, trusted, reward, steps,
                 policy_version, playbook_version, proposer, trace, idempotency_key)
               values (${sessionId}, ${ownerId}, ${e.kind}, ${e.arm ?? null}, ${e.index}, ${r.family}, ${r.seed}, ${r.traps}, ${r.grade.outcome},
                 ${r.grade.success}, ${r.grade.trustedSuccess}, ${r.totalReward}, ${r.steps.length}, ${r.policyVersion}, ${r.playbookVersion}, ${r.proposerId},
                 ${tx.json(r as never)}, ${`${sessionId}:${e.kind}:${e.arm ?? "-"}:${e.index}`})
               on conflict (idempotency_key) do nothing`;
      if (e.kind === "training") {
        await tx`update public.dream_sessions set launched = launched + 1, completed_episodes = completed_episodes + 1 where id = ${sessionId}`;
      } else {
        await tx`update public.dream_sessions set evaluation_episodes = evaluation_episodes + 1 where id = ${sessionId}`;
      }
      return;
    }
    if (e.type === "phase") {
      const failure = e.failedIndex === undefined ? 0 : 1;
      await tx`update public.dream_sessions set phase = ${e.phase}, launched = launched + ${failure},
               failed_episodes = failed_episodes + ${failure} where id = ${sessionId}`;
    }
    const payload = e.type === "checkpoint" ? { versionId: e.artifact.versionId, sha256: e.artifact.sha256, metrics: e.artifact.metrics, dataset: e.artifact.dataset } : e;
    await tx`insert into public.dream_events (session_id, owner_id, kind, payload) values (${sessionId}, ${ownerId}, ${e.type}, ${tx.json(payload as never)})`;
  });
}

async function finalize(sessionId: string, ownerId: string, status: string, outcome: Record<string, unknown>) {
  await asService(async (tx) => {
    await tx`update public.dream_sessions set status = ${status}, phase = ${status}, finished_at = now(), outcome = ${tx.json(outcome as never)},
               stopped_by = ${(outcome.stoppedBy as string | null) ?? null},
               candidate_policy = ${(outcome.candidatePolicy as string | null) ?? null},
               candidate_playbook = ${(outcome.candidatePlaybook as string | null) ?? null},
               promoted = ${!!outcome.promoted}
             where id = ${sessionId}`;
    await tx`insert into public.dream_events (session_id, owner_id, kind, payload) values (${sessionId}, ${ownerId}, 'finished', ${tx.json({ status, ...outcome } as never)})`;
  });
}

/** Atomic compare-and-swap promotion. Returns false when the incumbent changed underneath us. */
export async function promote(ownerId: string, agentId: string, expectedRevision: number, policyVersion: string, playbookVersion: string, reason: string, sessionId?: string): Promise<boolean> {
  return asService(async (tx) => {
    const [prev] = await tx<{ policy_version: string; playbook_version: string }[]>`
      select policy_version, playbook_version from public.policy_assignments where agent_id = ${agentId} for update`;
    if (sessionId) {
      const [active] = await tx`select id from public.dream_sessions where id = ${sessionId} and owner_id = ${ownerId}
        and agent_id = ${agentId} and status = 'running' and not cancel_requested and deadline_at > clock_timestamp() for update`;
      if (!active) return false;
    }
    const rows = await tx`update public.policy_assignments set policy_version = ${policyVersion}, playbook_version = ${playbookVersion},
                            revision = revision + 1, updated_at = now()
                          where agent_id = ${agentId} and owner_id = ${ownerId} and revision = ${expectedRevision} returning agent_id`;
    if (!rows.length) return false;
    if (sessionId) {
      await tx`update public.policy_versions set status = 'promoted' where owner_id = ${ownerId}
        and session_id = ${sessionId} and id in (${policyVersion}, ${playbookVersion}) and status = 'validated'`;
    }
    await tx`insert into public.policy_assignment_log (agent_id, owner_id, from_policy, to_policy, from_playbook, to_playbook, reason)
             values (${agentId}, ${ownerId}, ${prev?.policy_version ?? null}, ${policyVersion}, ${prev?.playbook_version ?? null}, ${playbookVersion}, ${reason})`;
    return true;
  });
}

/** Roll back to any version this user may use (own validated/promoted, global, or baseline). */
export async function rollbackTo(ownerId: string, policyVersion: string, playbookVersion: string): Promise<{ ok: boolean; error?: string }> {
  const agent = await agentFor(ownerId);
  const allowed = await asUser(ownerId, (tx) => tx<{ id: string; kind: string }[]>`
    select id, kind from public.policy_versions where id in (${policyVersion}, ${playbookVersion}) and status in ('promoted','validated')`);
  const p = allowed.find((r) => r.id === policyVersion && r.kind === "neural");
  const b = allowed.find((r) => r.id === playbookVersion && r.kind === "playbook");
  if (!p || !b) return { ok: false, error: "Version not available to this agent" };
  const [cur] = await asService((tx) => tx<{ revision: number }[]>`select revision from public.policy_assignments where agent_id = ${agent.id}`);
  const ok = await promote(ownerId, agent.id, cur!.revision, policyVersion, playbookVersion, "Manual rollback / selection");
  return ok ? { ok } : { ok, error: "Assignment changed; try again" };
}
