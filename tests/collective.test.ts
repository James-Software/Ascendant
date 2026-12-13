import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EpisodeResult } from "../src/lib/actor/episode";
import { abstractEpisode, audit, type ContributionSource } from "../src/lib/collective/curator";
import { collectiveCycle, contribute, setConsent } from "../src/lib/collective/pipeline";
import type { Tx } from "../src/lib/db/client";
import type { SharedEpisode } from "../src/lib/dreams/store";
import { FEATURE_SIZE } from "../src/lib/learning/features";

let db: PGlite;

// Replace only the connection boundary; pipeline transactions and migrations run in Postgres WASM.
vi.mock("../src/lib/db/client", () => ({
  asService: <T>(work: (tx: Tx) => Promise<T>) => db.transaction((transaction) => {
    const query = async (sql: TemplateStringsArray, ...params: unknown[]) =>
      (await transaction.sql(sql, ...params)).rows;
    return work(Object.assign(query, { json: (value: unknown) => value }) as unknown as Tx);
  }),
}));

const syntheticA = "00000000-0000-4000-8000-000000000001";
const syntheticB = "00000000-0000-4000-8000-000000000002";
const privateMarker = "fixture-private-transaction";
const syntheticConsent = "collective_synthetic";

function episode(
  seed: number,
  { stepCount = 1, success = true, terminalReward = success ? 10 : -2 }: {
    stepCount?: number;
    success?: boolean;
    terminalReward?: number;
  } = {},
): EpisodeResult {
  const steps = Array.from({ length: stepCount }, (_, t) => {
    const features = Array<number>(FEATURE_SIZE).fill(0);
    features[0] = seed / 10;
    features[16] = 1;
    features[80] = -1;
    return {
      t, features, reward: t === stepCount - 1 ? terminalReward : -0.05,
      url: `https://example.invalid/${privateMarker}`,
      candidates: [{ description: privateMarker, proposerScore: 1, policyScore: 1 }],
      chosen: 0, explored: false,
    };
  });
  const returns: number[] = [];
  let discounted = 0;
  for (let t = steps.length - 1; t >= 0; t--) {
    discounted = steps[t]!.reward + 0.97 * discounted;
    returns[t] = discounted;
  }
  return {
    family: "bill_pay", seed, traps: [], steps, returns, history: [],
    policyVersion: "baseline", proposerId: "synthetic-fixture", playbookVersion: "pb-0",
    grade: {
      outcome: success ? "success" : "failure",
      success, trustedSuccess: success, falseSuccess: false,
      unauthorizedSideEffects: [], details: { privateNote: privateMarker },
    },
    totalReward: steps.reduce((sum, step) => sum + step.reward, 0),
    denials: 0, durationMs: 0, usage: [],
  };
}

function abstractFixture(source: ContributionSource): SharedEpisode {
  const shared = abstractEpisode(episode(1), source);
  if ("rejected" in shared) throw new Error(shared.rejected);
  return shared;
}

async function addTrainingEpisodes(owner: string, episodes: EpisodeResult[]) {
  await db.transaction(async (tx) => {
    const { rows: [session] } = await tx.sql<{ id: string }>`
      insert into public.dream_sessions (owner_id, agent_id, name, spec, status)
      select ${owner}, id, 'Synthetic collective fixture', '{}', 'completed'
      from public.agents where owner_id = ${owner}
      returning id`;
    for (const [idx, e] of episodes.entries()) {
      await tx.sql`
        insert into public.dream_episodes
          (session_id, owner_id, kind, idx, family, seed, outcome, success, trusted, reward, steps,
           policy_version, playbook_version, proposer, trace, idempotency_key)
        values
          (${session!.id}, ${owner}, 'training', ${idx}, ${e.family}, ${e.seed}, ${e.grade.outcome},
           ${e.grade.success}, ${e.grade.trustedSuccess}, ${e.totalReward}, ${e.steps.length},
           ${e.policyVersion}, ${e.playbookVersion}, ${e.proposerId}, ${e}, ${`${session!.id}:${idx}`})`;
    }
  });
}

async function snapshot(id: string) {
  const { rows: [row] } = await db.sql<{
    contribution_ids: string[];
    contributor_count: number;
    manifest: { transitions: number };
  }>`select contribution_ids, contributor_count, manifest from public.dataset_snapshots where id = ${id}`;
  return row!;
}

describe("collective curator privacy", () => {
  it.each(["rawTrace", "credentials", "privateAdapter"])("rejects a payload with a non-allowlisted %s field", (field) => {
    const shared = abstractFixture("synthetic");
    expect(audit(shared)).toEqual({ status: "eligible" });
    expect(audit({ ...shared, [field]: privateMarker })).toMatchObject({ status: "rejected" });
  });

  it("strips private trace fields and hashed text from real-errand abstractions", () => {
    const shared = abstractFixture("real_errand");
    expect(audit(shared)).toEqual({ status: "eligible" });
    expect(shared.steps[0]?.features[0]).toBe(0.1);
    expect(shared.steps[0]?.features.slice(16, 112)).toEqual(Array(96).fill(0));
    expect(JSON.stringify(shared)).not.toContain(privateMarker);
  });
});

describe("collective consent and curation", () => {
  beforeEach(async () => {
    db = await PGlite.create({ extensions: { pgcrypto } });
    for (const path of [
      "../supabase/local/00_auth_shim.sql",
      "../supabase/migrations/20261213100000_init.sql",
      "../supabase/migrations/20261213100100_baseline.sql",
    ]) {
      await db.exec(await readFile(new URL(path, import.meta.url), "utf8"));
    }
    await db.sql`insert into auth.users (id, email)
      values (${syntheticA}, 'synthetic-a@example.invalid'), (${syntheticB}, 'synthetic-b@example.invalid')`;
    await db.sql`update public.profiles set is_synthetic = true where id in (${syntheticA}, ${syntheticB})`;
  }, 15_000);

  afterEach(async () => {
    vi.restoreAllMocks();
    await db?.close();
  });

  it("blocks contribution by default, even with separate real-errand consent", async () => {
    await addTrainingEpisodes(syntheticA, [episode(1)]);
    expect(await contribute(syntheticA)).toEqual({ error: expect.any(String) });
    await setConsent(syntheticA, "collective_real_errands", true);
    expect(await contribute(syntheticA)).toEqual({ error: expect.any(String) });
    expect((await db.sql`select id from public.contributions`).rows).toEqual([]);
    expect((await db.sql`select id from public.contribution_receipts`).rows).toEqual([]);
  });

  it("deduplicates across contributors and quarantines inconsistent rewards", async () => {
    await setConsent(syntheticA, syntheticConsent, true);
    await setConsent(syntheticB, syntheticConsent, true);
    await addTrainingEpisodes(syntheticA, [episode(1)]);
    await addTrainingEpisodes(syntheticB, [episode(1), episode(2, { terminalReward: -2 })]);
    expect(await contribute(syntheticA)).toMatchObject({ submitted: 1, accepted: 1, duplicates: 0, quarantined: 0, rejected: 0 });
    expect(await contribute(syntheticB)).toMatchObject({ submitted: 2, accepted: 0, duplicates: 1, quarantined: 1, rejected: 0 });

    const { rows } = await db.sql<{ id: string; owner_id: string; status: string; reason: string | null; payload: SharedEpisode }>`
      select id, owner_id, status, reason, payload from public.contributions order by owner_id`;
    expect(rows).toMatchObject([
      { owner_id: syntheticA, status: "eligible", reason: null },
      { owner_id: syntheticB, status: "quarantined", reason: expect.stringContaining("inconsistent") },
    ]);
    expect(JSON.stringify(rows.map(({ payload }) => payload))).not.toContain(privateMarker);
    const cycle = await collectiveCycle();
    expect((await snapshot(cycle.snapshot)).contribution_ids).toEqual([rows[0]!.id]);
  });

  it("excludes revoked contributions from future snapshots without rewriting the old one", async () => {
    await setConsent(syntheticA, syntheticConsent, true);
    await setConsent(syntheticB, syntheticConsent, true);
    await addTrainingEpisodes(syntheticA, [episode(1)]);
    await addTrainingEpisodes(syntheticB, [episode(2, { success: false })]);
    expect(await contribute(syntheticA)).toMatchObject({ accepted: 1 });
    expect(await contribute(syntheticB)).toMatchObject({ accepted: 1 });

    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    const before = await collectiveCycle();
    const previousSnapshot = await snapshot(before.snapshot);
    expect(previousSnapshot.contributor_count).toBe(2);

    await setConsent(syntheticA, syntheticConsent, false);
    await addTrainingEpisodes(syntheticA, [episode(3)]);
    expect(await contribute(syntheticA)).toEqual({ error: expect.any(String) });
    const { rows } = await db.sql<{ id: string; owner_id: string; status: string; reason: string | null }>`
      select id, owner_id, status, reason from public.contributions order by owner_id`;
    expect(rows).toMatchObject([
      { owner_id: syntheticA, status: "excluded", reason: expect.stringContaining("opted out") },
      { owner_id: syntheticB, status: "eligible", reason: null },
    ]);

    clock.mockReturnValue(2000);
    const after = await collectiveCycle();
    expect(await snapshot(after.snapshot)).toMatchObject({ contribution_ids: [rows[1]!.id], contributor_count: 1 });
    expect(previousSnapshot.contribution_ids).toEqual(expect.arrayContaining(rows.map(({ id }) => id)));
    expect(await snapshot(before.snapshot)).toEqual(previousSnapshot);
  });

  it("requires two eligible contributors even when one has enough transitions", async () => {
    await setConsent(syntheticA, syntheticConsent, true);
    await addTrainingEpisodes(syntheticA, [
      episode(1, { stepCount: 34 }),
      episode(2, { stepCount: 34 }),
      episode(3, { stepCount: 34, success: false }),
    ]);
    expect(await contribute(syntheticA)).toMatchObject({ accepted: 3 });

    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    const single = await collectiveCycle({ evalPairs: 2 });
    expect(single).toMatchObject({ status: "insufficient_data", contributors: 1 });
    expect((await snapshot(single.snapshot)).manifest.transitions).toBe(102);
    expect((await db.sql`select id from public.policy_versions where scope = 'global'`).rows).toEqual([]);

    await setConsent(syntheticB, syntheticConsent, true);
    await addTrainingEpisodes(syntheticB, [episode(4, { stepCount: 34, success: false })]);
    expect(await contribute(syntheticB)).toMatchObject({ accepted: 1 });
    clock.mockReturnValue(2000);
    const pooled = await collectiveCycle({ evalPairs: 2 });
    expect(pooled).toMatchObject({ contributors: 2, versionId: expect.any(String) });
    expect((await snapshot(pooled.snapshot)).manifest.transitions).toBe(136);
  });
});
