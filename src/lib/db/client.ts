import postgres from "postgres";

/**
 * Postgres access. One code path for Supabase (DATABASE_URL = Supabase pooler string)
 * and local development (embedded Postgres).
 *
 * - `asUser(uid, fn)` runs inside a transaction as the `authenticated` role with
 *   Supabase-compatible JWT claims so RLS is enforced by Postgres itself.
 * - `asService(fn)` is for trusted server/worker code only (never reachable from the client).
 */
export type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;

declare global {
  var __ascendantSql: Sql | undefined;
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not configured");
  return url;
}

export function sql(): Sql {
  if (!globalThis.__ascendantSql) {
    globalThis.__ascendantSql = postgres(databaseUrl(), {
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false, // compatible with Supabase transaction pooler
      transform: { undefined: null },
      onnotice: () => {},
    });
  }
  return globalThis.__ascendantSql;
}

export async function asUser<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("invalid user id");
  const claims = JSON.stringify({ sub: userId, role: "authenticated" });
  return sql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true), set_config('role', 'authenticated', true)`;
    return fn(tx);
  }) as Promise<T>;
}

export async function asService<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql().begin(fn) as Promise<T>;
}
