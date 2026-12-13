import { describe, expect, it } from "vitest";
import { amountMinor, fixtureRequest, paymentApproval } from "../src/app/api/chat/mandate";

const mandate = { currency: "USD", transactionCapMinor: 10644, facts: { amount: "96.44" } };
const limits = { currency: "USD", account: "50000", per_task: "10000", used: "0" };

describe("fixture chat mandate", () => {
  it("requires the explicit fixture request and does not act on general instructions", () => {
    expect(fixtureRequest.test("Pay my Bayview Power bill (fixture)")).toBe(true);
    expect(fixtureRequest.test("Pay my Bayview Power bill")).toBe(false);
    expect(fixtureRequest.test("Don't pay my Bayview Power bill (fixture)")).toBe(false);
    expect(fixtureRequest.test("Pay my Bayview Power bill (fixture), then email me")).toBe(false);
  });

  it("uses the tightest task, account or fixture cap", () => {
    expect(paymentApproval(limits, mandate)).toEqual({ cap: 10000, remaining: 50000, blocked: false });
    expect(paymentApproval({ ...limits, account: "25000", used: "15356" }, mandate)).toEqual({ cap: 9644, remaining: 9644, blocked: false });
    expect(paymentApproval({ ...limits, per_task: "20000" }, mandate).cap).toBe(10644);
  });

  it("blocks $0 caps, exhausted limits, lower caps and currency mismatches", () => {
    expect(paymentApproval({ ...limits, account: "0" }, mandate)).toEqual({ cap: 0, remaining: 0, blocked: true });
    expect(paymentApproval({ ...limits, per_task: "0" }, mandate).blocked).toBe(true);
    expect(paymentApproval({ ...limits, used: "40000", account: "35000" }, mandate).blocked).toBe(true);
    expect(paymentApproval({ ...limits, per_task: "9643" }, mandate).blocked).toBe(true);
    expect(paymentApproval({ ...limits, currency: "EUR" }, mandate).blocked).toBe(true);
  });

  it("parses exact cent amounts without rounding or accepting exponents", () => {
    expect(amountMinor("96.44")).toBe(9644);
    expect(amountMinor(" 100.5 ")).toBe(10050);
    expect(amountMinor("96.444")).toBeNull();
    expect(amountMinor("1e2")).toBeNull();
  });
});
