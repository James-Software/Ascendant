import { Chat } from "@/components/chat/chat";
import { currentUser } from "@/lib/server/chat";

export default async function Home() {
  const user = await currentUser();
  return <Chat initial={null} realtime={user.mode === "supabase"} />;
}
