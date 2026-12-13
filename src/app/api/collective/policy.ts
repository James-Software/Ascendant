import { REWARD_VERSION } from "../../../lib/actor/episode";
import { asService } from "../../../lib/db/client";
import { FEATURE_SCHEMA } from "../../../lib/learning/features";
import { loadArtifact, type PolicyArtifact } from "../../../lib/learning/train";

export type PolicyChange =
  | { action: "adopt"; version: string; revision: number }
  | { action: "disable" | "rollback"; revision: number };

export function supportsGlobalActor() {
  const live = process.env.ASCENDANT_LIVE_PROPOSER;
  return live !== "llm" && process.env.ASCENDANT_DREAM_PROPOSER !== "llm" &&
    (!process.env.OPENAI_API_KEY || live === "heuristic");
}

export async function changePolicy(owner: string, change: PolicyChange) {
  return asService(async (tx) => {
    const [current] = await tx<{
      agent_id: string; policy_version: string; playbook_version: string;
      revision: number; scope: string; use_global_policy: boolean;
    }[]>`
      select p.agent_id, p.policy_version, p.playbook_version, p.revision, v.scope, a.use_global_policy
      from public.policy_assignments p join public.agents a on a.id = p.agent_id
      join public.policy_versions v on v.id = p.policy_version
      where p.owner_id = ${owner} and a.owner_id = ${owner} for update of a, p`;
    if (!current || current.revision !== change.revision) return { error: "Policy changed. Refresh before choosing again." };

    let target: string;
    if (change.action === "adopt") {
      target = change.version;
    } else if (current.scope !== "global") {
      if (change.action !== "disable" || !current.use_global_policy) return { error: "No shared policy is active." };
      target = current.policy_version;
    } else {
      const [previous] = await tx<{ from_policy: string }[]>`
        select l.from_policy from public.policy_assignment_log l join public.policy_versions v on v.id = l.from_policy
        where l.owner_id = ${owner} and l.agent_id = ${current.agent_id}
          and l.from_policy <> ${current.policy_version}
          and (${change.action === "rollback"} or v.scope <> 'global')
          and v.status in ('promoted','validated')
        order by l.id desc limit 1`;
      target = previous?.from_policy ?? "baseline";
    }

    const [version] = await tx<{ scope: string; sha256: string; artifact: PolicyArtifact | null }[]>`
      select v.scope, v.sha256, a.artifact from public.policy_versions v
      left join public.policy_artifacts a on a.version_id = v.id
      where v.id = ${target} and v.kind = 'neural'
        and ((v.scope = 'global' and v.status = 'promoted' and v.feature_schema = ${FEATURE_SCHEMA})
          or (${change.action !== "adopt"} and (v.scope = 'baseline' or v.owner_id = ${owner})
            and v.status in ('promoted','validated')))`;
    if (!version) return { error: "This version isn’t available to your agent." };
    if (version.scope === "global" && !supportsGlobalActor()) return { error: "Not evaluated for the configured actor." };
    if (target !== "baseline" && target !== current.policy_version) {
      const artifact = version.artifact;
      if (!artifact || artifact.versionId !== target || version.sha256 !== artifact.sha256 || artifact.rewardVersion !== REWARD_VERSION) {
        return { error: "Missing or incompatible checkpoint." };
      }
      try {
        loadArtifact(artifact);
      } catch {
        return { error: "Checkpoint verification failed. Your policy is unchanged." };
      }
    }
    const follow = change.action === "adopt";
    await tx`update public.agents set use_global_policy = ${follow} where id = ${current.agent_id} and owner_id = ${owner}`;
    await tx`update public.policy_assignments set policy_version = ${target}, revision = revision + 1, updated_at = now()
             where agent_id = ${current.agent_id} and owner_id = ${owner}`;
    await tx`insert into public.policy_assignment_log (agent_id, owner_id, from_policy, to_policy, from_playbook, to_playbook, reason)
             values (${current.agent_id}, ${owner}, ${current.policy_version}, ${target}, ${current.playbook_version},
                     ${current.playbook_version}, ${`Collective: ${change.action}`})`;
    return { policy: target };
  });
}
