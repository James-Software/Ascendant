import { afterEach, describe, expect, it, vi } from "vitest";
import { makeWorld } from "../worlds";
import { NotteWorld, toMinor } from "./notte-world";
import { maintainLease } from "./run-task";

describe("live task lease", () => {
  afterEach(() => vi.useRealTimers());

  it("heartbeats through long provider waits and stops on cleanup", async () => {
    vi.useFakeTimers();
    const beat = vi.fn(async () => true);
    const lease = maintainLease(beat);
    await vi.advanceTimersByTimeAsync(130_000);
    expect(beat).toHaveBeenCalledTimes(13);
    await lease.check();
    lease.stop();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(beat).toHaveBeenCalledTimes(13);
  });

  it.each([async () => false, async () => { throw new Error("lost"); }])("blocks subsequent actions after a failed heartbeat", async (beat) => {
    vi.useFakeTimers();
    const lease = maintainLease(beat);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(lease.check()).rejects.toThrow(/lease lost/);
    lease.stop();
  });
});

describe("Notte review inputs", () => {
  it.each(["-$10.00", "10.009", "10 to 12", "1,00", "€10", "9007199254740992", null])("does not bound %s as a dollar total", (input) => {
    expect(toMinor(input)).toBeNull();
  });

  it("converts complete dollar amounts into exact cents", () => {
    expect(toMinor("USD $1,123.45")).toBe(112345);
    expect(toMinor("0.9")).toBe(90);
    expect(toMinor("0")).toBe(0);
  });

  it("rejects an unauthorized status destination before opening a browser", () => {
    const objective = makeWorld({ family: "bill_pay", seed: 1, difficulty: "easy" }).objective;
    expect(() => new NotteWorld({
      label: "Development fixture", startUrl: "https://example.com/", statusUrl: "https://example.com.invalid/status",
      allowedHosts: ["example.com"], successCheck: null, proxies: false,
    }, objective)).toThrow(/outside the allowed hosts/);
  });
});
