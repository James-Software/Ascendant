# Ascendence

Ascendence is a personal agent for authorized chores. It can practice under bounded budgets in synthetic Dreams, evaluate candidate policies against an incumbent, and share abstract lessons only with consent. The model’s weights are frozen; the learned policy and playbook are versioned separately.

## Run locally

Use Node.js 22+ (CI uses 24), npm, and PostgreSQL. The local database uses a minimal Supabase auth shim and is not a production configuration.

1. Run `npm ci` and copy `.env.example` to `.env.local`.
2. Start `npm run dev:db` if local Postgres is not already listening on `127.0.0.1:54329`. Set `DATABASE_URL` to the local `ascendant` database and set `ASCENDANT_LOCAL_DB=1`, `ASCENDANT_DEV_AUTH=1`, and a private `ASCENDANT_SESSION_SECRET` of at least 32 characters in `.env.local`. Do not set the Supabase browser variables for this mode.
3. Run `npm run db:migrate`. Optionally run `npm run db:seed` for three labelled, local-only synthetic identities and sample messages. Seeding is idempotent, does not create passwords, and does not set consent or create completed tasks.
4. Run `npm run dev` and open [localhost:3000](http://localhost:3000). Run `ASCENDANT_LOCAL_TICK=1 npm run worker` in a separate terminal to enable local scheduling. Use one local scheduler source; its minute keys deduplicate repeated ticks.

Keep private values out of Git, screenshots, and logs. Never use the local auth shim or local ticker to configure a hosted environment.

## Verify

```sh
npm run lint
npx tsc --noEmit
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

To enable the Postgres tests locally, set `ASCENDANT_TEST_POSTGRES=1` and supply `ASCENDANT_TEST_DATABASE_URL` as a loopback-only Postgres URL with database-creation rights. The harness uses fresh disposable databases, not the application's tables. CI supplies its own Postgres instance and runs these tests automatically.

For the authenticated browser fixture, create a disposable loopback database named `ascendant_e2e_*`. Apply the local migrations to that database, then provide its URL as `ASCENDANT_E2E_DATABASE_URL` to Playwright. The suite creates synthetic users in it; do not point it at a real or shared application database. Without it, only the no-database browser cases run. See [design QA](docs/design-qa.md) for coverage and skips.

The [architecture and deploy runbook](docs/architecture.md) describes Supabase, Vercel, and the separate worker host. See [reproducibility](docs/reproducibility.md) for evidence rules and [judging evidence](docs/judging.md) for verified and blocked claims.
