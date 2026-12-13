import { Shell } from "@/components/shell/shell";
import { currentUser, workspace } from "@/lib/server/chat";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return <Shell key={user.id} initial={await workspace(user.id)} dev={user.mode === "dev"}>{children}</Shell>;
}
