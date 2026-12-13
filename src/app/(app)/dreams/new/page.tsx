import Builder from "@/components/dreams/builder";
import { Back } from "@/components/dreams/shared";
import { dreamUser, getBuilder } from "@/lib/server/dreams";

export default async function NewDream({ searchParams }: { searchParams: Promise<{ mode?: string; schedule?: string }> }) {
  const { mode, schedule } = await searchParams;
  const data = await getBuilder(await dreamUser(), schedule);
  return <>
    <Back />
    <h1>{schedule ? "Edit schedule" : mode === "schedule" ? "New schedule" : "New Dream"}</h1>
    <p>Set a practice goal and hard limits. Dreams never make real-world changes.</p>
    <Builder key={schedule ?? mode} {...data} scheduling={mode === "schedule" || !!schedule} />
  </>;
}
