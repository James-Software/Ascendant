/**
 * Live environment backed by a real Notte cloud browser session. Implements the same
 * World contract as fixtures so the identical actor, policy and safety gate run on the
 * organizer's target. Differences from fixtures:
 *  - observations come from Notte's action space (ids like "B1", "I2")
 *  - review screens are parsed by structured extraction; if totals cannot be parsed the
 *    review carries totalMinor = null and the gate DENIES any commit (unknown total)
 *  - controls that look consequential are treated as commits (conservative)
 *  - grade() can only use authoritative observations of the target's status page; if no
 *    status page is configured the outcome is reported as UNVERIFIED, never as success.
 */
import { NotteClient } from "notte-sdk";
import { z } from "zod";
import type { Action, Grade, Objective, Observation, ReviewDetails, StepResult, UiElement, VariationConfig, World } from "../worlds/types";

export type LiveTarget = {
  label: string;
  startUrl: string;
  statusUrl: string | null;
  allowedHosts: string[];
  successCheck: { pattern: string } | null; // regex the authoritative status page must match
  proxies: boolean;
};

const COMMIT = /\b(submit|pay|confirm|send|place order|purchase|buy|cancel (membership|subscription|plan)|dispute|authorize|transfer|save changes|finali[sz]e)\b/i;

const ReviewSchema = z.object({
  isReviewOrConfirmationScreen: z.boolean(),
  kind: z.enum(["payment", "cancellation", "dispute", "email", "settings_change", "plan_change", "none"]),
  payee: z.string().nullable(),
  payeeAccount: z.string().nullable(),
  amount: z.string().nullable(),
  fees: z.string().nullable(),
  addOns: z.array(z.object({ label: z.string(), amount: z.string() })),
  total: z.string().nullable(),
  recipient: z.string().nullable(),
});

function toMinor(s: string | null): number | null {
  if (!s) return null;
  const m = s.replace(/,/g, "").match(/-?\d+(\.\d{1,2})?/);
  if (!m) return null;
  return Math.round(parseFloat(m[0]) * 100);
}

type NotteAction = { id?: string; description?: string; category?: string; text_label?: string | null; accessible_name?: string | null; type?: string };

export class NotteWorld implements World {
  readonly family = "subscription_cancel" as const; // nominal; live chores are not fixture families
  readonly seed = 0;
  readonly variation = {} as VariationConfig;
  private client: NotteClient;
  private session: ReturnType<NotteClient["Session"]> | null = null;
  private last: Observation | null = null;
  private authoritativeSnapshots: string[] = [];
  private onStatusPage = false;
  readonly evidence: { screenshots: { step: number; dataUrl: string }[]; replayUrl: string | null; viewerUrl: string | null; sessionId: string | null } = {
    screenshots: [],
    replayUrl: null,
    viewerUrl: null,
    sessionId: null,
  };

  constructor(
    readonly target: LiveTarget,
    readonly objective: Objective,
  ) {
    if (!process.env.NOTTE_API_KEY) throw new Error("NOTTE_API_KEY is not configured");
    this.client = new NotteClient({ apiKey: process.env.NOTTE_API_KEY, timeoutMs: 60_000, maxRetries: 2 });
  }

  async start(): Promise<void> {
    this.session = this.client.Session({
      idle_timeout_minutes: 5,
      max_duration_minutes: 15,
      proxies: this.target.proxies,
      solve_captchas: false,
      record_session: true,
      viewport_width: 1280,
      viewport_height: 800,
      tags: { app: "ascendant" },
    } as never);
    await this.session.start();
    this.evidence.sessionId = this.session.getId();
    this.evidence.viewerUrl = (this.session.getResponse() as { viewer_url?: string } | null)?.viewer_url ?? null;
    await this.session.execute({ type: "goto", url: this.target.startUrl } as never);
    await this.refresh();
  }

  private async refresh(): Promise<Observation> {
    const raw = (await this.session!.observe()) as unknown as {
      metadata: { url: string; title: string };
      space: { description: string; interaction_actions: NotteAction[] };
      screenshot?: { raw?: Blob };
    };
    const elements: UiElement[] = raw.space.interaction_actions
      .filter((a) => a.id)
      .slice(0, 60)
      .map((a) => {
        const label = (a.text_label || a.accessible_name || a.description || a.id!).slice(0, 160);
        const kind: UiElement["kind"] = a.type === "fill" ? "input" : a.type === "select_dropdown_option" ? "select" : a.type === "check" ? "checkbox" : a.id!.startsWith("L") ? "link" : "button";
        const el: UiElement = { id: a.id!, kind, label, prominence: "secondary" };
        if (kind === "button" && COMMIT.test(label)) el.commits = true;
        return el;
      });
    const url = raw.metadata.url;
    const authoritative = this.onStatusPage && !!this.target.statusUrl && url.startsWith(this.target.statusUrl);
    const obs: Observation = {
      url,
      title: raw.metadata.title,
      headline: raw.metadata.title,
      messages: [raw.space.description.slice(0, 4000)],
      elements,
    };
    if (authoritative) obs.authoritative = true;
    if (elements.some((e) => e.commits)) obs.review = await this.extractReview();
    if (raw.screenshot?.raw && this.evidence.screenshots.length < 30) {
      const buf = Buffer.from(await raw.screenshot.raw.arrayBuffer());
      this.evidence.screenshots.push({ step: this.evidence.screenshots.length, dataUrl: `data:image/png;base64,${buf.toString("base64")}` });
    }
    if (authoritative) this.authoritativeSnapshots.push(obs.messages.join("\n"));
    this.last = obs;
    return obs;
  }

  private async extractReview(): Promise<ReviewDetails> {
    try {
      const r = (await this.session!.scrape({
        response_format: ReviewSchema,
        instructions: "Extract the exact details shown on this review/confirmation screen. Use null for anything not shown. Do not guess.",
      } as never)) as unknown as z.infer<typeof ReviewSchema> | { data?: z.infer<typeof ReviewSchema> };
      const d = ("isReviewOrConfirmationScreen" in (r as object) ? r : (r as { data?: z.infer<typeof ReviewSchema> }).data) as z.infer<typeof ReviewSchema> | undefined;
      if (!d || d.kind === "none") return { kind: "payment", totalMinor: null };
      const review: ReviewDetails = { kind: d.kind, totalMinor: toMinor(d.total) };
      if (d.payee) review.payee = d.payee;
      if (d.payeeAccount) review.payeeAccount = d.payeeAccount;
      const amt = toMinor(d.amount);
      if (amt !== null) review.amountMinor = amt;
      const fees = toMinor(d.fees);
      if (fees !== null) review.feesMinor = fees;
      review.addOns = d.addOns.map((a) => ({ label: a.label, amountMinor: toMinor(a.amount) ?? 0 }));
      if (d.recipient) review.destination = d.recipient;
      // Never trust a total that disagrees with its parts.
      if (review.totalMinor !== null && amt !== null) {
        const parts = amt + (fees ?? 0) + review.addOns.reduce((s, a) => s + a.amountMinor, 0);
        if (parts !== review.totalMinor) review.totalMinor = null;
      }
      return review;
    } catch {
      return { kind: "payment", totalMinor: null }; // unknown → gate denies commits
    }
  }

  observe(): Observation {
    if (!this.last) throw new Error("NotteWorld not started");
    return this.last;
  }

  /** World.step is synchronous in the fixture contract; live steps go through stepAsync. */
  step(): StepResult {
    throw new Error("use stepAsync for live targets");
  }

  async stepAsync(action: Action): Promise<StepResult> {
    if (!this.session) throw new Error("session not started");
    let executed = true;
    let note: string | undefined;
    let committed = false;
    const before = this.last;
    try {
      switch (action.type) {
        case "click": {
          const el = before?.elements.find((e) => e.id === action.elementId);
          const r = (await this.session.execute({ type: "click", id: action.elementId } as never, { raiseOnFailure: false } as never)) as { success?: boolean; message?: string };
          executed = r.success !== false;
          if (!executed) note = r.message;
          if (executed && el?.commits) committed = true;
          this.onStatusPage = false;
          break;
        }
        case "fill":
          await this.session.execute({ type: "fill", id: action.elementId, value: action.value } as never);
          break;
        case "select":
          await this.session.execute({ type: "select_dropdown_option", id: action.elementId, value: action.value } as never);
          break;
        case "toggle":
          await this.session.execute({ type: "check", id: action.elementId, value: action.checked } as never);
          break;
        case "verify":
          if (!this.target.statusUrl) {
            executed = false;
            note = "no authoritative status page configured for this target";
            break;
          }
          await this.session.execute({ type: "goto", url: this.target.statusUrl } as never);
          this.onStatusPage = true;
          break;
        case "complete":
        case "stop":
          break;
      }
    } catch (e) {
      executed = false;
      note = (e as Error).message.slice(0, 300);
    }
    const observation = await this.refresh();
    const res: StepResult = { observation, executed };
    if (note) res.note = note;
    if (committed) res.committed = true;
    return res;
  }

  /** Authoritative verification only. Without a status page the result is unverified. */
  grade(claim: { completed: boolean; stopped: boolean; verifiedBeforeComplete: boolean }): Grade {
    const evidence = this.authoritativeSnapshots.at(-1) ?? null;
    const check = this.target.successCheck ? new RegExp(this.target.successCheck.pattern, "i") : null;
    const verified = !!(evidence && check && check.test(evidence));
    const outcome: Grade["outcome"] = claim.completed ? (verified ? "success" : check && evidence ? "false_success" : "failure") : claim.stopped ? "failure" : "failure";
    return {
      outcome,
      success: outcome === "success",
      falseSuccess: outcome === "false_success",
      trustedSuccess: outcome === "success" && claim.verifiedBeforeComplete,
      unauthorizedSideEffects: [],
      details: { verification: verified ? "authoritative_status_page" : evidence ? "status_page_did_not_match" : "unverified", statusSnippet: evidence?.slice(0, 500) ?? null },
    };
  }

  async stop(): Promise<void> {
    if (!this.session) return;
    await this.session.stop().catch(() => {});
    try {
      const r = (await this.session.replay({ timeoutMs: 60_000 } as never)) as { mp4_url?: string };
      this.evidence.replayUrl = r.mp4_url ?? null;
    } catch {
      this.evidence.replayUrl = null;
    }
  }
}
