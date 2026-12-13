import { describe, expect, it } from "vitest";
import { resolveAppOrigin, safeNextPath } from "@/lib/auth/origin";

function makeHeaders(map: Record<string, string>) {
  const lower = Object.fromEntries(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => lower[name.toLowerCase()] ?? null };
}

describe("resolveAppOrigin", () => {
  it("prefers explicit NEXT_PUBLIC_SITE_URL over headers and Vercel env vars", () => {
    const origin = resolveAppOrigin(
      makeHeaders({ "x-forwarded-host": "evil.example.com", "x-forwarded-proto": "https" }),
      {
        NODE_ENV: "production",
        NEXT_PUBLIC_SITE_URL: "https://ascendence.app/some-path",
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "ascendence.vercel.app",
      },
    );
    expect(origin).toBe("https://ascendence.app");
  });

  it("uses VERCEL_PROJECT_PRODUCTION_URL in production and ignores spoofed forwarded host", () => {
    const origin = resolveAppOrigin(
      makeHeaders({ "x-forwarded-host": "attacker.example.com", "x-forwarded-proto": "https" }),
      {
        NODE_ENV: "production",
        VERCEL: "1",
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "ascendence.vercel.app",
        VERCEL_URL: "ascendence-abc123.vercel.app",
      },
    );
    expect(origin).toBe("https://ascendence.vercel.app");
  });

  it("uses matching Vercel preview or branch host when forwarded host is trusted", () => {
    const origin = resolveAppOrigin(
      makeHeaders({ "x-forwarded-host": "ascendence-git-feat.vercel.app" }),
      {
        NODE_ENV: "production",
        VERCEL: "1",
        VERCEL_ENV: "preview",
        VERCEL_PROJECT_PRODUCTION_URL: "ascendence.vercel.app",
        VERCEL_BRANCH_URL: "ascendence-git-feat.vercel.app",
        VERCEL_URL: "ascendence-abc123.vercel.app",
      },
    );
    expect(origin).toBe("https://ascendence-git-feat.vercel.app");
  });

  it("falls back to VERCEL_URL on preview when no headers match", () => {
    const origin = resolveAppOrigin(undefined, {
      NODE_ENV: "production",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_URL: "ascendence-abc123.vercel.app",
    });
    expect(origin).toBe("https://ascendence-abc123.vercel.app");
  });

  it("uses request headers for local development", () => {
    const origin = resolveAppOrigin(
      makeHeaders({ host: "localhost:3000" }),
      { NODE_ENV: "development" },
    );
    expect(origin).toBe("http://localhost:3000");
  });
});

describe("safeNextPath", () => {
  it("keeps relative in-app paths", () => {
    expect(safeNextPath("/dreams?tab=history#top")).toBe("/dreams?tab=history#top");
    expect(safeNextPath("/")).toBe("/");
  });

  it("rejects protocol-relative and external open-redirect payloads", () => {
    expect(safeNextPath("//evil.example.com")).toBe("/");
    expect(safeNextPath("https://evil.example.com/pwn")).toBe("/");
    expect(safeNextPath("/\\evil.example.com")).toBe("/");
    expect(safeNextPath("")).toBe("/");
    expect(safeNextPath(null)).toBe("/");
  });
});
