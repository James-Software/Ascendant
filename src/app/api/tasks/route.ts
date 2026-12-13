import { json, withUser } from "@/app/api/settings/http";
import { listTasks, taskPage } from "@/lib/server/tasks";

export function GET(request: Request) {
  return withUser(request, async (user) => json(await listTasks(user.id, taskPage(new URL(request.url).searchParams.get("page")))));
}
