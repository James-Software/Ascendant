/**
 * Every internal page link in the app must resolve to a page that exists in src/app.
 * Catches a nav entry or link shipped before its page (a production 404).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "src");
const appDir = join(root, "app");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Route patterns from page files, with route groups removed: ["dreams", "[id]"]. */
const pages = walk(appDir)
  .filter(f => /[\\/]page\.(t|j)sx?$/.test(f))
  .map(f => relative(appDir, f).split(sep).slice(0, -1).filter(s => !/^\(.*\)$/.test(s)));

function resolves(path: string) {
  const segs = path.split("/").filter(Boolean);
  return pages.some(p => p.length === segs.length && p.every((s, i) => s.startsWith("[") || s === segs[i] || (segs[i]!.startsWith("${") && s.startsWith("["))));
}

/** Internal page paths written as href, path, redirect or router targets. */
function linkedPaths() {
  const found = new Map<string, string>();
  const re = /(?:href|path)\s*[=:]\s*\{?\s*["'`](\/[^"'`]*)|(?:redirect|router\.(?:push|replace))\(\s*["'`](\/[^"'`]*)/g;
  for (const file of walk(root).filter(f => /\.(t|j)sx?$/.test(f))) {
    for (const m of readFileSync(file, "utf8").matchAll(re)) {
      const raw = (m[1] ?? m[2])!;
      if (raw.startsWith("/api/") || raw.startsWith("//")) continue;
      // A template expression becomes one dynamic segment: /tasks/${id} -> /tasks/${}
      const path = raw.replace(/\$\{[^}]*\}?[^/?#]*/g, "${}").split(/[?#]/)[0]!.replace(/\/$/, "") || "/";
      found.set(path, relative(root, file));
    }
  }
  return found;
}

describe("internal links", () => {
  const links = linkedPaths();

  it("finds the main nav links", () => {
    for (const p of ["/", "/dreams", "/tasks", "/settings"]) expect(links.has(p), p).toBe(true);
  });

  it.each([...linkedPaths()].map(([path, file]) => [path, file]))("%s (linked from %s) has a page", path => {
    expect(resolves(path), `${path} has no page.tsx under src/app`).toBe(true);
  });
});
