-- Frozen baseline versions every agent starts from.
insert into public.policy_versions (id, owner_id, scope, kind, feature_schema, status, summary)
values
  ('baseline', null, 'baseline', 'neural', 'asc-feat-v1', 'promoted', '{"description":"Frozen baseline: the proposer''s preferred action. No learned weights."}'),
  ('pb-0', null, 'baseline', 'playbook', null, 'promoted', '{"lessons":[]}')
on conflict (id) do nothing;

-- Provision profile + agent + limits + assignment for every new auth user (Supabase and local).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare a uuid;
begin
  insert into public.profiles (id, display_name)
    values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, ''), '@', 1)))
    on conflict (id) do nothing;
  insert into public.agents (owner_id) values (new.id) on conflict (owner_id) do nothing returning id into a;
  if a is not null then
    insert into public.spending_limits (agent_id, owner_id) values (a, new.id);
    insert into public.policy_assignments (agent_id, owner_id, policy_version, playbook_version) values (a, new.id, 'baseline', 'pb-0');
    insert into public.consents (owner_id, kind, granted) values (new.id, 'collective_synthetic', false), (new.id, 'collective_real_errands', false);
  end if;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
