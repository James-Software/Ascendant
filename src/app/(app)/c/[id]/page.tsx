import { notFound } from "next/navigation";
import { Chat } from "@/components/chat/chat";
import { currentUser, thread } from "@/lib/server/chat";

export default async function Conversation({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  const initial = await thread(user.id, id);
  if (!initial) notFound();
  return <Chat key={id} initial={initial} realtime={user.mode === "supabase"} />;
}
