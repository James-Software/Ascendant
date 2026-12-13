import { describe, expect, it } from "vitest";
import { accessCode, accessCodeMatches, isGuestEmail } from "../src/lib/auth/session";

describe("access code", () => {
  it("defaults to agent, ignoring case and spaces", () => {
    expect(accessCode({})).toBe("agent");
    for (const c of ["agent", "Agent", " AGENT "]) expect(accessCodeMatches(c, {})).toBe(true);
    for (const c of ["", "agents", "age nt", "password"]) expect(accessCodeMatches(c, {})).toBe(false);
  });

  it("can be overridden with ASCENDANT_ACCESS_CODE", () => {
    const env = { ASCENDANT_ACCESS_CODE: "Orbit" };
    expect(accessCodeMatches("orbit", env)).toBe(true);
    expect(accessCodeMatches("agent", env)).toBe(false);
  });

  it("only treats the reserved guest domain as a guest", () => {
    expect(isGuestEmail("guest-1234abcd@guest.ascendence.invalid")).toBe(true);
    expect(isGuestEmail("someone@example.com")).toBe(false);
    expect(isGuestEmail("x@guest.ascendence.invalid.evil.com")).toBe(false);
    expect(isGuestEmail(null)).toBe(false);
  });
});
