import { describe, expect, it, vi } from "vitest";
import { CALLER_ID, describeCall, placeCall, placeCallTool, restrictedPurpose, TEST_FIRST_MESSAGE, TEST_PURPOSE } from "../src/lib/calls/place-call";

const key = "test-key-not-real";
const env = { ELEVENLABS_API_KEY: key };
const numbers = [
  { provider: "twilio", phone_number: "+15550000000", phone_number_id: "phnum_other" },
  { provider: "sip_trunk", phone_number: CALLER_ID, phone_number_id: "phnum_photon", assigned_agent: { agent_id: "agent_1", agent_name: "A" } },
];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockFetch(dispatch: () => Promise<Response> | Response) {
  return vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
    void _init;
    if (String(url).includes("/v1/convai/phone-numbers")) return json(numbers);
    if (String(url).endsWith("/v1/convai/sip-trunk/outbound-call")) return dispatch();
    throw new Error(`unexpected ${String(url)}`);
  });
}

describe("place_call", () => {
  it("dispatches through the SIP trunk endpoint with the Photon number id and any destination", async () => {
    const f = mockFetch(() => json({ success: true, message: "ok", conversation_id: "conv_1", sip_call_id: "sip_1" }));
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE, first_message: TEST_FIRST_MESSAGE }, { env, fetch: f as typeof fetch });
    expect(result).toEqual({ status: "dispatched", conversation_id: "conv_1", sip_call_id: "sip_1", http_status: 200, to_number: "+19258718300", caller_id: CALLER_ID });
    const [, init] = f.mock.calls[1]!;
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ agent_id: "agent_1", agent_phone_number_id: "phnum_photon", to_number: "+19258718300", async: true });
    expect(body.conversation_initiation_client_data.conversation_config_override.agent.first_message).toBe(TEST_FIRST_MESSAGE);
    expect(body.conversation_initiation_client_data.conversation_config_override.agent.prompt.prompt).toMatch(/cannot pay/);
    expect((init!.headers as Record<string, string>)["xi-api-key"]).toBe(key);

    const other = mockFetch(() => json({ success: true, message: "ok", conversation_id: "conv_2", sip_call_id: null }));
    const second = await placeCall({ to_number: "+442071234567", purpose: "check in", first_message: null }, { env, fetch: other as typeof fetch });
    expect(second.status).toBe("dispatched");
    expect(JSON.parse(String(other.mock.calls[1]![1]!.body)).to_number).toBe("+442071234567");
  });

  it("returns unconfigured/blocked without any HTTP call when the key is missing", async () => {
    const f = vi.fn();
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE }, { env: {}, fetch: f as unknown as typeof fetch });
    expect(result).toEqual({ status: "blocked", reason: "unconfigured/blocked: ELEVENLABS_API_KEY not set" });
    expect(f).not.toHaveBeenCalled();
  });

  it("refuses payments, cancellations and account changes before dialing", async () => {
    const f = vi.fn();
    for (const purpose of ["pay my electric bill", "cancel my gym membership", "change the billing address on my account", "update my password", "buy concert tickets", "close my bank account"]) {
      const result = await placeCall({ to_number: "+19258718300", purpose }, { env, fetch: f as unknown as typeof fetch });
      expect(result.status, purpose).toBe("refused");
    }
    expect(f).not.toHaveBeenCalled();
    expect(restrictedPurpose(TEST_PURPOSE)).toBeNull();
    expect(restrictedPurpose("say happy birthday to Mom")).toBeNull();
  });

  it("rejects numbers that aren't E.164", async () => {
    for (const to_number of ["9258718300", "+0123", "tel:+19258718300", CALLER_ID]) {
      expect((await placeCall({ to_number, purpose: TEST_PURPOSE }, { env, fetch: vi.fn() as unknown as typeof fetch })).status).toBe("refused");
    }
  });

  it("reports HTTP errors as blocked with the status, and never retries", async () => {
    const f = mockFetch(() => json({ detail: { status: "sip_error", message: "trunk rejected" } }, 403));
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE }, { env, fetch: f as typeof fetch });
    expect(result).toEqual({ status: "blocked", http_status: 403, reason: "trunk rejected" });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("treats a dispatch timeout as uncertain and makes exactly one attempt", async () => {
    const f = mockFetch(() => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); });
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE }, { env, fetch: f as typeof fetch });
    expect(result.status).toBe("uncertain");
    expect(f.mock.calls.filter(c => String(c[0]).includes("outbound-call"))).toHaveLength(1);
  });

  it("does not report dispatched without success and a conversation id", async () => {
    const f = mockFetch(() => json({ success: false, message: "Failed to dispatch", conversation_id: null, sip_call_id: null }));
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE }, { env, fetch: f as typeof fetch });
    expect(result).toEqual({ status: "blocked", http_status: 200, reason: "Failed to dispatch" });
  });

  it("blocks when the caller ID isn't imported", async () => {
    const f = vi.fn(async () => json([numbers[0]]));
    const result = await placeCall({ to_number: "+19258718300", purpose: TEST_PURPOSE }, { env, fetch: f as unknown as typeof fetch });
    expect(result.status).toBe("blocked");
  });

  it("describes results without claiming the phone rang and never includes the key", async () => {
    const text = describeCall({ status: "dispatched", conversation_id: "conv_1", sip_call_id: null, http_status: 200, to_number: "+19258718300", caller_id: CALLER_ID });
    expect(text).toBe("Calling (925) 871-8300 now. It'll come from (785) 570-9140.");
    expect(text).not.toMatch(/rang|ringing|answered|connected/i);
    expect(JSON.stringify(placeCallTool)).not.toContain(key);
    expect(placeCallTool.name).toBe("place_call");
  });
});
