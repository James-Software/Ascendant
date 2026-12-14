import { Chat } from "@/components/chat/chat";
import { TextSetup } from "@/components/chat/text-setup";
import { asService } from "@/lib/db/client";
import { formatPhone } from "@/lib/phone";
import { imessageLine } from "@/lib/providers/photon";
import { currentUser } from "@/lib/server/chat";

export default async function Home() {
  const user = await currentUser();
  let linked = true;
  if (user.mode === "supabase") {
    const rows = await asService((tx) => tx<{ n: number }[]>`select count(*)::int as n from public.channel_bindings
      where owner_id = ${user.id} and channel = 'photon' and verified`).catch(() => [{ n: 1 }]);
    linked = (rows[0]?.n ?? 0) > 0;
  }
  const line = imessageLine();
  return <>
    {!linked && <TextSetup line={line} pretty={formatPhone(line)} />}
    <Chat initial={null} realtime={user.mode === "supabase"} />
  </>;
}
