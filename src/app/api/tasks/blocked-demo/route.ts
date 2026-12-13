import { json, RequestError, withUser } from "@/app/api/settings/http";
import { runBlockedDemo } from "@/lib/server/tasks";

export function POST(request: Request) {
  return withUser(request, async (user) => {
    const task = await runBlockedDemo(user.id);
    if (!task) throw new RequestError("Your agent isn't set up yet.", 409);
    return json(task, 201);
  });
}
