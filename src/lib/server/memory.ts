import { z } from "zod";
import { asUser } from "@/lib/db/client";

export const memoryKinds = ["preference", "lesson", "fact"] as const;
export const memoryInput = z.strictObject({
  kind: z.enum(memoryKinds),
  content: z.string().trim().min(1).max(1_000),
  restored: z.boolean().optional(),
});

export type Memory = {
  id: string;
  kind: (typeof memoryKinds)[number];
  content: string;
  source: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
};

export async function listMemories(ownerId: string) {
  return asUser(ownerId, (tx) => tx<Memory[]>`
    select id, kind, content, source, created_at, updated_at from public.memories
    where owner_id = ${ownerId} order by created_at desc, id desc`);
}

export async function createMemory(ownerId: string, input: z.infer<typeof memoryInput>) {
  const [memory] = await asUser(ownerId, (tx) => tx<Memory[]>`
    insert into public.memories (owner_id, agent_id, kind, content, source)
    select ${ownerId}, id, ${input.kind}, ${input.content}, ${tx.json({ kind: input.restored ? "restored" : "manual" })}
    from public.agents where owner_id = ${ownerId}
    returning id, kind, content, source, created_at, updated_at`);
  return memory ?? null;
}

export async function editMemory(ownerId: string, id: string, input: z.infer<typeof memoryInput>) {
  const [memory] = await asUser(ownerId, (tx) => tx<Memory[]>`
    update public.memories set kind = ${input.kind}, content = ${input.content}
    where owner_id = ${ownerId} and id = ${id}
    returning id, kind, content, source, created_at, updated_at`);
  return memory ?? null;
}

export async function forgetMemory(ownerId: string, id: string) {
  const [memory] = await asUser(ownerId, (tx) => tx<Memory[]>`
    delete from public.memories where owner_id = ${ownerId} and id = ${id}
    returning id, kind, content, source, created_at, updated_at`);
  return memory ?? null;
}

export async function forgetAllMemories(ownerId: string) {
  const rows = await asUser(ownerId, (tx) => tx`
    delete from public.memories where owner_id = ${ownerId}`);
  return rows.count;
}
