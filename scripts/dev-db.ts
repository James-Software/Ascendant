/**
 * LOCAL DEVELOPMENT DATABASE — a real PostgreSQL 18 server (embedded-postgres binaries)
 * on 127.0.0.1:54329 with data in ./.data/pg. Production uses Supabase Postgres via
 * DATABASE_URL; this exists so the full app, worker and RLS tests run offline.
 */
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import path from "node:path";

const dataDir = path.resolve(".data/pg");
const port = Number(process.env.LOCAL_PG_PORT ?? 54329);
const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: "postgres",
  password: process.env.LOCAL_PG_PASSWORD ?? "postgres",
  port,
  persistent: true,
  onLog: () => {},
});

const fresh = !existsSync(path.join(dataDir, "PG_VERSION"));
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase("ascendant");
console.log(`[dev-db] Local Postgres ready: postgres://postgres:***@127.0.0.1:${port}/ascendant (LOCAL DEVELOPMENT ONLY)`);

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
if (process.argv.includes("--once")) await shutdown();
