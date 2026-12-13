import { z } from "zod";
import { body, json, RequestError, withUser } from "@/app/api/settings/http";
import { editMemory, forgetMemory, memoryInput } from "@/lib/server/memory";

type Context = { params: Promise<{ id: string }> };

async function memoryId(context: Context) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) throw new RequestError("Memory not found.", 404);
  return id;
}

export function PATCH(request: Request, context: Context) {
  return withUser(request, async (user) => {
    const input = memoryInput.safeParse(await body(request));
    if (!input.success) throw new RequestError("Choose a type and enter up to 1,000 characters.");
    const memory = await editMemory(user.id, await memoryId(context), input.data);
    if (!memory) throw new RequestError("Memory not found.", 404);
    return json({ memory });
  });
}

export function DELETE(request: Request, context: Context) {
  return withUser(request, async (user) => {
    const memory = await forgetMemory(user.id, await memoryId(context));
    if (!memory) throw new RequestError("Memory not found.", 404);
    return json({ memory });
  });
}
