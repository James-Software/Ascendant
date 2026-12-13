do $migration$
begin
  if exists (select 1 from pg_catalog.pg_extension where extname = 'pg_cron') then
    perform cron.schedule(
      'ascendant-scheduler-tick',
      '* * * * *',
      $job$
        insert into public.jobs (kind, pool, idempotency_key, max_attempts)
        values ('scheduler_tick', 'research', 'tick:' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI'), 2)
        on conflict (idempotency_key) do nothing;
      $job$
    );
  end if;
end
$migration$;
