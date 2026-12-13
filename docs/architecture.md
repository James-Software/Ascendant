# Architecture and deployment

## Boundaries

- **Next.js on Vercel:** UI, verified Supabase sessions, bounded request handlers and durable dispatch. The web tier does not execute long-running browser, training, or benchmark jobs.
- **Supabase Postgres:** durable app state, authorization policies, schedules, jobs, policy metadata, and persisted results. Browser roles are scoped by RLS and explicit grants. Never send privileged database access or service keys to the browser. The local auth shim is for offline development only.
- **External worker:** a long-lived compatible host claims jobs transactionally with leases and records outcomes in Postgres. Run separate live and research capacity. The live pool has one slot per worker process; run only one live worker for the demo. The worker is not deployed to Vercel.
- **Actor and grader:** the actor proposes and selects an action from its observation; the deterministic gate checks the user's mandate before execution. Fixture graders read environment state independently of actor claims. Only an authoritative check can substantiate a live completion.
- **Research and artifacts:** candidate weights and playbooks do not replace the incumbent until they pass paired evaluation and the promotion gate. Local checkpoints use the privileged `policy_artifacts` store. Validate Storage policies, evidence retention, and Realtime access on the actual hosted project before using it with real data.

## Scheduler

The Supabase migration registers one named `ascendant-scheduler-tick` job each minute when `pg_cron` is installed. It writes a `scheduler_tick` job to the `research` pool with a UTC minute idempotency key; the worker, not cron, computes due windows and launches Dreams. No browser tab is required. Local Postgres without the extension skips this registration; use `ASCENDANT_LOCAL_TICK=1` on a local worker instead.

The queue does not make live or Dream job failures automatically retryable. An interrupted external write remains uncertain until the target is checked; restarting the worker is not permission to redo it.

## Hosted preview and production runbook

**Blocked on Vercel authorization:** the approved Supabase project is Ascendant (`zupbdwamlwglaftfbdyd`, region `us-west-2`). Its hosted migrations and cron have not been verified in this runbook. This runbook and [`vercel.json`](../vercel.json) are preparation, not evidence of a deploy.

1. Get authorized access to the intended GitHub repository, Vercel team/project and Supabase project. Record the commit and project references; use a separate preview database/project or branch before production.
2. The designated database operator should enable [Supabase Cron](https://supabase.com/docs/guides/cron) **before** applying migrations. Do not apply them concurrently or run a second tracker against a project already managed by the operator. Leave `ASCENDANT_LOCAL_DB` unset. If the cron migration was already recorded with the extension absent, use a reviewed append-only follow-up to register the job; do not rewrite migration history.
3. In the target database, check that `cron.job` shows exactly one active job named `ascendant-scheduler-tick` with schedule `* * * * *`; inspect `cron.job_run_details` and observe fresh research jobs being consumed. Check Supabase security advisors, auth redirect URLs, browser role access, deployed RLS, and any private Storage/Realtime configuration separately.
4. Link the Git repository to the verified Vercel project. Configure `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` as browser-safe values; supply `DATABASE_URL` and any server-only keys through the platform's environment settings. Leave `ASCENDANT_LOCAL_DB`, `ASCENDANT_DEV_AUTH`, `ASCENDANT_ALLOW_DEV_AUTH_IN_PRODUCTION`, and `ASCENDANT_LOCAL_TICK` unset. Do not put provider or service-role secrets in `NEXT_PUBLIC_` variables. For an authorized CLI dry-run, sign in with `vercel login`, run `vercel link` and confirm the selected team/project, then run `vercel pull --environment=preview` and `vercel build` from a clean checkout without local-dev environment files. For a deployment, create a **Preview** for the tested commit first and retain its URL and logs.
5. On an authorized worker host, install the same commit and lockfile, supply the matching database URL and required provider configuration, and launch `npm run worker` under a supervisor. Leave the local tick source disabled. Explicitly check worker heartbeat, then one bounded job through to its persisted result. Validate smol host/runtime compatibility before enabling the live pool.
6. Verify preview auth, chat persistence, approvals and worker completion, bounded Dreams and independent scheduling, benchmark and collective surfaces, and real provider preflight. Missing credentials or an unavailable target remain **unconfigured/blocked**. Only then promote the tested revision to production and repeat checks against the production URL. Keep the prior deployment reference and document any migration compatibility constraints before rollback.

References: [Supabase Cron](https://supabase.com/docs/guides/cron), [Supabase Queues](https://supabase.com/docs/guides/queues) (Ascendence uses its own transactional job table), [Supabase changelog](https://supabase.com/changelog.md), and [Vercel function duration](https://vercel.com/docs/functions/configuring-functions/duration).
