/**
 * send_text: the chat agent texts its owner through the Photon channel.
 *
 * - The only recipient is the signed-in user's own verified Photon handle. There is no recipient
 *   argument, so the model cannot text anyone else.
 * - Photon sends only into an existing Space, so the owner must have texted the Photon line at least
 *   once after verifying. Until then the result is `blocked` with that reason. Nothing is mock-sent.
 * - One attempt per chat turn, keyed by an idempotency key. A send that may or may not have gone out
 *   is reported as `uncertain` and never retried.
 * - `sent` means Photon accepted the message, not that it was delivered or read.
 */
import { z } from "zod";
import type { SendResult } from "@/lib/providers/photon";

export const SEND_TEXT_MAX = 1000;

export const sendTextArgs = z.object({
  text: z.string().trim().min(1, "text is empty").max(SEND_TEXT_MAX, `text must be at most ${SEND_TEXT_MAX} characters`),
});

/** OpenAI Responses API function tool definition. */
export const sendTextTool = {
  type: "function" as const,
  name: "send_text",
  description:
    "Send one text message to the user's own verified phone through the Ascendence messaging line. " +
    "It can only reach the user, never anyone else. Use it only when the user asks you to text them. " +
    "Each text is attempted once.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      text: { type: "string", description: `The message to send, plain text, at most ${SEND_TEXT_MAX} characters.` },
    },
    required: ["text"],
    additionalProperties: false,
  },
};

export type SendTextResult = SendResult | { status: "refused"; reason: string };

export type SendToOwner = (ownerId: string, text: string, idempotencyKey: string, kind: string) => Promise<SendResult>;

/** Validates the model's arguments and sends one text to the owner. Never retries. */
export async function sendText(ownerId: string, input: unknown, idempotencyKey: string, deps: { sendToOwner: SendToOwner }): Promise<SendTextResult> {
  const parsed = sendTextArgs.safeParse(input);
  if (!parsed.success) return { status: "refused", reason: parsed.error.issues.map(i => i.message).join("; ") };
  try {
    return await deps.sendToOwner(ownerId, parsed.data.text, idempotencyKey, "chat_text");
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
