import { asService, sql } from "../src/lib/db/client";
import { loadEnv } from "./load-env";

loadEnv();
const url = URL.parse(process.env.DATABASE_URL ?? "");
if (process.env.ASCENDANT_LOCAL_DB !== "1" || !url || !["postgres:", "postgresql:"].includes(url.protocol)
  || !["127.0.0.1", "[::1]"].includes(url.hostname) || url.search || url.hash) {
  throw new Error("Synthetic seed requires ASCENDANT_LOCAL_DB=1 and a loopback Postgres URL");
}

try {
  await asService(async (tx) => {
    for (const [index, persona] of ["A", "B", "C"].entries()) {
      const suffix = String(index + 1).padStart(12, "0");
      const id = `410a0aab-9658-4de2-ae51-${suffix}`;
      const chatId = `59a712ab-79ca-463a-aa07-${suffix}`;
      const email = `synthetic-${persona.toLowerCase()}@ascendant.test`;
      const [created] = await tx<{ id: string }[]>`
        insert into auth.users (id, email, raw_user_meta_data)
        values (${id}, ${email}, ${tx.json({ display_name: `Synthetic demo ${persona}` })})
        on conflict (id) do nothing returning id`;
      if (created) {
        await tx`update public.profiles set is_synthetic = true where id = ${id}`;
      }
      const [account] = await tx<{ agent_id: string }[]>`
        select a.id as agent_id from auth.users u
        join public.profiles p on p.id = u.id
        join public.agents a on a.owner_id = u.id
        where u.id = ${id} and u.email = ${email} and p.is_synthetic`;
      if (!account) throw new Error("Synthetic seed identity conflict or missing provisioning trigger");
      await tx`
        insert into public.conversations (id, owner_id, agent_id, title)
        values (${chatId}, ${id}, ${account.agent_id}, ${`Synthetic demo ${persona}: verification practice`})
        on conflict (id) do nothing`;
      const [chat] = await tx`select id from public.conversations where id = ${chatId} and owner_id = ${id} and agent_id = ${account.agent_id}`;
      if (!chat) throw new Error("Synthetic seed conversation identity conflict");
      await tx`
        insert into public.messages (conversation_id, owner_id, role, content, metadata, client_id)
        values (${chatId}, ${id}, 'user', 'Synthetic fixture: practice checking an authoritative status before marking a task done.',
                ${tx.json({ synthetic: true, source: "local_seed" })}, 'synthetic-seed-v1')
        on conflict (conversation_id, client_id) do nothing`;
    }
  });
  console.log("Seeded local synthetic demo identities and fixture messages (no login credentials or live results).");
} finally {
  await sql().end();
}
