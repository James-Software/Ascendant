import { redirect } from "next/navigation";
import { PageHeader } from "@/components/settings/surface";
import { getSessionUser } from "@/lib/auth/session";
import { listMemories } from "@/lib/server/memory";
import { MemoryList } from "./memory-list";

export default async function MemoryPage() {
  const user = await getSessionUser();
  if (!user) redirect("/");
  const memories = await listMemories(user.id);
  return (
    <div className="mx-auto w-full max-w-[1040px] px-4 py-7 sm:px-6 sm:py-10">
      <PageHeader label="Personal context" title="Memory" description="Review, edit, or forget what Ascendant keeps about you. These memories aren’t shared with the Collective." />
      <MemoryList initial={memories.map((item) => ({ ...item, created_at: item.created_at.toISOString(), updated_at: item.updated_at.toISOString() }))} />
    </div>
  );
}
