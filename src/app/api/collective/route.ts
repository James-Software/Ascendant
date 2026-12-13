import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { contribute, setConsent } from "@/lib/collective/pipeline";
import { changePolicy } from "./policy";

const revision = z.number().int().positive();
const requestSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("consent"),
    kind: z.enum(["collective_synthetic", "collective_real_errands"]),
    granted: z.boolean(),
  }),
  z.strictObject({ action: z.literal("contribute") }),
  z.strictObject({ action: z.literal("adopt"), version: z.string().min(1).max(128), revision }),
  z.strictObject({ action: z.literal("disable"), revision }),
  z.strictObject({ action: z.literal("rollback"), revision }),
]);

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") ?? new URL(request.url).host;
  if ((origin && origin !== `${new URL(request.url).protocol}//${host}`) || request.headers.get("sec-fetch-site") === "cross-site") {
    return Response.json({ error: "Use the Collective page to make changes." }, { status: 403 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid request." }, { status: 400 });
  const change = parsed.data;
  try {
    if (change.action === "consent") {
      await setConsent(user.id, change.kind, change.granted);
      return Response.json({ message: change.granted ? "Consent saved." : "Sharing stopped. Prior contributions excluded from future datasets." });
    }
    if (change.action === "contribute") {
      const receipt = await contribute(user.id);
      if ("error" in receipt) return Response.json({ error: receipt.error }, { status: 403 });
      return Response.json({ message: receipt.submitted ? `${receipt.accepted} of ${receipt.submitted} accepted. See your receipt.` : "No new training episodes to share." });
    }
    const result = await changePolicy(user.id, change);
    if ("error" in result) return Response.json(result, { status: 409 });
    return Response.json({ message: `Active policy: ${result.policy}.` });
  } catch {
    return Response.json({ error: "Couldn’t confirm this change. Check your settings and receipts before trying again." }, { status: 500 });
  }
}
