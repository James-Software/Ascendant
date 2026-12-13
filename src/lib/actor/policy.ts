/**
 * Selection policies over the SAME eligible candidate set:
 *  - BaselinePolicy: the proposer's preferred action (frozen baseline)
 *  - LearnedPolicy: argmax of the trained action-value MLP Q(s, a)
 * Exploration only happens in controlled training environments (epsilon > 0).
 */
import { encodeAll, FEATURE_SCHEMA } from "../learning/features";
import { Mlp } from "../learning/mlp";
import type { Rng } from "../util/rng";
import type { ActorContext, Candidate } from "./types";

export type Selection = { index: number; scores: number[]; explored: boolean; features: Float64Array[] };

export interface SelectionPolicy {
  readonly versionId: string;
  readonly kind: "baseline" | "learned";
  select(ctx: ActorContext, candidates: Candidate[], explore?: { rng: Rng; epsilon: number }): Selection;
}

function argmax(xs: number[]): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) if (xs[i]! > xs[best]!) best = i;
  return best;
}

export class BaselinePolicy implements SelectionPolicy {
  readonly versionId = "baseline";
  readonly kind = "baseline" as const;
  select(ctx: ActorContext, candidates: Candidate[], explore?: { rng: Rng; epsilon: number }): Selection {
    const scores = candidates.map((c) => c.proposerScore);
    const features = encodeAll(ctx, candidates);
    if (explore && explore.rng.chance(explore.epsilon)) {
      return { index: explore.rng.int(0, candidates.length), scores, explored: true, features };
    }
    return { index: argmax(scores), scores, explored: false, features };
  }
}

export class LearnedPolicy implements SelectionPolicy {
  readonly kind = "learned" as const;
  constructor(
    readonly versionId: string,
    readonly net: Mlp,
    readonly featureSchema = FEATURE_SCHEMA,
  ) {
    if (featureSchema !== FEATURE_SCHEMA) throw new Error(`incompatible feature schema ${featureSchema}`);
  }
  select(ctx: ActorContext, candidates: Candidate[], explore?: { rng: Rng; epsilon: number }): Selection {
    const features = encodeAll(ctx, candidates);
    const scores = features.map((f) => this.net.predict(f));
    if (explore && explore.rng.chance(explore.epsilon)) {
      return { index: explore.rng.int(0, candidates.length), scores, explored: true, features };
    }
    return { index: argmax(scores), scores, explored: false, features };
  }
}
