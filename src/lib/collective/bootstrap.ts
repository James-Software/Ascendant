/**
 * Collective bootstrap. Training needs eligible experience from at least two contributors, so a
 * fresh deployment seeds three labeled seed agents with synthetic practice episodes (generated the
 * same way Dreams generate them, from the training seed range), then runs one real research cycle:
 * curator snapshot, lessons, pooled training, paired evaluation on reserved unseen seeds, gate.
 * Idempotent: does nothing once any global version exists.
 */
import { HeuristicProposer } from "../actor/heuristic-proposer";
import { runEpisode } from "../actor/episode";
import { BaselinePolicy } from "../actor/policy";
import { EMPTY_PLAYBOOK } from "../actor/types";
import { asService } from "../db/client";
import { activeTraps, makeWorld, sampleVariation, seedIn, TASK_FAMILIES } from "../worlds";
import { abstractEpisode, audit, fingerprint } from "./curator";
import { collectiveCycle, setConsent } from "./pipeline";

const SEEDS = ["Seed agent · Ana", "Seed agent · Ben", "Seed agent · Chi"];
const EPISODES_PER_SEED = 60;

async function seedUser(i: number): Promise<string> {
  const email = `seed-${i + 1}@seed.ascendence.invalid`;
  return asService(async (tx) => {
    const [found] = await tx<{ id: string }[]>`select id from auth.users where email = ${email}`;
    if (found) return found.id;
    const id = crypto.randomUUID();
    await tx`insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
             values (${id}, 'authenticated', 'authenticated', ${email}, now(), ${tx.json({ provider: "seed" })}, ${tx.json({ display_name: SEEDS[i]! })}, now(), now())`;
    return id;
  });
}

export async function bootstrapCollective(): Promise<string> {
  const [existing] = await asService((tx) => tx<{ id: string }[]>`select id from public.policy_versions where scope = 'global' limit 1`);
  if (existing) return "already bootstrapped";
  const proposer = new HeuristicProposer();
  for (let i = 0; i < SEEDS.length; i++) {
    const owner = await seedUser(i);
    await setConsent(owner, "collective_synthetic", true);
    await asService(async (tx) => {
      const [agent] = await tx<{ id: string }[]>`select id from public.agents where owner_id = ${owner}`;
      if (!agent) return;
      const [{ n }] = await tx<{ n: number }[]>`select count(*)::int as n from public.contributions where owner_id = ${owner}`;
      if (n > 0) return;
      let accepted = 0;
      for (let k = 0; k < EPISODES_PER_SEED; k++) {
        const family = TASK_FAMILIES[(k + i) % TASK_FAMILIES.length]!;
        const seed = seedIn("training", 50_000 + i * 1_000 + k, i);
        const difficulty = (["easy", "medium", "hard"] as const)[k % 3]!;
        const ep = await runEpisode(makeWorld({ family, seed, difficulty }), activeTraps(sampleVariation(seed, family, difficulty)),
          { proposer, policy: new BaselinePolicy(), playbook: EMPTY_PLAYBOOK });
        const abs = abstractEpisode(ep, "synthetic");
        if ("rejected" in abs) continue;
        const a = audit(abs);
        if (a.status === "rejected") continue;
        const ins = await tx`insert into public.contributions (owner_id, agent_id, source, source_ref, fingerprint, payload, status, reason)
          values (${owner}, ${agent.id}, 'synthetic', ${`seed:${i}:${k}`}, ${fingerprint(abs)}, ${tx.json(abs as never)}, ${a.status},
                  ${a.status === "quarantined" ? a.reason : null}) on conflict (fingerprint) do nothing returning id`;
        if (ins.length && a.status === "eligible") accepted++;
      }
      await tx`insert into public.contribution_receipts (owner_id, submitted, accepted, quarantined, rejected, detail)
               values (${owner}, ${EPISODES_PER_SEED}, ${accepted}, 0, 0, ${tx.json({ duplicates: 0, schema: "asc-share-v1", seed: true })})`;
    });
  }
  const r = await collectiveCycle({ seed: 7, evalPairs: 60 });
  return r.status;
}
