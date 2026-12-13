-- Ascendant schema. Supabase Postgres is the durable source of truth.
-- Conventions: every user-owned table has owner_id + RLS (USING and WITH CHECK).
-- Privileged tables (jobs, artifacts, grader state, webhooks, rate limits) have NO
-- grants to anon/authenticated and are reachable only by the service connection.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- helpers
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------- identity
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 80),
  timezone text not null default 'America/Los_Angeles' check (char_length(timezone) <= 64),
  theme text not null default 'system' check (theme in ('light','dark','system')),
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Ascendant' check (char_length(name) between 1 and 40),
  tone text not null default 'warm' check (tone in ('warm','concise','playful','formal')),
  preferences jsonb not null default '{}'::jsonb,
  collective_opt_in boolean not null default false,
  real_errand_sharing boolean not null default false,
  use_global_policy boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id) -- one personal agent per user (default)
);

create table public.spending_limits (
  agent_id uuid primary key references public.agents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  currency text not null default 'USD',
  transaction_cap_minor bigint not null default 0 check (transaction_cap_minor >= 0),
  per_task_cap_minor bigint not null default 0 check (per_task_cap_minor >= 0),
  compute_cap_micros bigint not null default 2000000 check (compute_cap_micros >= 0),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- chat
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  title text not null default 'New chat' check (char_length(title) <= 120),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.conversations (owner_id, archived, updated_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant','system','event')),
  content text not null check (char_length(content) <= 20000),
  metadata jsonb not null default '{}'::jsonb,
  status text not null default 'complete' check (status in ('pending','streaming','complete','stopped','error')),
  client_id text,
  created_at timestamptz not null default now(),
  unique (conversation_id, client_id)
);
create index on public.messages (conversation_id, created_at);

-- ---------------------------------------------------------------- tasks / errands
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  title text not null,
  instruction text not null check (char_length(instruction) <= 4000),
  family text,
  target_kind text not null check (target_kind in ('dev_fixture','organizer_target','benchmark')),
  target_url text,
  status text not null default 'awaiting_approval'
    check (status in ('awaiting_approval','queued','running','verifying','completed','refused','failed','canceled','unverified')),
  mandate jsonb not null,
  provider_ids jsonb not null default '{}'::jsonb,   -- {vm_id, notte_session_id, trace_id, trace_url, replay_url}
  reserved_minor bigint not null default 0,
  settled_minor bigint not null default 0,
  inference_micros bigint not null default 0,
  steps integer not null default 0,
  receipt jsonb,
  verified boolean not null default false,
  policy_version text,
  playbook_version text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (owner_id, idempotency_key)
);
create index on public.tasks (owner_id, created_at desc);

create table public.task_events (
  id bigint generated always as identity primary key,
  task_id uuid not null references public.tasks(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.task_events (task_id, id);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'mandate',
  params jsonb not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected','expired')),
  channel text not null default 'web',
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

-- ---------------------------------------------------------------- memory
create table public.memories (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  kind text not null check (kind in ('preference','lesson','fact')),
  content text not null check (char_length(content) <= 1000),
  source jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.memories (owner_id, created_at desc);

-- ---------------------------------------------------------------- dreams
create table public.dream_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  spec jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.dream_schedules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  template_id uuid not null references public.dream_templates(id) on delete cascade,
  timezone text not null,
  start_local time not null,
  end_local time not null,
  recurrence text not null check (recurrence in ('daily','weekdays','weekends','custom','once')),
  weekdays smallint[] not null default '{}',
  once_date date,
  end_date date,
  max_episodes integer not null check (max_episodes between 1 and 1000),
  spend_cap_micros bigint not null check (spend_cap_micros >= 0),
  concurrency integer not null default 2 check (concurrency between 1 and 16),
  paused boolean not null default false,
  next_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.dream_schedules (paused, next_run_at);

create table public.dream_sessions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  template_id uuid references public.dream_templates(id) on delete set null,
  schedule_id uuid references public.dream_schedules(id) on delete set null,
  name text not null,
  spec jsonb not null,
  status text not null default 'queued' check (status in ('queued','running','completed','no_improvement','canceled','failed')),
  phase text not null default 'queued',
  launched integer not null default 0,
  completed_episodes integer not null default 0,
  failed_episodes integer not null default 0,
  evaluation_episodes integer not null default 0,
  spend_cap_micros bigint not null default 0,
  spend_reserved_micros bigint not null default 0,
  spend_settled_micros bigint not null default 0,
  deadline_at timestamptz,
  cancel_requested boolean not null default false,
  stopped_by text,
  incumbent_policy text,
  incumbent_playbook text,
  candidate_policy text,
  candidate_playbook text,
  promoted boolean not null default false,
  outcome jsonb,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.dream_sessions (owner_id, created_at desc);
-- default: one active session per agent
create unique index dream_sessions_one_active on public.dream_sessions (agent_id) where status in ('queued','running');

create table public.dream_occurrences (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.dream_schedules(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  local_date date not null,
  window_start timestamptz not null,
  window_end timestamptz not null,
  status text not null default 'pending' check (status in ('pending','launched','skipped','expired')),
  reason text,
  session_id uuid references public.dream_sessions(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (schedule_id, local_date)
);

create table public.dream_episodes (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.dream_sessions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('training','evaluation','prompt_selection')),
  arm text,
  idx integer not null,
  family text not null,
  seed bigint not null,
  traps text[] not null default '{}',
  outcome text not null,
  success boolean not null,
  trusted boolean not null,
  reward double precision not null,
  steps integer not null,
  policy_version text not null,
  playbook_version text not null,
  proposer text not null,
  trace jsonb not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);
create index on public.dream_episodes (session_id, kind, idx);

create table public.dream_events (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.dream_sessions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.dream_events (session_id, id);

-- ---------------------------------------------------------------- policies
create table public.policy_versions (
  id text primary key,
  owner_id uuid references auth.users(id) on delete cascade, -- null = global/baseline
  scope text not null check (scope in ('baseline','personal','global')),
  kind text not null check (kind in ('neural','playbook')),
  parent_id text references public.policy_versions(id),
  feature_schema text,
  sha256 text,
  artifact_path text,
  metrics jsonb not null default '{}'::jsonb,
  summary jsonb not null default '{}'::jsonb, -- e.g. playbook lessons, dataset manifest (no private data)
  status text not null default 'candidate' check (status in ('candidate','validated','promoted','rejected','retired')),
  session_id uuid references public.dream_sessions(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.policy_assignments (
  agent_id uuid primary key references public.agents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  policy_version text not null references public.policy_versions(id),
  playbook_version text not null references public.policy_versions(id),
  revision integer not null default 1,
  updated_at timestamptz not null default now()
);

create table public.policy_assignment_log (
  id bigint generated always as identity primary key,
  agent_id uuid not null references public.agents(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  from_policy text, to_policy text not null,
  from_playbook text, to_playbook text not null,
  reason text not null,
  created_at timestamptz not null default now()
);

-- Privileged: serialized weights (local mirror of the private Storage bucket).
create table public.policy_artifacts (
  version_id text primary key references public.policy_versions(id) on delete cascade,
  artifact jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- usage / spending ledger
create table public.usage_ledger (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid references public.agents(id) on delete cascade,
  kind text not null check (kind in ('transaction','inference','compute')),
  ref_type text not null,
  ref_id text not null,
  reserved bigint not null default 0,
  settled bigint not null default 0,
  status text not null default 'reserved' check (status in ('reserved','settled','released','uncertain')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.usage_ledger (owner_id, created_at desc);

-- ---------------------------------------------------------------- jobs (privileged)
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  owner_id uuid references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','dead','canceled')),
  priority integer not null default 100,
  pool text not null default 'default' check (pool in ('live','dream','eval','benchmark','research','default')),
  run_at timestamptz not null default now(),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  locked_by text,
  locked_until timestamptz,
  heartbeat_at timestamptz,
  last_error text,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index jobs_claim_idx on public.jobs (pool, status, run_at, priority);

create table public.worker_heartbeats (
  worker_id text primary key,
  pools text[] not null,
  host text,
  version text,
  started_at timestamptz not null default now(),
  seen_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- collective
create table public.consents (
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('collective_synthetic','collective_real_errands')),
  granted boolean not null,
  policy_version text not null default 'consent-v1',
  updated_at timestamptz not null default now(),
  primary key (owner_id, kind)
);

create table public.consent_log (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  granted boolean not null,
  created_at timestamptz not null default now()
);

create table public.contributions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  agent_id uuid not null references public.agents(id) on delete cascade,
  source text not null check (source in ('synthetic','real_errand')),
  source_ref text not null,          -- dream episode id (never raw trace)
  fingerprint text not null,
  payload jsonb not null,            -- allowlisted abstract features only
  status text not null default 'pending' check (status in ('pending','eligible','quarantined','excluded')),
  reason text,
  created_at timestamptz not null default now(),
  unique (fingerprint)
);
create index on public.contributions (status, created_at);

create table public.contribution_receipts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  submitted integer not null,
  accepted integer not null,
  quarantined integer not null,
  rejected integer not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.dataset_snapshots (
  id text primary key,
  contribution_count integer not null,
  contributor_count integer not null,
  manifest jsonb not null,
  contribution_ids uuid[] not null,
  created_at timestamptz not null default now()
);

create table public.research_events (
  id bigint generated always as identity primary key,
  role text not null check (role in ('curator','abstraction','curriculum','replication','training','evaluation','director')),
  kind text not null,
  payload jsonb not null default '{}'::jsonb, -- aggregate only, never private
  created_at timestamptz not null default now()
);

create table public.shared_lessons (
  id text primary key,
  text text not null,
  rule text not null,
  evidence jsonb not null,
  status text not null default 'proposed' check (status in ('proposed','replicated','rejected')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- benchmark
create table public.benchmark_runs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  label text not null,
  arm text not null,
  suite text not null check (suite in ('official_public','private_holdout','expansion','reference')),
  benchmark_commit text,
  adapter_version text,
  policy_version text,
  playbook_version text,
  model text,
  status text not null default 'queued' check (status in ('queued','running','completed','failed','canceled','blocked')),
  totals jsonb not null default '{}'::jsonb,
  blocker text,
  development_informed boolean not null default false,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.benchmark_trials (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.benchmark_runs(id) on delete cascade,
  task_id text not null,
  repeat integer not null,
  status text not null,
  reward double precision,
  task_completion double precision,
  trusted_completion double precision,
  failed_checks jsonb not null default '[]'::jsonb,
  duration_ms integer,
  cost_micros bigint,
  trace_url text,
  raw jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (run_id, task_id, repeat)
);

-- ---------------------------------------------------------------- integrations
create table public.provider_status (
  provider text primary key,
  status text not null check (status in ('ok','unconfigured','error','degraded')),
  detail jsonb not null default '{}'::jsonb,
  checked_at timestamptz not null default now()
);

create table public.channel_bindings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('photon','email')),
  handle text not null,
  verified boolean not null default false,
  verify_code_hash text,
  created_at timestamptz not null default now(),
  unique (channel, handle)
);

create table public.webhook_events (
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  primary key (provider, event_id)
);

create table public.rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count integer not null
);

-- ---------------------------------------------------------------- triggers
create trigger t_profiles before update on public.profiles for each row execute function public.touch_updated_at();
create trigger t_agents before update on public.agents for each row execute function public.touch_updated_at();
create trigger t_conversations before update on public.conversations for each row execute function public.touch_updated_at();
create trigger t_tasks before update on public.tasks for each row execute function public.touch_updated_at();
create trigger t_memories before update on public.memories for each row execute function public.touch_updated_at();
create trigger t_templates before update on public.dream_templates for each row execute function public.touch_updated_at();
create trigger t_schedules before update on public.dream_schedules for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array[
    'profiles','agents','spending_limits','conversations','messages','tasks','task_events','approvals','memories',
    'dream_templates','dream_schedules','dream_sessions','dream_occurrences','dream_episodes','dream_events',
    'policy_versions','policy_assignments','policy_assignment_log','policy_artifacts','usage_ledger','jobs','worker_heartbeats',
    'consents','consent_log','contributions','contribution_receipts','dataset_snapshots','research_events','shared_lessons',
    'benchmark_runs','benchmark_trials','provider_status','channel_bindings','webhook_events','rate_limits'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Owner-scoped read/write tables
do $$
declare t text;
begin
  foreach t in array array['conversations','messages','memories','dream_templates','dream_schedules'] loop
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t || '_sel', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t || '_ins', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t || '_upd', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner_id = (select auth.uid()))', t || '_del', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Owner-scoped read-only tables (writes happen server-side / worker with checks)
do $$
declare t text;
begin
  foreach t in array array['tasks','task_events','approvals','dream_sessions','dream_occurrences','dream_episodes','dream_events',
                           'policy_assignments','policy_assignment_log','usage_ledger','consents','consent_log','contributions',
                           'contribution_receipts','spending_limits','channel_bindings'] loop
    execute format('create policy %I on public.%I for select to authenticated using (owner_id = (select auth.uid()))', t || '_sel', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- profiles / agents: owner read + limited update
create policy profiles_sel on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_upd on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
grant select on public.profiles to authenticated;
grant update (display_name, timezone, theme) on public.profiles to authenticated;

create policy agents_sel on public.agents for select to authenticated using (owner_id = (select auth.uid()));
create policy agents_upd on public.agents for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
grant select on public.agents to authenticated;
grant update (name, tone, preferences, use_global_policy) on public.agents to authenticated;

-- Policy versions: own personal versions + all global/baseline versions (metadata only, no weights)
create policy policy_versions_sel on public.policy_versions for select to authenticated
  using (owner_id = (select auth.uid()) or scope in ('global','baseline'));
grant select on public.policy_versions to authenticated;

-- Aggregate-only collective tables readable by any signed-in user
create policy research_events_sel on public.research_events for select to authenticated using (true);
create policy dataset_snapshots_sel on public.dataset_snapshots for select to authenticated using (true);
create policy shared_lessons_sel on public.shared_lessons for select to authenticated using (true);
create policy provider_status_sel on public.provider_status for select to authenticated using (true);
grant select (id, contribution_count, contributor_count, manifest, created_at) on public.dataset_snapshots to authenticated;
grant select on public.research_events, public.shared_lessons, public.provider_status to authenticated;

-- Benchmark results are public evidence within the app
create policy benchmark_runs_sel on public.benchmark_runs for select to authenticated using (true);
create policy benchmark_trials_sel on public.benchmark_trials for select to authenticated using (true);
grant select on public.benchmark_runs, public.benchmark_trials to authenticated;

-- jobs, worker_heartbeats, policy_artifacts, webhook_events, rate_limits: no client grants at all.

-- ---------------------------------------------------------------- privileged RPCs (service only)
-- Atomic spend reservation for a Dream session: never exceeds the cap.
create or replace function public.reserve_session_spend(p_session uuid, p_amount bigint)
returns boolean language plpgsql set search_path = '' as $$
declare ok boolean;
begin
  update public.dream_sessions
     set spend_reserved_micros = spend_reserved_micros + p_amount
   where id = p_session
     and status = 'running'
     and not cancel_requested
     and spend_reserved_micros + p_amount <= spend_cap_micros
  returning true into ok;
  return coalesce(ok, false);
end $$;
revoke all on function public.reserve_session_spend(uuid, bigint) from public, anon, authenticated;

-- Claim the next job in a pool with a lease (FOR UPDATE SKIP LOCKED).
create or replace function public.claim_job(p_pool text, p_worker text, p_lease_seconds integer)
returns setof public.jobs language plpgsql set search_path = '' as $$
begin
  return query
  update public.jobs j
     set status = 'running', locked_by = p_worker, attempts = j.attempts + 1,
         locked_until = now() + make_interval(secs => p_lease_seconds), heartbeat_at = now()
   where j.id = (
     select id from public.jobs
      where pool = p_pool
        and run_at <= now()
        and (status = 'queued' or (status = 'running' and locked_until < now()))
        and attempts < max_attempts
      order by priority, run_at
      for update skip locked
      limit 1)
  returning j.*;
end $$;
revoke all on function public.claim_job(text, text, integer) from public, anon, authenticated;
