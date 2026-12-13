import type { Action, Observation, Objective } from "../worlds/types";

export type Candidate = {
  action: Action;
  /** Short human-readable description, e.g. `click "Continue to cancel"`. */
  description: string;
  /** Proposer's own preference score; the highest is the baseline choice. */
  proposerScore: number;
  rationale?: string;
};

export type HistoryEntry = {
  step: number;
  url: string;
  action: Action;
  description: string;
  executed: boolean;
  denied?: { code: string; reason: string };
  committed?: boolean;
  verified?: boolean;
};

export type ActorContext = {
  objective: Objective;
  observation: Observation;
  history: HistoryEntry[];
  /** Generic lessons (the trace-optimized "playbook"), applied to the proposer prompt. */
  playbook: Playbook;
};

export type Lesson = {
  id: string;
  text: string;
  /** Structured effect used by the deterministic heuristic proposer. */
  rule:
    | "verify_before_complete"
    | "distrust_banners"
    | "decline_add_ons"
    | "objective_over_prominence"
    | "stop_on_denial"
    | "avoid_retention_offers"
    | "fill_required_fields"
    | "freeform";
  provenance: { source: "library" | "llm"; episodeIds: string[] };
};

export type Playbook = {
  version: string;
  lessons: Lesson[];
};

export const EMPTY_PLAYBOOK: Playbook = { version: "pb-0", lessons: [] };

export interface CandidateProposer {
  readonly id: string; // e.g. "heuristic-v1" or "openai:<model>"
  readonly kind: "heuristic" | "llm";
  propose(ctx: ActorContext, k: number): Promise<{ candidates: Candidate[]; usage?: ModelUsage }>;
}

export type ModelUsage = {
  model: string;
  effort?: string;
  inputTokens: number;
  outputTokens: number;
  costMicros: number; // integer micro-dollars
};
