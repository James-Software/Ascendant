import { z } from "zod";
import { body, json, RequestError, withUser } from "@/app/api/settings/http";
import { signOut } from "@/lib/auth/session";
import { deleteAccount } from "@/lib/server/settings";

export function DELETE(request: Request) {
  return withUser(request, async (user) => {
    const input = z.strictObject({ confirmation: z.literal("DELETE ACCOUNT") }).safeParse(await body(request));
    if (!input.success) throw new RequestError("Type DELETE ACCOUNT to confirm.");
    const result = await deleteAccount(user);
    if (result === "unconfigured") throw new RequestError("Account deletion is unconfigured in this environment.", 503);
    if (result === "active") throw new RequestError("Finish or cancel active tasks and Dreams before deleting your account.", 409);
    await signOut().catch(() => {});
    return json({ deleted: true });
  });
}
