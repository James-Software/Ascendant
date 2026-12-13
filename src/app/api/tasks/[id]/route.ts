import { z } from "zod";
import { json, RequestError, withUser } from "@/app/api/settings/http";
import { getTask } from "@/lib/server/tasks";

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withUser(request, async (user) => {
    const { id } = await params;
    const result = z.uuid().safeParse(id).success ? await getTask(user.id, id) : null;
    if (!result) throw new RequestError("Task not found.", 404);
    return json(result);
  });
}
