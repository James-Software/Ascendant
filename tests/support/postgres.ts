import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, vi } from "vitest";
import { sql } from "../../src/lib/db/client";

export const postgresTestsEnabled = process.env.CI === "true" || process.env.ASCENDANT_TEST_POSTGRES === "1";

export function useTestPostgres() {
  let admin: ReturnType<typeof postgres> | undefined;
  let created = false;
  const name = `ascendant_test_${randomUUID().replaceAll("-", "")}`;

  beforeAll(async () => {
    if (globalThis.__ascendantSql) throw new Error("Postgres tests must initialize before the application pool opens");
    const source = process.env.ASCENDANT_TEST_DATABASE_URL;
    const url = source ? URL.parse(source) : null;
    if (!url) throw new Error("Set ASCENDANT_TEST_DATABASE_URL to a local Postgres admin URL");
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) {
      throw new Error("Postgres tests require a loopback TCP URL without query parameters");
    }
    admin = postgres(url.toString(), { max: 1, onnotice: () => {}, connect_timeout: 5 });
    await admin`create database ${admin(name)} template template0`;
    created = true;
    url.pathname = `/${name}`;
    vi.stubEnv("DATABASE_URL", url.toString());
    vi.stubEnv("DATABASE_POOL_MAX", "4");

    const shim = readFileSync("supabase/local/00_auth_shim.sql", "utf8");
    await admin.begin(async (lock) => {
      await lock`select pg_advisory_xact_lock(1869361872)`;
      await sql().unsafe(shim);
    });
    const elevated = await sql()`
      select rolname from pg_catalog.pg_roles where rolname in ('anon', 'authenticated') and (rolsuper or rolbypassrls)`;
    if (elevated.length) throw new Error("Postgres test client roles must not bypass RLS");
    await sql().unsafe(`
      alter default privileges in schema public grant all on tables to anon, authenticated;
      alter default privileges in schema public grant all on sequences to anon, authenticated;
      alter default privileges in schema public grant all on functions to anon, authenticated;
    `);
    const dir = "supabase/migrations";
    for (const file of readdirSync(dir).filter((entry) => entry.endsWith(".sql")).sort()) {
      await sql().begin(async (tx) => {
        await tx.unsafe(readFileSync(`${dir}/${file}`, "utf8"));
      });
    }
  });

  afterAll(async () => {
    try {
      if (created && admin) {
        await globalThis.__ascendantSql?.end({ timeout: 2 });
        globalThis.__ascendantSql = undefined;
        vi.unstubAllEnvs();
        await admin`drop database ${admin(name)} with (force)`;
      }
    } finally {
      await admin?.end({ timeout: 2 });
    }
  });
}
