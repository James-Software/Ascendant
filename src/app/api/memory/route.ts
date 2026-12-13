import { z } from "zod";
import { body, json, RequestError, withUser } from "@/app/api/settings/http";
import { createMemory, forgetAllMemories, listMemories, memoryInput } from "@/lib/server/memory";

export function GET(request: Request) {
  return withUser(request, async (user) => json({ memories: await listMemories(user.id) }));
}

export function POST(request: Request) {
  return withUser(request, async (user) => {
    const input = memoryInput.safeParse(await body(request));
    if (!input.success) throw new RequestError("Choose a type and enter up to 1,000 characters.");
    const memory = await createMemory(user.id, input.data);
    if (!memory) throw new RequestError("Your agent isn't set up yet.", 409);
    return json({ memory }, 201);
  });
}

export function DELETE(request: Request) {
  return withUser(request, async (user) => {
    const input = z.strictObject({ confirmation: z.literal("FORGET ALL") }).safeParse(await body(request));
    if (!input.success) throw new RequestError("Type FORGET ALL to confirm.");
    return json({ forgotten: await forgetAllMemories(user.id) });
  });
}
