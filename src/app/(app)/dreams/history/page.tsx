import { Live } from "@/components/dreams/controls";
import { pageNumber } from "@/components/dreams/format";
import { Header, Pager, Sessions } from "@/components/dreams/shared";
import { dreamUser, history } from "@/lib/server/dreams";

export default async function History({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = pageNumber((await searchParams).page);
  const rows = await history(await dreamUser(), 26, (page - 1) * 25);
  return <>
    <Header tab="History" />
    {rows.some((s) => ["queued", "running"].includes(s.status)) && <Live />}
    <Sessions rows={rows.slice(0, 25)} />
    <Pager page={page} more={rows.length > 25} prefix="/dreams/history?page=" />
  </>;
}
