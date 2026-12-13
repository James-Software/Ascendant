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

/** Plain-language status for chat. Says "accepted", never "delivered" or "read". */
export function describeText(r: SendTextResult) {
  switch (r.status) {
    case "sent": return `Text accepted by Photon (message ${r.providerId}, status ${r.providerStatus}).`;
    case "blocked": return `Text blocked: ${r.reason}`;
    case "refused": return `Text refused: ${r.reason}`;
    case "failed": return `Text failed: ${r.reason}`;
    case "uncertain": return `Text status uncertain: ${r.reason}`;
    case "already_attempted": return "This text was already attempted once and won't be sent again.";
  }
}
