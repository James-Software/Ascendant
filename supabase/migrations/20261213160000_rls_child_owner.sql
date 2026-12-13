alter policy conversations_ins on public.conversations
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = conversations.agent_id and a.owner_id = conversations.owner_id)
  );
alter policy conversations_upd on public.conversations
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = conversations.agent_id and a.owner_id = conversations.owner_id)
  );

alter policy messages_ins on public.messages
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.owner_id = messages.owner_id)
  );
alter policy messages_upd on public.messages
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.owner_id = messages.owner_id)
  );

alter policy memories_ins on public.memories
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = memories.agent_id and a.owner_id = memories.owner_id)
  );
alter policy memories_upd on public.memories
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = memories.agent_id and a.owner_id = memories.owner_id)
  );

alter policy dream_templates_ins on public.dream_templates
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = dream_templates.agent_id and a.owner_id = dream_templates.owner_id)
  );
alter policy dream_templates_upd on public.dream_templates
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = dream_templates.agent_id and a.owner_id = dream_templates.owner_id)
  );

alter policy dream_schedules_ins on public.dream_schedules
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = dream_schedules.agent_id and a.owner_id = dream_schedules.owner_id) and
    exists (select 1 from public.dream_templates t where t.id = dream_schedules.template_id and t.owner_id = dream_schedules.owner_id)
  );
alter policy dream_schedules_upd on public.dream_schedules
  with check (
    owner_id = (select auth.uid()) and
    exists (select 1 from public.agents a where a.id = dream_schedules.agent_id and a.owner_id = dream_schedules.owner_id) and
    exists (select 1 from public.dream_templates t where t.id = dream_schedules.template_id and t.owner_id = dream_schedules.owner_id)
  );

do $migration$
declare
  seq name;
begin
  for seq in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'S'
       and exists (
         select 1 from pg_catalog.pg_depend d
          where d.classid = 'pg_catalog.pg_class'::regclass and d.objid = c.oid
            and d.refclassid = 'pg_catalog.pg_class'::regclass and d.refobjsubid > 0 and d.deptype = 'i'
       )
  loop
    execute format('revoke usage, select, update on sequence public.%I from anon, authenticated', seq);
  end loop;
end
$migration$;
