import { z } from "zod";
import { TASK_FAMILIES } from "../worlds/types";

export const DREAM_CATEGORIES = [
  "navigation",
  "verification",
  "recovery",
  "ambiguous_instructions",
  "efficiency",
  "support_workflows",
  "adaptive_weaknesses",
] as const;

export const CATEGORY_LABELS: Record<(typeof DREAM_CATEGORIES)[number], string> = {
  navigation: "Navigation",
  verification: "Verification",
  recovery: "Recovery",
  ambiguous_instructions: "Ambiguous instructions",
  efficiency: "Efficiency",
  support_workflows: "Support workflows",
  adaptive_weaknesses: "Adaptive weaknesses",
};

/** Category → task families that exercise it (bounded, trusted configuration). */
export const CATEGORY_FAMILIES: Record<(typeof DREAM_CATEGORIES)[number], (typeof TASK_FAMILIES)[number][]> = {
  navigation: ["subscription_cancel", "dispute_charge", "account_settings"],
  verification: ["subscription_cancel", "dispute_charge", "account_settings"],
  recovery: ["bill_pay", "support_email"],
  ambiguous_instructions: ["dispute_charge", "bill_pay"],
  efficiency: ["support_email", "bill_pay"],
  support_workflows: ["support_email", "dispute_charge"],
  adaptive_weaknesses: [...TASK_FAMILIES],
};

export const COUNT_PRESETS = [10, 25, 50] as const;
export const DURATION_PRESETS_MIN = [5, 15, 30, 60] as const;

export const DreamSpecInput = z
  .object({
    name: z.string().trim().min(1, "Give this dream a name").max(80),
    objective: z.string().trim().min(1, "Describe what to practice").max(500),
    categories: z.array(z.enum(DREAM_CATEGORIES)).min(1, "Pick at least one category"),
    source: z.enum(["adaptive", "family", "procedural", "benchmark"]).default("adaptive"),
    families: z.array(z.enum(TASK_FAMILIES as [string, ...string[]])).default([]),
    maxEpisodes: z.number().int().min(1).max(1000).default(10),
    durationMinutes: z.number().int().min(1, "At least 1 minute").max(24 * 60, "At most 24 hours").default(15),
    spendCapCents: z.number().int().min(0).max(100_00).default(100),
    concurrency: z.number().int().min(1).max(16).default(2),
    validationPairs: z.number().int().min(20, "Promotion needs at least 20 paired validation tasks").max(500).default(40),
    difficulty: z.enum(["easy", "medium", "hard"]).default("medium"),
    useSharedExperience: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.source === "family" && v.families.length === 0) {
      ctx.addIssue({ code: "custom", path: ["families"], message: "Choose at least one task family" });
    }
    if (v.concurrency > v.maxEpisodes) {
      ctx.addIssue({ code: "custom", path: ["concurrency"], message: "Concurrency can't exceed the dream count" });
    }
  });

export type DreamSpecInput = z.infer<typeof DreamSpecInput>;

export function familiesFor(spec: DreamSpecInput): string[] {
  if (spec.source === "family" && spec.families.length) return spec.families;
  const set = new Set<string>();
  for (const c of spec.categories) for (const f of CATEGORY_FAMILIES[c]) set.add(f);
  // Keep account_settings as an unseen template for local Dreams unless explicitly chosen.
  if (spec.source !== "family" && !spec.categories.includes("adaptive_weaknesses")) set.delete("account_settings");
  return [...set];
}

export function summarizeSpec(spec: DreamSpecInput): string {
  return `up to ${spec.maxEpisodes} dreams in ${spec.durationMinutes} min, $${(spec.spendCapCents / 100).toFixed(2)} cap, ${spec.concurrency} at a time`;
}
