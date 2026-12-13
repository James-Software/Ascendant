import { json, withUser } from "@/app/api/settings/http";
import { getIntegrations, queuePreflight } from "@/lib/server/settings";

export function GET(request: Request) {
  return withUser(request, async (user) => json(await getIntegrations(user.id)));
}

export function POST(request: Request) {
  return withUser(request, async (user) => json({ queued: await queuePreflight(user.id) }, 202));
}
