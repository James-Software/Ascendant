/**
 * Correlated, redacted tracing. Every run writes an Ascendant trace (persisted events)
 * and, when TRACEROOT_API_KEY is configured, real Traceroot spans for the run, each
 * model call, each policy decision, each gate decision and each tool step.
 * Page text, credentials, payment data and free-form user content never enter spans.
 */
import { getCurrentTraceId, observe, TraceRoot, updateCurrentSpan, usingAttributes } from "@traceroot-ai/traceroot";

let initialized = false;

export function traceRootEnabled(): boolean {
  return !!process.env.TRACEROOT_API_KEY && process.env.TRACEROOT_ENABLED !== "false";
}

function init() {
  if (initialized || !traceRootEnabled()) return;
  TraceRoot.initialize({ instrumentModules: {} });
  initialized = true;
}

/** Masks digit runs (account/card/order numbers) and emails in free text before it leaves the host. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\d{4,}/g, (m) => `${"•".repeat(Math.max(0, m.length - 2))}${m.slice(-2)}`)
    .slice(0, 200);
}

export type TraceHandle = {
  traceId: string | null;
  span: <T>(name: string, type: "tool" | "llm" | "span", attrs: Record<string, string | number | boolean>, fn: () => Promise<T>) => Promise<T>;
};

async function privateSpan<T>(name: string, type: "agent" | "tool" | "llm" | "span", fn: () => Promise<T>) {
  let failure: unknown;
  try {
    return await observe({ name, type, captureInput: false, captureOutput: false }, async () => {
      try {
        return await fn();
      } catch (error) {
        failure = error;
        throw new Error("Ascendence operation failed");
      }
    });
  } catch (error) {
    throw failure ?? error;
  }
}

export async function withRunTrace<T>(
  name: string,
  ids: { runId: string; userId: string; vmId?: string; notteSessionId?: string; policyVersion?: string },
  fn: (h: TraceHandle) => Promise<T>,
): Promise<{ result: T; traceId: string | null }> {
  init();
  if (!initialized) {
    const result = await fn({ traceId: null, span: (_n, _t, _a, f) => f() });
    return { result, traceId: null };
  }
  let traceId: string | null = null;
  const result = await usingAttributes({ sessionId: ids.runId, userId: ids.userId, tags: ["ascendant"], metadata: { run: ids.runId } }, () =>
    privateSpan(name, "agent", async () => {
      traceId = getCurrentTraceId() ?? null;
      updateCurrentSpan({
        attributes: {
          "ascendant.run_id": ids.runId,
          ...(ids.vmId ? { "smol.vm_id": ids.vmId } : {}),
          ...(ids.notteSessionId ? { "notte.session_id": ids.notteSessionId } : {}),
          ...(ids.policyVersion ? { "ascendant.policy_version": ids.policyVersion } : {}),
        },
      });
      return fn({
        traceId,
        span: (n, type, attrs, f) =>
          privateSpan(n, type, async () => {
            updateCurrentSpan({ attributes: attrs });
            return f();
          }),
      });
    }),
  ).finally(() => TraceRoot.flush());
  return { result, traceId };
}

/** Fetch the UI link for a trace id (ingest is batched, so retry briefly). */
export async function traceUrl(traceId: string): Promise<string | null> {
  if (!traceRootEnabled()) return null;
  const host = process.env.TRACEROOT_HOST_URL ?? "https://app.traceroot.ai";
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(`${host}/api/v1/public/traces/${encodeURIComponent(traceId)}`, {
        headers: { Authorization: `Bearer ${process.env.TRACEROOT_API_KEY}` },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const body = (await r.json()) as { trace_url?: string };
        return body.trace_url ?? null;
      }
    } catch {
      /* retry */
    }
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
  return null;
}
