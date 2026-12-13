import { body, json, RequestError, withUser } from "@/app/api/settings/http";
import { getLimits, limitInput, saveLimits } from "@/lib/server/settings";

export function GET(request: Request) {
  return withUser(request, async (user) => json(await getLimits(user.id)));
}

export function PATCH(request: Request) {
  return withUser(request, async (user) => {
    const input = limitInput.safeParse(await body(request));
    if (!input.success) throw new RequestError(input.error.issues.find((issue) => issue.path.length === 0)?.message ?? "Enter valid, non-negative spending limits.");
    if (!await saveLimits(user.id, input.data)) throw new RequestError("Spending limits aren't set up yet.", 409);
    return json({ saved: true });
  });
}
