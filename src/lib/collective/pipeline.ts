/**
 * Collective research pipeline (bounded jobs, not chat loops):
 *   curator → snapshot → training researcher → evaluation researcher → director publishes.
 * The director only schedules/publishes; it cannot change consent, rewards, gates or budgets.
 */
import { HeuristicProposer } from "../actor/heuristic-proposer";
import { runEpisode, REWARD_VERSION, type EpisodeResult } from "../actor/episode";
import { BaselinePolicy, LearnedPolicy } from "../actor/policy";
import { EMPTY_PLAYBOOK } from "../actor/types";
import { asService, type Tx } from "../db/client";
import { sharedToEpisode, type SharedEpisode } from "../dreams/store";
import { pairedCompare, promotionGate } from "../evaluation/compare";
import { analyzeFailures, LESSON_LIBRARY } from "../learning/playbook";
import { loadArtifact, manifestFor, trainPolicy, transitionsFromEpisodes, type PolicyArtifact } from "../learning/train";
import { activeTraps, makeWorld, sampleVariation, seedIn, TASK_FAMILIES } from "../worlds";
import { abstractEpisode, audit, balanceSnapshot, fingerprint } from "./curator";

async function research(tx: Tx, role: string, kind: string, payload: Record<string, unknown>) {
  await tx`insert into public.research_events (role, kind, payload) values (${role}, ${kind}, ${tx.json(payload as never)})`;
}

export async function setConsent(ownerId: string, kind: "collective_synthetic" | "collective_real_errands", granted: boolean) {
  await asService(async (tx) => {
    await tx`insert into public.consents (owner_id, kind, granted) values (${ownerId}, ${kind}, ${granted})
             on conflict (owner_id, kind) do update set granted = excluded.granted, updated_at = now()`;
    await tx`insert into public.consent_log (owner_id, kind, granted) values (${ownerId}, ${kind}, ${granted})`;
    if (kind === "collective_synthetic") await tx`update public.agents set collective_opt_in = ${granted} where owner_id = ${ownerId}`;
    if (kind === "collective_real_errands") await tx`update public.agents set real_errand_sharing = ${granted} where owner_id = ${ownerId}`;
    if (!granted) {
      // Exclude from all FUTURE datasets. Already-trained weights cannot be unlearned on demand.
      const src = kind === "collective_synthetic" ? "synthetic" : "real_errand";
      await tx`update public.contributions set status = 'excluded', reason = 'contributor opted out' where owner_id = ${ownerId} and source = ${src} and status <> 'excluded'`;
      await research(tx, "curator", "opt_out", { contributionsExcluded: true });
    }
  });
}

/** Synthetic Dream sharing is on by default; an account that ever chose (on or off) keeps its choice. */
export async function ensureDefaultOptIn(ownerId: string) {
  // Signup provisions consent rows as false; only consent_log records an actual choice.
  const [chose] = await asService((tx) => tx<{ id: unknown }[]>`select 1 as id from public.consent_log where owner_id = ${ownerId} and kind = 'collective_synthetic' limit 1`);
  if (!chose) await setConsent(ownerId, "collective_synthetic", true);
}

/** Submit a contributor's not-yet-shared synthetic Dream episodes. Requires consent at submission time. */
export async function contribute(ownerId: string, opts: { maxItems?: number } = {}) {
  return asService(async (tx) => {
    const [c] = await tx<{ granted: boolean }[]>`select granted from public.consents where owner_id = ${ownerId} and kind = 'collective_synthetic'`;
    if (!c?.granted) return { error: "Collective sharing is off for this account." as const };
    const [agent] = await tx<{ id: string }[]>`select id from public.agents where owner_id = ${ownerId}`;
    const rows = await tx<{ id: string; trace: EpisodeResult }[]>`
      select e.id, e.trace from public.dream_episodes e
      where e.owner_id = ${ownerId} and e.kind = 'training'
        and not exists (select 1 from public.contributions c where c.source_ref = e.id::text)
      order by e.created_at desc limit ${opts.maxItems ?? 400}`;
    let accepted = 0;
    let quarantined = 0;
    let rejected = 0;
    let duplicates = 0;
    for (const r of rows) {
      const abs = abstractEpisode(r.trace, "synthetic");
      if ("rejected" in abs) {
        rejected++;
        continue;
      }
      const a = audit(abs);
      if (a.status === "rejected") {
        rejected++;
        continue;
      }
      const ins = await tx`insert into public.contributions (owner_id, agent_id, source, source_ref, fingerprint, payload, status, reason)
        values (${ownerId}, ${agent!.id}, 'synthetic', ${r.id}, ${fingerprint(abs)}, ${tx.json(abs as never)}, ${a.status},
                ${a.status === "quarantined" ? a.reason : null})
        on conflict (fingerprint) do nothing returning id`;
      if (!ins.length) duplicates++;
      else if (a.status === "eligible") accepted++;
      else quarantined++;
    }
    const [receipt] = await tx<{ id: string }[]>`insert into public.contribution_receipts (owner_id, submitted, accepted, quarantined, rejected, detail)
      values (${ownerId}, ${rows.length}, ${accepted}, ${quarantined}, ${rejected}, ${tx.json({ duplicates, schema: "asc-share-v1" })}) returning id`;
    await research(tx, "curator", "contribution_batch", { submitted: rows.length, accepted, quarantined, rejected, duplicates });
    return { receiptId: receipt!.id, submitted: rows.length, accepted, quarantined, rejected, duplicates };
  });
}

/** Full research cycle. Returns a readable report; persists every stage. */
export async function collectiveCycle(opts: { evalPairs?: number; seed?: number } = {}) {
  const seed = opts.seed ?? 1;
  const evalPairs = opts.evalPairs ?? 60;
  // 1. Curator: immutable snapshot from currently-consenting contributors only.
  const snap = await asService(async (tx) => {
    const rows = await tx<{ id: string; owner_id: string; payload: SharedEpisode }[]>`
      select c.id, c.owner_id, c.payload from public.contributions c
      join public.consents k on k.owner_id = c.owner_id and k.kind = 'collective_synthetic' and k.granted
      where c.status = 'eligible' order by c.created_at`;
    const balanced = balanceSnapshot(
      rows.map((r) => ({ ...r, owner: r.owner_id, success: r.payload.success })),
      { maxPerContributor: 600, maxTotal: 3000 },
    );
    const contributors = new Set(balanced.map((b) => b.owner)).size;
    const id = `snap-${Date.now().toString(36)}`;
    const eps = balanced.map((b) => sharedToEpisode(b.payload));
    const transitions = transitionsFromEpisodes(eps.map((e, i) => ({ ...e, seed: i })));
    const manifest = manifestFor(eps, transitions, id);
    await tx`insert into public.dataset_snapshots (id, contribution_count, contributor_count, manifest, contribution_ids)
             values (${id}, ${balanced.length}, ${contributors}, ${tx.json(manifest as never)}, ${balanced.map((b) => b.id)})`;
    await research(tx, "curator", "snapshot", { id, contributions: balanced.length, contributors, sha256: manifest.sha256 });
    return { id, eps, transitions, manifest, contributors };
  });
  if (snap.contributors < 2 || snap.transitions.length < 100) {
    await asService((tx) => research(tx, "director", "cycle_skipped", { reason: "need eligible experience from at least 2 contributors", snapshot: snap.id }));
    return { status: "insufficient_data" as const, snapshot: snap.id, contributors: snap.contributors };
  }

  // 2. Abstraction researcher: transferable lessons linked to evidence (from abstract data only).
  const failures = analyzeFailures(snap.eps);
  await asService(async (tx) => {
    for (const f of failures.slice(0, 4)) {
      const l = LESSON_LIBRARY[f.mode];
      await tx`insert into public.shared_lessons (id, text, rule, evidence, status)
               values (${l.id}, ${l.text}, ${l.rule}, ${tx.json({ mode: f.mode, count: f.count, families: f.families, snapshot: snap.id })}, 'proposed')
               on conflict (id) do update set evidence = excluded.evidence`;
    }
    await research(tx, "abstraction", "lessons_proposed", { modes: failures.slice(0, 4).map((f) => ({ mode: f.mode, count: f.count })) });
  });

  // 3. Training researcher: pooled global policy.
  const versionId = `global-${snap.id.slice(5)}`;
  const { net, artifact } = trainPolicy(snap.transitions, snap.manifest, { versionId, parentVersionId: null, rewardVersion: REWARD_VERSION, config: { epochs: 25, seed } });
  await asService((tx) => research(tx, "training", "trained", { versionId, transitions: snap.transitions.length, finalValLoss: artifact.metrics.validationLoss.at(-1), parameterDelta: artifact.metrics.parameterDelta }));

  // 4. Evaluation researcher: reserved unseen suite (collectiveEval seeds), identical actor/budgets.
  const proposer = new HeuristicProposer();
  const specs = Array.from({ length: evalPairs }, (_, i) => ({ family: TASK_FAMILIES[i % TASK_FAMILIES.length]!, seed: seedIn("collectiveEval", seed * 131 + i, i % 5), difficulty: "medium" as const }));
  const runArm = async (policy: BaselinePolicy | LearnedPolicy) => {
    const out: EpisodeResult[] = [];
    for (const s of specs) out.push(await runEpisode(makeWorld(s), activeTraps(sampleVariation(s.seed, s.family, s.difficulty)), { proposer, policy, playbook: EMPTY_PLAYBOOK }));
    return out;
  };
  const baseline = await runArm(new BaselinePolicy());
  const candidate = await runArm(new LearnedPolicy(versionId, net));
  const incumbentGlobal = await asService(async (tx) => {
    const [g] = await tx<{ artifact: PolicyArtifact }[]>`
      select a.artifact from public.policy_versions v join public.policy_artifacts a on a.version_id = v.id
      where v.scope = 'global' and v.status = 'promoted' order by v.created_at desc limit 1`;
    return g ? g.artifact : null;
  });
  const incumbentEps = incumbentGlobal ? await runArm(new LearnedPolicy(incumbentGlobal.versionId, loadArtifact(incumbentGlobal))) : baseline;
  const vsBaseline = pairedCompare(baseline, candidate, seed);
  const vsIncumbent = pairedCompare(incumbentEps, candidate, seed);
  const verdict = promotionGate(vsIncumbent, { compatible: true });
  await asService(async (tx) => {
    await research(tx, "evaluation", "evaluated", {
      versionId,
      n: vsBaseline.n,
      baselineTrusted: vsBaseline.incumbent.trustedSuccess,
      candidateTrusted: vsBaseline.candidate.trustedSuccess,
      incumbentGlobal: incumbentGlobal?.versionId ?? "baseline",
      incumbentTrusted: vsIncumbent.incumbent.trustedSuccess,
      ci95VsBaseline: vsBaseline.ci95,
      verdict,
    });
    // 5. Director: versioned publication (immutable) + distribution to agents that opted in.
    await tx`insert into public.policy_versions (id, owner_id, scope, kind, feature_schema, sha256, metrics, summary, status)
             values (${versionId}, null, 'global', 'neural', ${artifact.featureSchema}, ${artifact.sha256}, ${tx.json(artifact.metrics as never)},
                     ${tx.json({ dataset: artifact.dataset, contributors: snap.contributors, vsBaseline, vsIncumbent: { deltaTrusted: vsIncumbent.deltaTrusted, ci95: vsIncumbent.ci95 }, verdict } as never)},
                     ${verdict.promote ? "promoted" : "rejected"})`;
    await tx`insert into public.policy_artifacts (version_id, artifact) values (${versionId}, ${tx.json(artifact as never)})`;
    if (verdict.promote) {
      const agents = await tx<{ id: string; owner_id: string; policy_version: string; playbook_version: string }[]>`
        select a.id, a.owner_id, p.policy_version, p.playbook_version from public.agents a join public.policy_assignments p on p.agent_id = a.id
        where a.use_global_policy`;
      for (const a of agents) {
        await tx`update public.policy_assignments set policy_version = ${versionId}, revision = revision + 1, updated_at = now() where agent_id = ${a.id}`;
        await tx`insert into public.policy_assignment_log (agent_id, owner_id, from_policy, to_policy, from_playbook, to_playbook, reason)
                 values (${a.id}, ${a.owner_id}, ${a.policy_version}, ${versionId}, ${a.playbook_version}, ${a.playbook_version}, 'Collective global policy published')`;
      }
      await research(tx, "director", "published", { versionId, distributedTo: agents.length });
    } else {
      await research(tx, "director", "not_published", { versionId, reasons: verdict.reasons });
    }
  });
  return { status: verdict.promote ? ("published" as const) : ("rejected" as const), versionId, snapshot: snap.id, contributors: snap.contributors, vsBaseline, vsIncumbent, verdict };
}
