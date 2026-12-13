import { describe, expect, it, vi } from "vitest";
import { describeText, SEND_TEXT_MAX, sendText, sendTextTool } from "../src/lib/messaging/send-text";

describe("send_text", () => {
  it("has no recipient argument, so it can only reach the owner", () => {
    expect(Object.keys(sendTextTool.parameters.properties)).toEqual(["text"]);
    expect(sendTextTool.parameters.additionalProperties).toBe(false);
  });

  it("sends once to the owner with the given idempotency key", async () => {
    const sendToOwner = vi.fn(async () => ({ status: "sent" as const, providerId: "msg_1", providerStatus: "queued" }));
    const r = await sendText("user-1", { text: "  hi there  " }, "chat-text-abc", { sendToOwner });
    expect(r).toEqual({ status: "sent", providerId: "msg_1", providerStatus: "queued" });
    expect(sendToOwner).toHaveBeenCalledTimes(1);
    expect(sendToOwner).toHaveBeenCalledWith("user-1", "hi there", "chat-text-abc", "chat_text");
    expect(describeText(r)).toMatch(/accepted/);
    expect(describeText(r)).not.toMatch(/delivered/i);
  });

  it("refuses empty, oversized, or extra-field arguments without sending", async () => {
    const sendToOwner = vi.fn();
    for (const bad of [null, {}, { text: "   " }, { text: "x".repeat(SEND_TEXT_MAX + 1) }]) {
      const r = await sendText("user-1", bad, "k", { sendToOwner });
      expect(r.status).toBe("refused");
    }
    expect(sendToOwner).not.toHaveBeenCalled();
  });

  it("passes a blocked reason through, for example no inbound Photon message yet", async () => {
    const reason = "no inbound Photon message from this user yet; Photon only sends into an existing Space";
    const r = await sendText("user-1", { text: "hi" }, "k", { sendToOwner: async () => ({ status: "blocked", reason }) });
    expect(r).toEqual({ status: "blocked", reason });
    expect(describeText(r)).toBe(`Text blocked: ${reason}`);
  });

  it("reports a thrown send as uncertain and does not retry", async () => {
    const sendToOwner = vi.fn(async () => { throw new Error("boom"); });
    const r = await sendText("user-1", { text: "hi" }, "k", { sendToOwner });
    expect(r.status).toBe("uncertain");
    expect(sendToOwner).toHaveBeenCalledTimes(1);
  });
});
