import { existsSync, readFileSync } from "node:fs";

/** Minimal .env loader for scripts and the worker (Next.js loads env files itself). */
export function loadEnv(files = [".env.local", ".env"]) {
  for (const f of files) {
    if (!existsSync(f)) continue;
    for (const line of readFileSync(f, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, k, raw] = m;
      if (process.env[k!] !== undefined) continue;
      process.env[k!] = raw!.replace(/^["']|["']$/g, "");
    }
  }
}
