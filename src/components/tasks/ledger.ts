/**
 * Pure receipt and spending-ledger math for the Tasks UI. No DB or React imports.
 *
 * Storage semantics mirrored from `supabase/migrations/20261213100000_init.sql` and
 * `src/lib/live/run-task.ts`:
 * - `usage_ledger.kind = 'transaction'` amounts are integer minor units of `detail.currency`;
 *   `inference` and `compute` amounts are integer USD micros. Kinds are never summed together.
 * - A row's exposure is `max(reserved, settled)` when status is reserved, settled or uncertain;
 *   released rows hold no exposure. This is the formula `reserveTransaction` enforces caps with,
 *   and it counts a settled reservation once.
 * - `tasks.reserved_minor` / `tasks.settled_minor` duplicate the ledger; they are compared for
 *   drift but never added to ledger totals.
 * - On a successful run, settled is written as equal to the reservation; it is not reconciled
 *   with the payment provider. Unsuccessful or interrupted runs leave rows `uncertain`.
 */

export type LedgerKind = "transaction" | "inference" | "compute";
export type LedgerStatus = "reserved" | "settled" | "released" | "uncertain";
export type TargetKind = "dev_fixture" | "organizer_target" | "benchmark";
export type IntLike = number | string | bigint | null | undefined;

export type LedgerRow = {
  id: string;
  kind: string;
  ref_type?: string | null;
  ref_id?: string | null;
  reserved: IntLike;
  settled: IntLike;
  status: string;
  detail?: { currency?: unknown } | null;
  created_at: string | Date;
};

export const ACCOUNT_CAP_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;
const STATUSES: readonly LedgerStatus[] = ["reserved", "settled", "released", "uncertain"];
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** Parse an integer amount (Postgres bigint arrives as a string). Returns null when not a safe integer. */
export function toMinor(value: IntLike): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  let big: bigint;
  if (typeof value === "bigint") big = value;
  else {
    const s = value.trim();
    if (!/^-?\d+$/.test(s)) return null;
    big = BigInt(s);
  }
  if (big > MAX_SAFE || big < -MAX_SAFE) return null;
  return Number(big);
}

function safeSum(total: bigint): number {
  if (total > MAX_SAFE || total < -MAX_SAFE) throw new RangeError("ledger total exceeds the safe integer range");
  return Number(total);
}

function rowCurrency(row: LedgerRow): string | null {
  const c = row.detail?.currency;
  return typeof c === "string" && c.trim() ? c.trim().toUpperCase() : null;
}

function rowTime(row: LedgerRow): number {
  return row.created_at instanceof Date ? row.created_at.getTime() : Date.parse(row.created_at);
}

export type LedgerSummary = {
  kind: LedgerKind;
  unit: "minor" | "micros";
  /** Currency the totals are in (transactions only; inference/compute are USD micros). */
  currency: string | null;
  /** Open reservations (status reserved). */
  pending: number;
  /** Settled column of settled rows. */
  settled: number;
  /** max(reserved, settled) of settled rows; what the cap counts. */
  settledExposure: number;
  /** max(reserved, settled) of uncertain rows: may or may not have been charged. */
  uncertain: number;
  /** Reserved column of released rows; informational, no exposure. */
  released: number;
  /** pending + settledExposure + uncertain. */
  exposure: number;
  rows: { pending: number; settled: number; uncertain: number; released: number };
  invalid: { id: string; reason: string }[];
  /** Transaction exposure in other currencies (or "unknown"), excluded from the totals above. */
  otherCurrencies: { currency: string; exposure: number }[];
  /** False when some rows could not be read or were in another currency. */
  complete: boolean;
};

export type SummarizeOptions = {
  kind: LedgerKind;
  /** Transactions only: restrict totals to this currency. Omit to sum every currency (mirrors DB cap enforcement). */
  currency?: string;
  /** Only rows with created_at strictly after this instant. */
  since?: Date;
};

export function summarizeLedger(rows: readonly LedgerRow[], opts: SummarizeOptions): LedgerSummary {
  const want = opts.currency?.trim().toUpperCase() ?? null;
  const since = opts.since?.getTime();
  const acc = { pending: 0n, settled: 0n, settledExposure: 0n, uncertain: 0n, released: 0n };
  const counts = { pending: 0, settled: 0, uncertain: 0, released: 0 };
  const invalid: LedgerSummary["invalid"] = [];
  const other = new Map<string, bigint>();

  for (const row of rows) {
    if (row.kind !== opts.kind) continue;
    const t = rowTime(row);
    if (since !== undefined) {
      if (Number.isNaN(t)) {
        invalid.push({ id: row.id, reason: "unreadable created_at" });
        continue;
      }
      if (t <= since) continue;
    }
    if (!STATUSES.includes(row.status as LedgerStatus)) {
      invalid.push({ id: row.id, reason: `unknown status "${row.status}"` });
      continue;
    }
    const reserved = toMinor(row.reserved);
    const settled = toMinor(row.settled);
    if (reserved === null || settled === null || reserved < 0 || settled < 0) {
      invalid.push({ id: row.id, reason: "amount is not a non-negative safe integer" });
      continue;
    }
    const status = row.status as LedgerStatus;
    const exposure = BigInt(Math.max(reserved, settled));
    if (opts.kind === "transaction" && want !== null) {
      const cur = rowCurrency(row) ?? "unknown";
      if (cur !== want) {
        if (status !== "released") other.set(cur, (other.get(cur) ?? 0n) + exposure);
        continue;
      }
    }
    if (status === "reserved") {
      acc.pending += exposure;
      counts.pending++;
    } else if (status === "settled") {
      acc.settled += BigInt(settled);
      acc.settledExposure += exposure;
      counts.settled++;
    } else if (status === "uncertain") {
      acc.uncertain += exposure;
      counts.uncertain++;
    } else {
      acc.released += BigInt(reserved);
      counts.released++;
    }
  }

  const otherCurrencies = [...other.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, exposure]) => ({ currency, exposure: safeSum(exposure) }));
  return {
    kind: opts.kind,
    unit: opts.kind === "transaction" ? "minor" : "micros",
    currency: opts.kind === "transaction" ? want : "USD",
    pending: safeSum(acc.pending),
    settled: safeSum(acc.settled),
    settledExposure: safeSum(acc.settledExposure),
    uncertain: safeSum(acc.uncertain),
    released: safeSum(acc.released),
    exposure: safeSum(acc.pending + acc.settledExposure + acc.uncertain),
    rows: counts,
    invalid,
    otherCurrencies,
    complete: invalid.length === 0 && otherCurrencies.length === 0,
  };
}

export type CapView = {
  capMinor: number;
  exposure: number;
  remaining: number;
  overBy: number;
  windowStart: Date;
  summary: LedgerSummary;
  /** Currencies seen in the window; the DB sums all of them against one cap. */
  currencies: string[];
};

/**
 * Account-level transaction cap as `reserveTransaction` enforces it: every transaction row in the
 * last 30 days, all currencies, max(reserved, settled) for reserved/settled/uncertain rows.
 */
export function accountCapView(rows: readonly LedgerRow[], capMinor: IntLike, now: Date): CapView {
  const cap = toMinor(capMinor);
  if (cap === null || cap < 0) throw new RangeError("cap must be a non-negative safe integer");
  const windowStart = new Date(now.getTime() - ACCOUNT_CAP_WINDOW_DAYS * DAY_MS);
  const inWindow = rows.filter((r) => r.kind === "transaction");
  const summary = summarizeLedger(inWindow, { kind: "transaction", since: windowStart });
  const currencies = [
    ...new Set(
      inWindow
        .filter((r) => {
          const t = rowTime(r);
          return !Number.isNaN(t) && t > windowStart.getTime();
        })
        .map((r) => rowCurrency(r) ?? "unknown"),
    ),
  ].sort();
  return {
    capMinor: cap,
    exposure: summary.exposure,
    remaining: Math.max(0, cap - summary.exposure),
    overBy: Math.max(0, summary.exposure - cap),
    windowStart,
    summary,
    currencies,
  };
}

/** Whether a new reservation would pass the same check `reserveTransaction` runs. */
export function wouldReserve(exposure: number, amountMinor: number, capMinor: number): boolean {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) return false;
  if (amountMinor === 0) return true;
  return exposure + amountMinor <= capMinor;
}

export type GateDenialView = { step: number | null; code: string; reason: string };

export type ReceiptView =
  | { kind: "error"; message: string }
  | {
      kind: "run";
      chore: string | null;
      outcome: string | null;
      verified: boolean;
      trusted: boolean;
      verification: string | null;
      environment: string | null;
      steps: number | null;
      commits: number | null;
      gateDenials: GateDenialView[];
      limits: { transactionCapMinor: number | null; currency: string | null; maxSteps: number | null };
      providers: {
        smolVmId: string | null;
        smolTarget: string | null;
        notteSessionId: string | null;
        notteReplayUrl: string | null;
        traceId: string | null;
        traceUrl: string | null;
      };
      policyVersion: string | null;
      playbookVersion: string | null;
      inference: { model: string | null; costMicros: number | null }[];
      durationMs: number | null;
    };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" || typeof v === "string" || typeof v === "bigint" ? toMinor(v) : null);

/** Project the `tasks.receipt` jsonb (the run-task receipt or its `{ error }` shape) into a typed view. */
export function parseReceipt(raw: unknown): ReceiptView | null {
  if (!isObj(raw)) return null;
  if (typeof raw.error === "string" && raw.outcome === undefined) return { kind: "error", message: raw.error };
  if (raw.outcome === undefined) return null;
  const limits = isObj(raw.limits) ? raw.limits : {};
  const p = isObj(raw.providers) ? raw.providers : {};
  return {
    kind: "run",
    chore: str(raw.chore),
    outcome: str(raw.outcome),
    verified: raw.verified === true,
    trusted: raw.trusted === true,
    verification: str(raw.verification),
    environment: str(raw.environment),
    steps: int(raw.steps),
    commits: int(raw.commits),
    gateDenials: (Array.isArray(raw.gateDenials) ? raw.gateDenials : []).filter(isObj).map((d) => ({
      step: int(d.step),
      code: str(d.code) ?? "unknown",
      reason: str(d.reason) ?? "",
    })),
    limits: { transactionCapMinor: int(limits.transactionCapMinor), currency: str(limits.currency), maxSteps: int(limits.maxSteps) },
    providers: {
      smolVmId: str(p.smolVmId),
      smolTarget: str(p.smolTarget),
      notteSessionId: str(p.notteSessionId),
      notteReplayUrl: str(p.notteReplayUrl),
      traceId: str(p.traceId),
      traceUrl: str(p.traceUrl),
    },
    policyVersion: str(raw.policyVersion),
    playbookVersion: str(raw.playbookVersion),
    inference: (Array.isArray(raw.inference) ? raw.inference : []).filter(isObj).map((u) => ({ model: str(u.model), costMicros: int(u.costMicros) })),
    durationMs: int(raw.durationMs),
  };
}

export type TaskMoneyInput = {
  id: string;
  target_kind: TargetKind;
  status: string;
  reserved_minor: IntLike;
  settled_minor: IntLike;
  inference_micros: IntLike;
  mandate?: { transactionCapMinor?: unknown; currency?: unknown } | null;
  receipt?: unknown;
};

export type MoneyState = "no_charge" | "pending" | "settled" | "uncertain";

export type TaskMoneyView = {
  target: { kind: TargetKind; label: string; simulated: boolean };
  currency: string | null;
  capMinor: number | null;
  capRemainingMinor: number | null;
  transaction: LedgerSummary;
  inference: { micros: number; source: "ledger" | "task" | "none"; calls: number | null };
  state: MoneyState;
  settlementBasis: "assumed_equal_to_reservation" | "none";
  drift: { field: "reserved_minor" | "settled_minor" | "inference_micros"; task: number | null; ledger: number }[];
  warnings: string[];
  receipt: ReceiptView | null;
};

const TARGET_LABEL: Record<TargetKind, string> = {
  dev_fixture: "Development fixture",
  organizer_target: "Organizer target",
  benchmark: "Benchmark task",
};
const TERMINAL = new Set(["completed", "refused", "failed", "canceled", "unverified"]);

/**
 * Receipt/money projection for one task from its row and its ledger rows. Rows for other tasks are
 * ignored. Ledger figures are authoritative; task columns are only checked for drift.
 */
export function taskMoneyView(task: TaskMoneyInput, ledger: readonly LedgerRow[]): TaskMoneyView {
  const own = ledger.filter((r) => r.ref_type === "task" && r.ref_id === task.id);
  const mandateCurrency = typeof task.mandate?.currency === "string" ? task.mandate.currency.toUpperCase() : null;
  const txRows = own.filter((r) => r.kind === "transaction");
  const currency = mandateCurrency ?? txRows.map(rowCurrency).find((c) => c !== null) ?? null;
  const transaction = summarizeLedger(own, { kind: "transaction", ...(currency ? { currency } : {}) });
  const inferenceSummary = summarizeLedger(own, { kind: "inference" });
  const capMinor = int(task.mandate?.transactionCapMinor);
  const receipt = parseReceipt(task.receipt);
  const simulated = task.target_kind !== "organizer_target";

  const r = transaction.rows;
  const state: MoneyState = r.uncertain > 0 ? "uncertain" : r.pending > 0 ? "pending" : r.settled > 0 ? "settled" : "no_charge";

  const taskInference = toMinor(task.inference_micros);
  const inferenceRows = inferenceSummary.rows.pending + inferenceSummary.rows.settled + inferenceSummary.rows.uncertain;
  const inference: TaskMoneyView["inference"] =
    inferenceRows > 0
      ? { micros: inferenceSummary.exposure, source: "ledger", calls: null }
      : taskInference && taskInference > 0
        ? { micros: taskInference, source: "task", calls: null }
        : { micros: 0, source: "none", calls: null };
  if (receipt?.kind === "run") inference.calls = receipt.inference.length;

  const ledgerReservedTotal = safeSum(
    txRows.reduce((s, row) => {
      const v = toMinor(row.reserved);
      return v !== null && v >= 0 ? s + BigInt(v) : s;
    }, 0n),
  );
  const drift: TaskMoneyView["drift"] = [];
  const taskReserved = toMinor(task.reserved_minor);
  const taskSettled = toMinor(task.settled_minor);
  if (taskReserved !== ledgerReservedTotal) drift.push({ field: "reserved_minor", task: taskReserved, ledger: ledgerReservedTotal });
  if (taskSettled !== transaction.settled) drift.push({ field: "settled_minor", task: taskSettled, ledger: transaction.settled });
  if (inference.source === "ledger" && taskInference !== inference.micros) drift.push({ field: "inference_micros", task: taskInference, ledger: inference.micros });

  const money = (n: number) => (currency ? formatMinor(n, currency) : `${n} minor units`);
  const warnings: string[] = [];
  if (transaction.settled > 0) {
    warnings.push("The settled amount is recorded as equal to the reservation after the run verified; it has not been reconciled with the payment provider.");
  }
  if (transaction.uncertain > 0) {
    warnings.push(
      simulated
        ? `${money(transaction.uncertain)} is held as unconfirmed exposure because the run did not verify. This was a fixture run, so nothing real was charged.`
        : `Up to ${money(transaction.uncertain)} may have been charged, but the outcome could not be confirmed. Check the target before any retry.`,
    );
  }
  if (transaction.pending > 0 && TERMINAL.has(task.status)) {
    warnings.push(`${money(transaction.pending)} is still reserved on a finished task.`);
  }
  if (simulated && transaction.exposure > 0) {
    warnings.push(`${TARGET_LABEL[task.target_kind]}: no real money moved, but this amount counts against your 30-day spending cap.`);
  }
  if (capMinor !== null && transaction.exposure > capMinor) {
    warnings.push(`Exposure ${money(transaction.exposure)} is above this task's cap of ${money(capMinor)}.`);
  }
  if (drift.length > 0) warnings.push("Task totals disagree with the spending ledger; ledger figures are shown.");
  if (transaction.invalid.length + inferenceSummary.invalid.length > 0) warnings.push("Some ledger rows could not be read; totals may be incomplete.");
  for (const o of transaction.otherCurrencies) {
    warnings.push(`${o.currency === "unknown" ? "Ledger rows without a currency" : `Ledger rows in ${o.currency}`} (${o.exposure} minor units) are not included in these totals.`);
  }
  if (task.status === "unverified" && transaction.uncertain === 0) {
    warnings.push("The run is unverified; its outcome was not confirmed on an authoritative page.");
  }

  return {
    target: { kind: task.target_kind, label: TARGET_LABEL[task.target_kind], simulated },
    currency,
    capMinor,
    capRemainingMinor: capMinor === null ? null : Math.max(0, capMinor - transaction.exposure),
    transaction,
    inference,
    state,
    settlementBasis: transaction.rows.settled > 0 ? "assumed_equal_to_reservation" : "none",
    drift,
    warnings,
    receipt,
  };
}

function currencyDigits(currency: string): number | null {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? null;
  } catch {
    return null;
  }
}

function decimalString(amount: number, digits: number): string {
  const neg = amount < 0;
  const abs = BigInt(Math.abs(amount)).toString();
  if (digits === 0) return (neg ? "-" : "") + abs;
  const padded = abs.padStart(digits + 1, "0");
  return `${neg ? "-" : ""}${padded.slice(0, -digits)}.${padded.slice(-digits)}`;
}

type DecimalString = `${number}`;

/** Format integer minor units exactly (no float arithmetic), e.g. 12345 USD → "$123.45". */
export function formatMinor(amountMinor: number, currency: string, locale = "en-US"): string {
  if (!Number.isSafeInteger(amountMinor)) throw new RangeError("amount must be a safe integer");
  const code = currency.trim().toUpperCase();
  const digits = currencyDigits(code);
  if (digits === null) return `${amountMinor} minor units ${code}`;
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits });
  return nf.format(decimalString(amountMinor, digits) as DecimalString as unknown as number);
}

/** Format integer USD micros exactly with 2–6 decimals, e.g. 12345 → "$0.012345". */
export function formatMicros(micros: number, locale = "en-US"): string {
  if (!Number.isSafeInteger(micros)) throw new RangeError("micros must be a safe integer");
  const nf = new Intl.NumberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 });
  return nf.format(decimalString(micros, 6) as DecimalString as unknown as number);
}
