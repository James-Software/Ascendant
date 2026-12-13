/**
 * Applies supabase/migrations/*.sql in order, tracking them in public._migrations.
 * The local auth shim is applied ONLY when ASCENDANT_LOCAL_DB=1 (never on Supabase,
 * which provides the real auth schema). For Supabase you can equally use `supabase db push`.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { loadEnv } from "./load-env";

loadEnv();
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");
const local = process.env.ASCENDANT_LOCAL_DB === "1";
const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  if (local) {
    await sql.unsafe(readFileSync("supabase/local/00_auth_shim.sql", "utf8"));
    console.log("[migrate] applied local auth shim (LOCAL DEVELOPMENT ONLY)");
  }
  await sql`create table if not exists public._migrations (name text primary key, applied_at timestamptz not null default now())`;
  await sql`alter table public._migrations enable row level security`;
  const done = new Set((await sql<{ name: string }[]>`select name from public._migrations`).map((r) => r.name));
  const dir = "supabase/migrations";
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    if (done.has(f)) continue;
    const body = readFileSync(path.join(dir, f), "utf8");
    if (!local && body.includes("-- @local-only")) continue;
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into public._migrations (name) values (${f})`;
    });
    console.log(`[migrate] applied ${f}`);
  }
  console.log("[migrate] up to date");
} finally {
  await sql.end();
}
