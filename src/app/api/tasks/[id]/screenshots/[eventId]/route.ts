import { z } from "zod";
import { privateHeaders, RequestError, withUser } from "@/app/api/settings/http";
import { getTaskScreenshot } from "@/lib/server/tasks";

export function GET(request: Request, { params }: { params: Promise<{ id: string; eventId: string }> }) {
  return withUser(request, async (user) => {
    const { id, eventId } = await params;
    const image = z.uuid().safeParse(id).success && /^[1-9]\d{0,18}$/.test(eventId) && BigInt(eventId) <= 9_223_372_036_854_775_807n
      ? await getTaskScreenshot(user.id, id, eventId)
      : null;
    if (!image) throw new RequestError("Screenshot not found.", 404);
    return new Response(image.bytes, {
      headers: { ...privateHeaders, "Content-Type": image.type, "X-Content-Type-Options": "nosniff" },
    });
  });
}
