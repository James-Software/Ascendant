/**
 * send_text: the chat agent texts a phone number from the Ascendence iMessage line (Photon).
 *
 * - The destination is an E.164 argument, like place_call. Photon opens a direct chat only with a
 *   number that has an assignment on the shared line; any other number is `blocked` before sending.
 *   Nothing is mock-sent.
 * - One attempt per chat turn, keyed by an idempotency key. A send that may or may not have gone out
 *   is reported as `uncertain` and never retried.
 * - `sent` means Photon accepted the message, not that it was delivered or read.
 */
import { z } from "zod";
import type { SendResult } from "@/lib/providers/photon";
import { e164 } from "@/lib/calls/place-call";
import { formatPhone } from "@/lib/phone";

export const SEND_TEXT_MAX = 1000;

export const sendTextArgs = z.object({
  to_number: z.string().trim().regex(e164, "to_number must be E.164, like +14155550123"),
  text: z.string().trim().min(1, "text is empty").max(SEND_TEXT_MAX, `text must be at most ${SEND_TEXT_MAX} characters`),
});

/** OpenAI Responses API function tool definition. */
export const sendTextTool = {
  type: "function" as const,
  name: "send_text",
  description:
    "Send one text message (iMessage) from the Ascendence line to a phone number. " +
    "Use it only when the user asks you to text them or someone. Each text is attempted once.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      to_number: { type: "string", description: "Destination in E.164 format, e.g. +14155550123." },
      text: { type: "string", description: `The message to send, plain text, at most ${SEND_TEXT_MAX} characters.` },
    },
    required: ["to_number", "text"],
    additionalProperties: false,
  },
};

export type SendTextResult = SendResult | { status: "refused"; reason: string };

export type SendToHandle = (ownerId: string, handle: string, text: string, idempotencyKey: string, kind: string) => Promise<SendResult>;

/** Validates the model's arguments and sends one text. Never retries. */
export async function sendText(ownerId: string, input: unknown, idempotencyKey: string, deps: { sendToHandle: SendToHandle }): Promise<SendTextResult> {
  const parsed = sendTextArgs.safeParse(input);
  if (!parsed.success) return { status: "refused", reason: parsed.error.issues.map(i => i.message).join("; ") };
  try {
    return await deps.sendToHandle(ownerId, parsed.data.to_number, parsed.data.text, idempotencyKey, "chat_text");
  } catch (e) {
    return { status: "uncertain", reason: `send failed before a result was recorded (${(e as Error).name}). Not retrying.` };
  }
}

/** What the agent says after a text attempt. Friendly, and never claims the text was delivered or read. */
export function describeText(r: SendTextResult, to?: string) {
  const who = to ? formatPhone(to) : "them";
  switch (r.status) {
    case "sent": return `Sent! I texted ${who}.`;
    case "blocked": return r.reason;
    case "refused": return /E\.164|to_number/.test(r.reason) ? "I need a full phone number to text, like (925) 555-0123." : /text/.test(r.reason) && !/Too many/.test(r.reason) ? "What should the text say?" : r.reason;
    case "failed": return `That text to ${who} didn't go through. Want me to call instead?`;
    case "uncertain": return "I'm not sure that text went out. I won't resend it on my own so nobody gets a double.";
    case "already_attempted": return "I already sent that one.";
  }
}
