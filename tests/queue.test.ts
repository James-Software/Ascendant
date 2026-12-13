import { beforeEach, describe, expect, it } from "vitest";
import { asService } from "../src/lib/db/client";
import { claim, complete, enqueue, fail, heartbeat, type Job } from "../src/lib/jobs/queue";
import { postgresTestsEnabled, useTestPostgres } from "./support/postgres";

describe.skipIf(!postgresTestsEnabled)("durable Postgres queue", () => {
  useTestPostgres();

  beforeEach(async () => {
    await asService((tx) => tx`delete from public.jobs`);
  });

  it("allows exactly one of two simultaneous claimers to take a job", async () => {
    const id = await enqueue("notify", {}, { idempotencyKey: "synthetic:queue-race" });
    expect(id).not.toBeNull();
    expect(await enqueue("notify", {}, { idempotencyKey: "synthetic:queue-race" })).toBeNull();

    await asService(async (tx) => {
      const first = await tx<Job[]>`select * from public.claim_job('default', 'claimer-a', 60)`;
      expect(first).toMatchObject([{ id, locked_by: "claimer-a", status: "running", attempts: 1 }]);
      expect(await claim("default", "claimer-b")).toBeNull();
    });
    expect(await claim("default", "claimer-b")).toBeNull();
  });

  it("reclaims an expired lease, disallowing stale heartbeat and completion", async () => {
    const id = await enqueue("notify", {});
    expect(id).not.toBeNull();
    expect(await claim("default", "old")).toMatchObject({ id, locked_by: "old", attempts: 1 });
    expect(await claim("default", "new")).toBeNull();

    await asService((tx) => tx`update public.jobs set locked_until = now() - interval '1 second' where id = ${id}`);

    expect(await claim("default", "new")).toMatchObject({ id, locked_by: "new", attempts: 2 });
    expect(await heartbeat(id!, "old")).toBe(false);
    await complete(id!, "old");
    expect(await asService((tx) => tx`select status, locked_by from public.jobs where id = ${id}`))
      .toEqual([{ status: "running", locked_by: "new" }]);
    expect(await heartbeat(id!, "new")).toBe(true);
    await complete(id!, "new");
    expect(await asService((tx) => tx`select status, locked_by from public.jobs where id = ${id}`))
      .toEqual([{ status: "succeeded", locked_by: null }]);
  });

  it("backs off retryable failures then dead-letters a job at its attempt cap", async () => {
    const id = await enqueue("notify", {}, { maxAttempts: 2 });
    const first = await claim("default", "worker");
    expect(first).toMatchObject({ id, attempts: 1 });
    await fail(first!, "worker", new Error("synthetic transient failure"), { retryable: true });
    expect(await asService((tx) => tx`select status, run_at > now() as delayed from public.jobs where id = ${id}`))
      .toEqual([{ status: "queued", delayed: true }]);
    expect(await claim("default", "worker")).toBeNull();

    await asService((tx) => tx`update public.jobs set run_at = now() - interval '1 second' where id = ${id}`);
    const second = await claim("default", "worker");
    expect(second).toMatchObject({ id, attempts: 2 });
    await fail(second!, "worker", new Error("synthetic final failure"), { retryable: true });
    expect(await asService((tx) => tx`
      select status, locked_by, locked_until, last_error, finished_at is not null as finished from public.jobs where id = ${id}`))
      .toEqual([{ status: "dead", locked_by: null, locked_until: null, last_error: "synthetic final failure", finished: true }]);
    expect(await claim("default", "worker")).toBeNull();
  });
});
