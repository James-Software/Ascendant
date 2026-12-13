type HeaderReader = { get(name: string): string | null };

function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim().toLowerCase();
  if (!first) return null;
  const stripped = first.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!stripped || /[\s\\/@]/.test(stripped)) return null;
  try {
    const parsed = new URL(`https://${stripped}`);
    if (parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) return null;
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

function normalizeOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function isLocalHost(host: string): boolean {
  const hostname = host.replace(/^\[|\]$/g, "").split(":")[0]?.toLowerCase();
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
}

/**
 * Resolves the canonical public origin for auth redirects (such as Supabase email confirmation).
 *
 * Priority:
 *  1. Explicit NEXT_PUBLIC_SITE_URL or SITE_URL (immune to host-header spoofing; best for custom domains).
 *  2. Vercel deployment hostnames (allows matching x-forwarded-host against Vercel's own env vars,
 *     otherwise prefers VERCEL_PROJECT_PRODUCTION_URL in production and VERCEL_URL on previews).
 *  3. Request headers in local/self-hosted environments, falling back to http://localhost:3000.
 */
export function resolveAppOrigin(headers?: HeaderReader, env: NodeJS.ProcessEnv = process.env): string {
  const explicit = normalizeOrigin(env.NEXT_PUBLIC_SITE_URL) ?? normalizeOrigin(env.SITE_URL);
  if (explicit) return explicit;

  const prodHost = normalizeHost(env.VERCEL_PROJECT_PRODUCTION_URL);
  const branchHost = normalizeHost(env.VERCEL_BRANCH_URL);
  const deployHost = normalizeHost(env.VERCEL_URL);
  const vercelHosts = new Set([prodHost, branchHost, deployHost].filter((h): h is string => Boolean(h)));

  const forwardedHost = normalizeHost(headers?.get("x-forwarded-host")) ?? normalizeHost(headers?.get("host"));

  if (env.VERCEL === "1" || vercelHosts.size > 0) {
    if (forwardedHost && vercelHosts.has(forwardedHost)) return `https://${forwardedHost}`;
    if (env.VERCEL_ENV === "production" && prodHost) return `https://${prodHost}`;
    if (deployHost) return `https://${deployHost}`;
    if (prodHost) return `https://${prodHost}`;
  }

  if (forwardedHost) {
    const forwardedProto = headers?.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
    const proto = forwardedProto === "http" || forwardedProto === "https"
      ? forwardedProto
      : isLocalHost(forwardedHost) ? "http" : "https";
    return `${proto}://${forwardedHost}`;
  }

  return "http://localhost:3000";
}

/**
 * Validates an internal redirect target to prevent open redirects.
 */
export function safeNextPath(raw: string | null | undefined, fallback = "/"): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  try {
    const parsed = new URL(raw, "https://ascendence.invalid");
    if (parsed.origin !== "https://ascendence.invalid") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
