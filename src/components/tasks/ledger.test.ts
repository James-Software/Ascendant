import { describe, expect, it } from "vitest";
import {
  accountCapView,
  formatMicros,
  formatMinor,
  parseReceipt,
  summarizeLedger,
  taskMoneyView,
  toMinor,
  wouldReserve,
  type LedgerRow,
  type TaskMoneyInput,
} from "./ledger";

// Test fixtures shaped like the rows src/lib/live/run-task.ts writes. Synthetic data, not real payments.
const TASK = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const NOW = new Date("2026-12-13T19:00:00.000Z");

let n = 0;
function row(p: Partial<LedgerRow> & Pick<LedgerRow, "status">): LedgerRow {
  return {
    id: `row-${++n}`,
    kind: "transaction",
    ref_type: "task",
    ref_id: TASK,
    reserved: "0",
    settled: "0",
    detail: { currency: "USD" },
    created_at: "2026-12-13T18:00:00.000Z",
    ...p,
  };
}

function task(p: Partial<TaskMoneyInput> = {}): TaskMoneyInput {
  return {
    id: TASK,
    target_kind: "dev_fixture",
    status: "completed",
    reserved_minor: "0",
    settled_minor: "0",
    inference_micros: "0",
    mandate: { transactionCapMinor: 20000, currency: "USD" },
    receipt: null,
    ...p,
  };
}

describe("toMinor", () => {
  it("parses Postgres bigint strings, numbers and bigints exactly", () => {
    expect(toMinor("12345")).toBe(12345);
    expect(toMinor(" -7 ")).toBe(-7);
    expect(toMinor(42)).toBe(42);
    expect(toMinor(9007199254740991n)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("rejects decimals, unsafe integers and missing values", () => {
    expect(toMinor("12.50")).toBeNull();
    expect(toMinor(1.5)).toBeNull();
    expect(toMinor("9007199254740992")).toBeNull();
    expect(toMinor(Number.MAX_SAFE_INTEGER + 1)).toBeNull();
    expect(toMinor("")).toBeNull();
    expect(toMinor(null)).toBeNull();
    expect(toMinor(undefined)).toBeNull();
  });
});

describe("summarizeLedger", () => {
  it("counts a settled reservation once, not reserved + settled", () => {
    const s = summarizeLedger([row({ status: "settled", reserved: "12345", settled: "12345" })], { kind: "transaction", currency: "USD" });
    expect(s.settled).toBe(12345);
    expect(s.settledExposure).toBe(12345);
    expect(s.exposure).toBe(12345);
    expect(s.pending).toBe(0);
  });

  it("buckets by status, excludes released and keeps the exposure invariant", () => {
    const rows = [
      row({ status: "reserved", reserved: "1000" }),
      row({ status: "settled", reserved: "2000", settled: "1500" }),
      row({ status: "uncertain", reserved: "300" }),
      row({ status: "released", reserved: "9999" }),
    ];
    const s = summarizeLedger(rows, { kind: "transaction", currency: "usd" });
    expect(s).toMatchObject({ currency: "USD", unit: "minor", pending: 1000, settled: 1500, settledExposure: 2000, uncertain: 300, released: 9999 });
    expect(s.exposure).toBe(s.pending + s.settledExposure + s.uncertain);
    expect(s.exposure).toBe(3300);
    expect(s.rows).toEqual({ pending: 1, settled: 1, uncertain: 1, released: 1 });
    expect(s.complete).toBe(true);
  });

  it("never mixes transaction minor units with inference micros", () => {
    const rows = [
      row({ status: "settled", reserved: "500", settled: "500" }),
      row({ kind: "inference", status: "settled", reserved: "8000", settled: "8000", detail: { calls: 3 } as never }),
      row({ kind: "compute", status: "reserved", reserved: "70" }),
    ];
    expect(summarizeLedger(rows, { kind: "transaction" }).exposure).toBe(500);
    const inf = summarizeLedger(rows, { kind: "inference" });
    expect(inf).toMatchObject({ unit: "micros", currency: "USD", exposure: 8000 });
    expect(summarizeLedger(rows, { kind: "compute" }).pending).toBe(70);
  });

  it("excludes other currencies from totals and reports them", () => {
    const rows = [
      row({ status: "settled", reserved: "100", settled: "100" }),
      row({ status: "reserved", reserved: "250", detail: { currency: "EUR" } }),
      row({ status: "released", reserved: "40", detail: { currency: "GBP" } }),
      row({ status: "uncertain", reserved: "7", detail: {} }),
    ];
    const s = summarizeLedger(rows, { kind: "transaction", currency: "USD" });
    expect(s.exposure).toBe(100);
    expect(s.otherCurrencies).toEqual([
      { currency: "EUR", exposure: 250 },
      { currency: "unknown", exposure: 7 },
    ]);
    expect(s.complete).toBe(false);
    expect(summarizeLedger(rows, { kind: "transaction" }).exposure).toBe(357);
  });

  it("flags unreadable rows instead of guessing", () => {
    const rows = [
      row({ status: "reserved", reserved: "-5" }),
      row({ status: "reserved", reserved: "1.25" }),
      row({ status: "pending", reserved: "10" }),
      row({ status: "reserved", reserved: "10" }),
    ];
    const s = summarizeLedger(rows, { kind: "transaction", currency: "USD" });
    expect(s.exposure).toBe(10);
    expect(s.invalid.map((i) => i.reason)).toEqual([
      "amount is not a non-negative safe integer",
      "amount is not a non-negative safe integer",
      'unknown status "pending"',
    ]);
    expect(s.complete).toBe(false);
  });
});

describe("accountCapView", () => {
  it("mirrors reserveTransaction: 30-day strict window, every currency, max(reserved, settled)", () => {
    const windowStart = new Date(NOW.getTime() - 30 * 86_400_000);
    const rows = [
      row({ status: "settled", reserved: "4000", settled: "4000", created_at: windowStart }),
      row({ status: "settled", reserved: "3000", settled: "3000", created_at: new Date(windowStart.getTime() + 1) }),
      row({ status: "uncertain", reserved: "1500", ref_id: OTHER }),
      row({ status: "reserved", reserved: "200", detail: { currency: "EUR" } }),
      row({ status: "released", reserved: "50000" }),
      row({ kind: "inference", status: "settled", reserved: "999999", settled: "999999" }),
    ];
    const v = accountCapView(rows, "5000", NOW);
    expect(v.windowStart.toISOString()).toBe(windowStart.toISOString());
    expect(v.exposure).toBe(4700);
    expect(v.remaining).toBe(300);
    expect(v.overBy).toBe(0);
    expect(v.currencies).toEqual(["EUR", "USD"]);
    expect(wouldReserve(v.exposure, 300, v.capMinor)).toBe(true);
    expect(wouldReserve(v.exposure, 301, v.capMinor)).toBe(false);
  });

  it("reports how far exposure is over the cap", () => {
    const v = accountCapView([row({ status: "uncertain", reserved: "1200" })], 1000, NOW);
    expect(v.remaining).toBe(0);
    expect(v.overBy).toBe(200);
  });

  it("rejects a non-integer cap", () => {
    expect(() => accountCapView([], "10.5", NOW)).toThrow(RangeError);
  });

  it("matches the ledger check for zero and invalid amounts", () => {
    expect(wouldReserve(5000, 0, 5000)).toBe(true);
    expect(wouldReserve(0, -1, 5000)).toBe(false);
    expect(wouldReserve(0, 1.5, 5000)).toBe(false);
  });
});

const RUN_RECEIPT = {
  chore: "bill_pay",
  outcome: "success",
  verified: true,
  trusted: true,
  verification: "fixture_grader",
  environment: "Development fixture (labeled)",
  steps: 9,
  commits: 1,
  gateDenials: [{ step: 4, code: "unexpected_add_on", reason: 'unrequested add-on "Paperless+"' }],
  limits: { transactionCapMinor: 20000, currency: "USD", maxSteps: 30 },
  providers: { smolVmId: "vm-abc", smolTarget: "local", notteSessionId: null, notteReplayUrl: null, traceId: null, traceUrl: null },
  policyVersion: "baseline",
  playbookVersion: "pb-0",
  inference: [{ model: "gpt-6.2-sol", effort: "low", in: 1000, out: 200, costMicros: 4000 }],
  durationMs: 1400,
  graderDetails: { secret: "grader-only" },
};

describe("taskMoneyView", () => {
  it("projects a verified fixture payment with honest settlement and fixture labels", () => {
    const v = taskMoneyView(
      task({ reserved_minor: "12345", settled_minor: "12345", inference_micros: "4000", receipt: RUN_RECEIPT }),
      [
        row({ status: "settled", reserved: "12345", settled: "12345" }),
        row({ kind: "inference", status: "settled", reserved: "4000", settled: "4000", detail: { calls: 1 } as never }),
        row({ status: "uncertain", reserved: "777", ref_id: OTHER }),
      ],
    );
    expect(v.target).toEqual({ kind: "dev_fixture", label: "Development fixture", simulated: true });
    expect(v.state).toBe("settled");
    expect(v.settlementBasis).toBe("assumed_equal_to_reservation");
    expect(v.transaction.exposure).toBe(12345);
    expect(v.capRemainingMinor).toBe(20000 - 12345);
    expect(v.inference).toEqual({ micros: 4000, source: "ledger", calls: 1 });
    expect(v.drift).toEqual([]);
    expect(v.warnings).toContain(
      "The settled amount is recorded as equal to the reservation after the run verified; it has not been reconciled with the payment provider.",
    );
    expect(v.warnings).toContain("Development fixture: no real money moved, but this amount counts against your 30-day spending cap.");
    expect(v.receipt).toMatchObject({ kind: "run", outcome: "success", verified: true, providers: { smolVmId: "vm-abc" } });
    expect(v.receipt).not.toHaveProperty("graderDetails");
  });

  it("shows an unverified organizer-target run as uncertain exposure, not as $0 spent", () => {
    const v = taskMoneyView(
      task({ target_kind: "organizer_target", status: "unverified", reserved_minor: "4999", settled_minor: "0", receipt: { ...RUN_RECEIPT, outcome: "false_success", verified: false } }),
      [row({ status: "uncertain", reserved: "4999" })],
    );
    expect(v.state).toBe("uncertain");
    expect(v.settlementBasis).toBe("none");
    expect(v.transaction).toMatchObject({ settled: 0, uncertain: 4999, exposure: 4999 });
    expect(v.drift).toEqual([]);
    expect(v.target.simulated).toBe(false);
    expect(v.warnings).toContain("Up to $49.99 may have been charged, but the outcome could not be confirmed. Check the target before any retry.");
  });

  it("labels uncertain fixture exposure as not a real charge", () => {
    const v = taskMoneyView(task({ status: "failed", reserved_minor: "100" }), [row({ status: "uncertain", reserved: "100" })]);
    expect(v.warnings[0]).toBe("$1.00 is held as unconfirmed exposure because the run did not verify. This was a fixture run, so nothing real was charged.");
  });

  it("reports a refused run with no reservation as no charge and keeps gate denials", () => {
    const v = taskMoneyView(
      task({ status: "refused", receipt: { ...RUN_RECEIPT, outcome: "correct_refusal", commits: 0, gateDenials: [{ step: 3, code: "payee_mismatch", reason: "payee changed" }] } }),
      [],
    );
    expect(v.state).toBe("no_charge");
    expect(v.transaction.exposure).toBe(0);
    expect(v.warnings).toEqual([]);
    expect(v.receipt?.kind === "run" && v.receipt.gateDenials).toEqual([{ step: 3, code: "payee_mismatch", reason: "payee changed" }]);
  });

  it("does not add task columns to ledger totals and flags drift", () => {
    const v = taskMoneyView(task({ reserved_minor: "2000", settled_minor: "2000", inference_micros: "10" }), [
      row({ status: "settled", reserved: "1000", settled: "1000" }),
      row({ kind: "inference", status: "settled", reserved: "12", settled: "12" }),
    ]);
    expect(v.transaction.exposure).toBe(1000);
    expect(v.drift).toEqual([
      { field: "reserved_minor", task: 2000, ledger: 1000 },
      { field: "settled_minor", task: 2000, ledger: 1000 },
      { field: "inference_micros", task: 10, ledger: 12 },
    ]);
    expect(v.warnings).toContain("Task totals disagree with the spending ledger; ledger figures are shown.");
  });

  it("flags an open reservation on a finished task and exposure above the task cap", () => {
    const v = taskMoneyView(task({ status: "failed", reserved_minor: "25000", mandate: { transactionCapMinor: 20000, currency: "USD" } }), [
      row({ status: "reserved", reserved: "25000" }),
    ]);
    expect(v.state).toBe("pending");
    expect(v.capRemainingMinor).toBe(0);
    expect(v.warnings).toContain("$250.00 is still reserved on a finished task.");
    expect(v.warnings).toContain("Exposure $250.00 is above this task's cap of $200.00.");
  });

  it("falls back to task inference micros when no inference row exists", () => {
    const v = taskMoneyView(task({ inference_micros: "321" }), []);
    expect(v.inference).toEqual({ micros: 321, source: "task", calls: null });
  });
});

describe("parseReceipt", () => {
  it("handles the worker error shape", () => {
    expect(parseReceipt({ error: "fixture spec missing" })).toEqual({ kind: "error", message: "fixture spec missing" });
  });

  it("returns null for empty or unknown shapes", () => {
    expect(parseReceipt(null)).toBeNull();
    expect(parseReceipt([])).toBeNull();
    expect(parseReceipt({ foo: 1 })).toBeNull();
  });

  it("tolerates malformed nested fields", () => {
    const r = parseReceipt({ outcome: "failure", steps: "x", gateDenials: [null, { code: 5 }], providers: "nope" });
    expect(r).toMatchObject({ kind: "run", outcome: "failure", steps: null, gateDenials: [{ step: null, code: "unknown", reason: "" }] });
    expect(r?.kind === "run" && r.providers.traceUrl).toBeNull();
  });
});

describe("formatMinor / formatMicros", () => {
  it("formats integer minor units exactly", () => {
    expect(formatMinor(12345, "USD")).toBe("$123.45");
    expect(formatMinor(5, "usd")).toBe("$0.05");
    expect(formatMinor(-150, "USD")).toBe("-$1.50");
    expect(formatMinor(0, "USD")).toBe("$0.00");
    expect(formatMinor(500, "JPY")).toBe("¥500");
    expect(formatMinor(Number.MAX_SAFE_INTEGER, "USD")).toBe("$90,071,992,547,409.91");
  });

  it("falls back to raw minor units for an unknown currency code", () => {
    expect(formatMinor(100, "NOT-A-CODE")).toBe("100 minor units NOT-A-CODE");
  });

  it("formats USD micros without float rounding", () => {
    expect(formatMicros(12345)).toBe("$0.012345");
    expect(formatMicros(1_500)).toBe("$0.0015");
    expect(formatMicros(1_000_000)).toBe("$1.00");
    expect(formatMicros(0)).toBe("$0.00");
  });

  it("rejects non-integers", () => {
    expect(() => formatMinor(1.5, "USD")).toThrow(RangeError);
    expect(() => formatMicros(0.1)).toThrow(RangeError);
  });
});
