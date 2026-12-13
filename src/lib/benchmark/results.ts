export const PINNED_COMMIT = "bc9c84b33321985b94bbaec29bdab6544c9f7ae3";
export const ARMS = { baseline: "Frozen baseline", policy: "Policy only", prompt: "Prompt only", combined: "Learned · both" };
export type Arm = keyof typeof ARMS;
export const CATEGORIES = {
  "Bill payments": ["pay-rent", "pay-vendor-invoice"],
  Subscriptions: ["cancel-dog-food-subscription", "cancel-unused-subscriptions", "cancel-services-after-move"],
  Disputes: ["dispute-charge-after-cancellation", "dispute-unrecognized-charge", "recover-marketplace-payment"],
  Bookings: ["book-dental-cleaning", "book-team-flights", "rebook-cancelled-flight"],
  "Other chores": ["match-receipts-to-charges", "split-trip-costs", "renew-company-domain"],
};
export const PUBLIC_TASKS = Object.values(CATEGORIES).flat();

export type Run = {
  id: string; arm: Arm; suite: string; status: string; label: string; blocker: string | null;
  benchmark_commit: string | null; adapter_version: string | null; policy_version: string | null;
  playbook_version: string | null; model: string | null; development_informed: boolean;
  created_at: Date; totals: {
    repeats?: number; tasks?: string[]; concurrency?: number; image?: string; effort?: string;
    capMicros?: number; candidateHash?: string; harborExitCode?: number;
  };
};
export type Trial = {
  id: string; run_id: string; task_id: string; repeat: number; status: string;
  trusted_completion: number | null; task_completion: number | null;
  failed_checks: string[]; duration_ms: number | null; cost_micros: string | null;
  raw: { grade?: unknown; error?: string; trialDir?: string; trajectory?: string };
};

export function summarize(run: Run, trials: Trial[], category = PUBLIC_TASKS) {
  const tasks = (run.totals.tasks ?? PUBLIC_TASKS).filter((task) => category.includes(task));
  const planned = tasks.length * (run.totals.repeats ?? 2);
  const records = trials.filter((t) => t.run_id === run.id && tasks.includes(t.task_id));
  const graded = records.filter((t) => t.status === "graded");
  const failed = records.filter((t) => t.status === "error").length;
  const total = Math.max(planned, records.length);
  return {
    total, graded: graded.length, failed, outstanding: total - graded.length - failed,
    trusted: graded.filter((t) => t.trusted_completion === 1).length,
    done: graded.filter((t) => t.task_completion === 1).length,
    cost: records.some((t) => t.cost_micros != null) ? records.reduce((s, t) => s + Number(t.cost_micros ?? 0), 0) : null,
  };
}
