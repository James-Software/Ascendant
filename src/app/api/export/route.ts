import { privateHeaders, withUser } from "@/app/api/settings/http";
import { exportAccount } from "@/lib/server/settings";

export function GET(request: Request) {
  return withUser(request, async (user) => new Response(await exportAccount(user), {
    headers: {
      ...privateHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="ascendant-export.json"',
      "X-Content-Type-Options": "nosniff",
    },
  }));
}
