import { describe, expect, it, vi } from "vitest";
import { describeText, SEND_TEXT_MAX, sendText, sendTextTool } from "../src/lib/messaging/send-text";

describe("send_text", () => {
  it("takes a destination number and the text", () => {
    expect(Object.keys(sendTextTool.parameters.properties)).toEqual(["to_number", "text"]);
    expect(sendTextTool.parameters.additionalProperties).toBe(false);
  });

  it("sends once to the number with the given idempotency key", async () => {
    const sendToHandle = vi.fn(async () => ({ status: "sent" as const, providerId: "msg_1", providerStatus: "queued" }));
    const r = await sendText("user-1", { to_number: "+19258718300", text: "  hi there  " }, "chat-text-abc", { sendToHandle });
    expect(r).toEqual({ status: "sent", providerId: "msg_1", providerStatus: "queued" });
    expect(sendToHandle).toHaveBeenCalledTimes(1);
    expect(sendToHandle).toHaveBeenCalledWith("user-1", "+19258718300", "hi there", "chat-text-abc", "chat_text");
    expect(describeText(r, "+19258718300")).toBe("Sent! I texted (925) 871-8300.");
    expect(describeText(r)).not.toMatch(/delivered|pho_|Photon/i);
  });

  it("refuses bad numbers and empty or oversized text without sending", async () => {
    const sendToHandle = vi.fn();
    const to = "+19258718300";
    for (const bad of [null, {}, { text: "hi" }, { to_number: "925-871-8300", text: "hi" }, { to_number: to, text: "   " }, { to_number: to, text: "x".repeat(SEND_TEXT_MAX + 1) }]) {
      const r = await sendText("user-1", bad, "k", { sendToHandle });
      expect(r.status).toBe("refused");
    }
    expect(sendToHandle).not.toHaveBeenCalled();
  });

  it("passes a blocked reason through, for example a number not on the line", async () => {
    const reason = "+15550001111 isn't set up on the Ascendence texting line yet";
    const r = await sendText("user-1", { to_number: "+15550001111", text: "hi" }, "k", { sendToHandle: async () => ({ status: "blocked", reason }) });
    expect(r).toEqual({ status: "blocked", reason });
    expect(describeText(r)).toBe(reason);
  });

  it("reports a thrown send as uncertain and does not retry", async () => {
    const sendToHandle = vi.fn(async () => { throw new Error("boom"); });
    const r = await sendText("user-1", { to_number: "+19258718300", text: "hi" }, "k", { sendToHandle });
    expect(r.status).toBe("uncertain");
    expect(sendToHandle).toHaveBeenCalledTimes(1);
  });
});

describe("formatPhone", async () => {
  const { formatPhone } = await import("../src/lib/phone");
  it("formats US E.164 and leaves others alone", () => {
    expect(formatPhone("+16285024773")).toBe("(628) 502-4773");
    expect(formatPhone("+447700900000")).toBe("+447700900000");
  });
});
