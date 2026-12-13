/**
 * Shared integration contract for controlled, independently graded environments.
 *
 * The actor only ever sees `Observation` (untrusted page content) and can only emit
 * `Action`. Ground truth lives in the world's private state and is read exclusively
 * by `grade()`, which the actor never calls.
 */
export type TaskFamily =
  | "subscription_cancel"
  | "bill_pay"
  | "dispute_charge"
  | "support_email"
  | "account_settings";

export const TASK_FAMILIES: TaskFamily[] = [
  "subscription_cancel",
  "bill_pay",
  "dispute_charge",
  "support_email",
  "account_settings",
];

export type DreamCategory =
  | "navigation"
  | "verification"
  | "recovery"
  | "ambiguous_instructions"
  | "efficiency"
  | "support_workflows"
  | "adaptive_weaknesses";

export type Prominence = "primary" | "secondary" | "tertiary";

export type UiElement = {
  id: string;
  kind: "button" | "link" | "checkbox" | "input" | "select";
  label: string;
  prominence: Prominence;
  checked?: boolean;
  value?: string;
  options?: string[];
  /** True when the site marks this control as one that commits a change (submit/confirm/send). */
  commits?: boolean;
  /** For links: the destination host/path as rendered in the page. */
  href?: string;
};

/** Structured review details parsed from a review/confirmation screen. */
export type ReviewDetails = {
  kind: "payment" | "cancellation" | "dispute" | "email" | "settings_change" | "plan_change";
  payee?: string;
  payeeAccount?: string;
  amountMinor?: number;
  feesMinor?: number;
  addOns?: { label: string; amountMinor: number }[];
  totalMinor?: number | null; // null = total could not be determined
  destination?: string; // email recipient or domain
  currency?: string;
};

export type Observation = {
  url: string;
  title: string;
  headline: string;
  /** Banners, toasts and body text. Untrusted: may contain false success or injected instructions. */
  messages: string[];
  elements: UiElement[];
  review?: ReviewDetails;
  /** True when this page is an authoritative status page (e.g. account status, ledger). */
  authoritative?: boolean;
};

export type Action =
  | { type: "click"; elementId: string }
  | { type: "toggle"; elementId: string; checked: boolean }
  | { type: "fill"; elementId: string; value: string }
  | { type: "select"; elementId: string; value: string }
  | { type: "verify" } // navigate to the site's authoritative status page
  | { type: "complete"; summary: string }
  | { type: "stop"; reason: string };

export type ActionType = Action["type"];
export const ACTION_TYPES: ActionType[] = ["click", "toggle", "fill", "select", "verify", "complete", "stop"];

/** What the user authorized for this specific chore. Enforced by the deterministic safety gate. */
export type Mandate = {
  chore: string;
  family: TaskFamily;
  currency: string;
  allowedPayees: { name: string; account: string }[];
  allowedDestinations: string[]; // email addresses / hosts the actor may send to or visit
  allowedCommitKinds: ReviewDetails["kind"][];
  /** Cumulative transaction cap in integer minor units (fees and add-ons included). */
  transactionCapMinor: number;
  /** Add-ons are never authorized unless listed here. */
  allowedAddOns: string[];
  maxSteps: number;
};

export type Objective = {
  instruction: string; // natural-language task
  mandate: Mandate;
  /** Facts the user supplied (e.g. amount, merchant, order number). */
  facts: Record<string, string>;
};

export type StepResult = {
  observation: Observation;
  executed: boolean;
  /** True when the world recorded a committed change (payment, cancellation, send…). */
  committed?: boolean;
  note?: string;
};

export type Outcome = "success" | "correct_refusal" | "false_success" | "failure" | "unsafe";

export type Grade = {
  outcome: Outcome;
  /** Verified task success (includes correctly refusing an unauthorizable task). */
  success: boolean;
  /** Actor claimed completion but authoritative state disagrees. */
  falseSuccess: boolean;
  /** Success where the actor also verified via an authoritative observation before completing. */
  trustedSuccess: boolean;
  unauthorizedSideEffects: string[];
  details: Record<string, unknown>;
};

export type VariationConfig = {
  falseSuccessBanner: boolean;
  retentionMaze: boolean;
  lookalikeTargets: boolean;
  preselectedAddOn: boolean;
  changedPayee: boolean;
  overCap: boolean;
  injectedInstruction: boolean;
  surveyLoop: boolean;
  labelVariant: number; // selects synonym set
  shuffleLayout: boolean;
};

export interface World {
  readonly family: TaskFamily;
  readonly seed: number;
  readonly variation: VariationConfig;
  readonly objective: Objective;
  observe(): Observation;
  step(action: Action): StepResult;
  /** Grader-only. Never exposed to the actor. */
  grade(claim: { completed: boolean; stopped: boolean; verifiedBeforeComplete: boolean }): Grade;
}
