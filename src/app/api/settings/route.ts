import { body, json, RequestError, withUser } from "@/app/api/settings/http";
import { getSettings, profileInput, saveProfile } from "@/lib/server/settings";

export function GET(request: Request) {
  return withUser(request, async (user) => json(await getSettings(user.id)));
}

export function PATCH(request: Request) {
  return withUser(request, async (user) => {
    const input = profileInput.safeParse(await body(request));
    if (!input.success) throw new RequestError(input.error.issues.find((issue) => issue.path[0] === "timezone")?.message ?? "Check the profile and agent fields.");
    await saveProfile(user.id, input.data);
    return json({ saved: true });
  });
}
