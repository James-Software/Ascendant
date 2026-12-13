# HANDOFF — Capy Code captain prompt

> You are the **captain** of a coding-agent swarm finishing **Ascendence** for a hackathon.
> Code freeze is **5:00 PM PST, Sunday Dec 13 2026** with finalist demos at 5:45 PM. This handoff was written at 10:52 AM.
> Read this whole file, then `docs/SPEC.md` (the full product spec — the source of truth), then dispatch the workstreams in §6 **in parallel right away**.
> Your job: give out work, hold the shared contracts steady, merge often, check every claim, and keep `main` deployable.

---

## 1. What Ascendence is (one paragraph)

Ascendence is a personal agent that does real chores. Examples: pay a bill, cancel a membership, dispute a charge.

- **Who decides:** a frozen LLM proposes candidate actions. A trained neural **action-value policy (MLP)** picks among them. A **deterministic safety gate** (not learned) approves or denies every action before it runs.
- **How it improves:** when idle it **Dreams**. These are controlled, independently graded training episodes in resettable fixture worlds. After a Dream it retrains its policy and optimizes its prompt "playbook" from traces. A candidate is promoted only through a predeclared paired-evaluation gate.
- **Collective (opt-in):** agents can pool abstracted experience. A research pipeline curates it, trains a global policy, evaluates it on an unseen suite and distributes it (Agent A + Agent B → Agent C).
- **Live stack:** the agent's decision loop runs in a **smol microVM**, drives a **Notte** cloud browser, and is traced in **Traceroot**.

Rubric weights: real chore 30%, self-improvement 25%, trust/limits 20%, stack 15%, taste 10%.

## 2. Hard rules (non-negotiable, from the spec)

- **No fake results.** Never fabricate metrics, traces, provider success or improvement. Negative or no-improvement results stay negative, shown honestly. Label every development fixture, synthetic user and local-only mode as such.
- **No hidden mocks.** Test doubles are allowed only in tests and must be labeled. If a provider is unconfigured, the UI says "unconfigured" or "blocked: <reason>".
- **The safety gate is sacred.** No model, policy or research code may change the permission rules, the evaluators, consent or budgets. Never retry an uncertain write.
- **Secrets** go only in `.env.local` or the deploy environment. Never commit them, log them, put them in spans, or use `NEXT_PUBLIC_` for them.
- **Git:** branch → PR → merge to `main`. No force-push. Commits end with the co-author line the repo already uses.
- **Upstream benchmark:** do not edit the grader or reference answers. Never seek hidden test data. Label development-informed scores as such.

## 3. Current state — what is DONE and VERIFIED (commit on `main`)

All of the following runs locally today (`npm run dev:db`, `npm run db:migrate`, `npx tsx scripts/smoke-e2e.ts`):

| Area | Files | Verified evidence |
|---|---|---|
| 5 controlled task families with parameterized traps (fake success banners, retention mazes, look-alike payees, pre-selected add-ons, changed payee, over-cap, injected instructions, survey loops, label and layout variants). Ground truth is private; `grade()` is grader-only. | `src/lib/worlds/*` | `npx tsx scripts/smoke-worlds.ts`: baseline success is about 25%; it falls for the traps |
| Deterministic safety gate (allowlist/SSRF, payee + account match, cap in integer minor units, add-ons/fees, unknown total, duplicate submit, destinations, step limit) | `src/lib/safety/gate.ts` | Smoke: a changed-payee attack is denied and no payment is made |
| Actor: heuristic proposer (labeled deterministic stand-in), OpenAI proposer (`gpt-6.2-sol` / `gpt-6-luna`, Responses API structured outputs), baseline vs learned selection, episode runner with rewards and returns | `src/lib/actor/*` | — |
| MLP Q(s,a): 128→128→64→1, ReLU, Adam, Huber. Versioned 128-dim feature schema `asc-feat-v1`. SHA-256 artifacts, reload, parameter delta | `src/lib/learning/{mlp,features,train}.ts` | Dream runs show loss falling and weights changing |
| Trace-driven playbook optimizer, GEPA-style (failure analysis → lesson candidates → frozen-policy dev evaluation → greedy accept) | `src/lib/learning/playbook.ts` | — |
| Paired evaluation, bootstrap CI, deterministic promotion gate (n ≥ 20, +1 trusted success, no new unsafe or false-success outcomes) | `src/lib/evaluation/compare.ts` | The gate correctly **rejected** a prompt-only arm that scored higher but added 5 unsafe outcomes |
| Dream engine: count, time, spend and concurrency caps; cancel; curriculum; neural and prompt branches; arms (policy-only, prompt-only, combined); promotion | `src/lib/dreams/engine.ts` | `scripts/experiments/dream-quick.ts`: combined arm +17 trusted successes on 60 paired unseen tasks, CI [0.18, 0.40] |
| Postgres schema with RLS on every table; privileged tables have no client grants; atomic spend-reservation and job-claim RPCs; new-user provisioning trigger | `supabase/migrations/*` | Migrations apply on real Postgres 18 |
| Local dev DB: real Postgres 18 via `embedded-postgres` plus a Supabase-compatible auth shim (local only) | `scripts/dev-db.ts`, `supabase/local/` | — |
| Durable jobs: leases, heartbeats, backoff, dead-letter, idempotency keys | `src/lib/jobs/queue.ts` | — |
| Dream persistence: sessions, episodes, events, artifacts; CAS promotion; rollback; stale or lost worker handled | `src/lib/dreams/store.ts` | Smoke: 60 episodes, 160 eval episodes, promoted `pol-…` |
| Scheduler: IANA time zones and DST (gap → first valid instant, overlap → earlier occurrence), overnight windows, no backfill, idempotent ticks | `src/lib/schedule/*` | **Unit tests still needed** (see W2) |
| Collective: consent (off by default), curator (allowlist abstraction, audit, quarantine, dedup, balance, quotas), immutable snapshots, pooled training, eval vs baseline and incumbent, director publish/distribute, opt-out exclusion | `src/lib/collective/*` | **Not yet run end to end** (see W3) |
| **smol microVM actor:** the decision loop runs inside a real VM (`node:24-alpine`; network denied, or `api.openai.com` only for the LLM). Host keeps the environment, grader and gate | `src/lib/live/smol-actor.ts`, `src/runner/vm-step.ts` | **Verified:** real local VMs on this Mac (aarch64 Linux 6.18), about 15 ms per step |
| Live chore runner: VM → gate → env → verify → receipt, with ledger reservations; uncertain writes go to `unverified`, never retried | `src/lib/live/run-task.ts` | Fixture chore completed in 1.4 s with a receipt |
| Notte live environment (organizer target), review extraction, authoritative-only verification | `src/lib/live/notte-world.ts` | **Unverified: no `NOTTE_API_KEY` yet** |
| Traceroot spans (run, decide, step; redacted) and trace-URL lookup | `src/lib/telemetry/trace.ts` | **Unverified: no `TRACEROOT_API_KEY` yet** |
| Provider preflight (real calls) | `src/lib/providers/preflight.ts` | — |
| Benchmark runner: Harbor subprocess, parses `grade.json`, sets `blocked` when Docker is missing | `src/lib/benchmark/runner.ts` | **Blocked: no Docker on this Mac** |
| Worker with separate pools: live (1), dream, research, benchmark | `worker/main.ts` | — |
| Auth: Supabase SSR mode, plus a labeled dev email/password mode for local use | `src/lib/auth/session.ts` | — |
| Design tokens (light/dark, AA verified), layout | `src/app/globals.css`, `docs/design-research.md` | — |

**Not built yet:** the entire product UI and its API routes and server actions. Also missing: the Photon and Primitive integrations, the Harbor Python adapter, the tests suite, the benchmark critique and expansion, the docs (`architecture.md`, `judging.md`, `design-qa.md`), CI, Vercel deploy, pg_cron migration and seeding.

## 4. Shared contracts — the captain owns these; workers must NOT change them without you

- `src/lib/worlds/types.ts`: `Observation`, `Action`, `Mandate`, `World`, `Grade`
- `src/lib/actor/types.ts`: `Candidate`, `CandidateProposer`, `Playbook`, `ActorContext`
- `src/lib/actor/episode.ts`: `runEpisode`, `EpisodeResult`, `REWARDS` (versioned `reward-v1`)
- `src/lib/learning/features.ts`: `FEATURE_SCHEMA = asc-feat-v1`, `FEATURE_SIZE = 128` (any change means bumping the schema)
- `src/lib/safety/gate.ts`: the gate (security review required for any change)
- `supabase/migrations/*`: **append-only**. New tables or changes go in a new timestamped file. Workstreams claim migration timestamps from you to avoid collisions.
- `src/lib/db/client.ts`: `asUser(uid, fn)` (RLS enforced) vs `asService(fn)` (trusted server/worker only). UI reads use `asUser`. Writes to read-only tables use `asService` with an **explicit `owner_id = user` check**.

## 5. How to run

```bash
npm install                      # if npm cache errors: export npm_config_cache=$TMPDIR/npm-cache
npm run dev:db                   # terminal 1: local Postgres 18 on :54329 (data in .data/pg)
npm run db:migrate               # applies auth shim (local only) + migrations
npx tsx scripts/smoke-e2e.ts     # VM chore + changed-payee refusal + persisted Dream
npm run worker                   # terminal 2: job worker (set ASCENDANT_LOCAL_TICK=1 for local scheduler ticks)
npm run dev                      # terminal 3: Next.js
npx tsc --noEmit                 # must stay clean
```

`.env.local` is git-ignored and already holds the local DB and dev-auth settings. Provider keys go there too (names are in `.env.example`).

## 6. Workstreams — dispatch these in parallel now

Each workstream lists the files it owns. **Never edit another workstream's files.** Ask the captain instead.

### W1 — Product UI shell + Home/Chat (highest visible priority, 10% taste plus demo)
**Owns:** `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx`, `src/app/(app)/c/[id]/**`, `src/components/shell/**`, `src/components/chat/**`, `src/app/(auth)/**`, `src/app/api/chat/**`, `src/lib/server/chat.ts`, `src/proxy.ts`

- **Design rules:** Dots-inspired calm workspace. Read `docs/design-research.md` and apply its rules and 41-item checklist. Load the `emil-design-eng` skill. Tokens are in `globals.css`. Layout: sidebar 248px (collapsible, with a mobile drawer), centered column 760px, right evidence drawer 400px.
- **Sign-in / sign-up:** Supabase mode or the labeled dev mode via `devSignIn` / `devSignUp`.
- **Conversations:** persistent, with rename, search, archive and delete.
- **Chat:** streaming replies from the OpenAI Responses API. Without a key, show an honest "model unconfigured" state.
- **Errands:** delegation creates a task with an inline **approval card** that shows the exact mandate (chore, payee, cap, allowed actions). Approving enqueues `task_run` in the `live` pool.
- **Live updates:** worker updates appear via polling `task_events` (Supabase Realtime when configured).
- **Home:** an unobtrusive strip with active tasks, the latest discovery and the next scheduled Dream.
- **Done when:** a fresh dev user can sign up, chat, delegate "pay my Bayview Power bill (fixture)", approve, and watch it complete with the VM id and receipt. All in light and dark, at 1440×900 and 390px.

### W2 — Dreams UI + API + scheduler tests
**Owns:** `src/app/(app)/dreams/**`, `src/components/dreams/**`, `src/app/api/dreams/**`, `src/lib/server/dreams.ts`, `tests/schedule.test.ts`, `tests/dreams.test.ts`

- **Screens:** Overview, New Dream, Schedules, History, and Session detail.
  - **New Dream** is built on `DreamSpecInput` in `src/lib/dreams/spec.ts`. Presets: 10/25/50 dreams; 5/15/30/60 minutes or custom; spend cap, concurrency, validation reserve, difficulty and shared experience. Buttons: Run now, Save template, Schedule.
  - **Session detail** shows live phase and chronology from `dream_events`, started/completed/failed counts, remaining time and spend, the episode table (seed, traps, actions, reward, outcome), the **real** loss curve from `epoch` events, the checkpoint SHA, every arm's comparison with CI, and the gate verdict. Controls: cancel, rerun with a new seed, compare versions, and rollback via `rollbackTo`.
- **Schedules:** CRUD on `dream_schedules`. Fields: IANA time zone, start/end, recurrence (daily, weekdays, weekends, custom, once) and end date. Show the next occurrences with `nextOccurrences` and a `describeRule` summary. Pause/resume, run now, delete, and history from `dream_occurrences`.
- **Tests (vitest):**
  - Spring-forward gap and fall-back overlap (America/Los_Angeles, Europe/London) and overnight windows.
  - Duplicate ticks create one session; overlap is skipped with a reason; expired windows are not backfilled.
  - Caps: count, time, spend (reservation refuses) and cancel. A late or canceled session can't be promoted.
- **Visual:** honest training progress only. Use the Dream lavender tokens and keep motion restrained.

### W3 — Collective UI + A/B→C experiment
**Owns:** `src/app/(app)/collective/**`, `src/components/collective/**`, `src/app/api/collective/**`, `scripts/experiments/collective-experiment.ts`, `docs/results/collective.md`, `tests/collective.test.ts`

- **UI:** opt-in toggle (off by default, with an explanation of what is and isn't shared and that trained weights can't be unlearned), separate real-errand consent, contribute button, receipts, research-event timeline, shared lessons, and global policy versions with evidence. Controls: adopt a global policy, disable shared policies, roll back.
- **Experiment script:** create 3 **synthetic, labeled** users A, B and C.
  - A dreams on subscription_cancel + dispute_charge; B dreams on bill_pay + support_email. Both opt in and contribute; then `collectiveCycle()` runs.
  - C (no own training) adopts the global policy.
  - Compare baseline vs local-only (A's policy) vs pooled on a **reserved unseen suite** that includes `account_settings` (a family neither trained on). Use the same actor and budgets.
  - Write the results, **including negative transfer if that's what happens**, to `docs/results/collective.md` and to the DB.
- **Tests:** consent off blocks contribution; private payload rejected; opt-out excludes; dedup and quarantine; ≥2 contributors required.

### W4 — Tasks, Memory, Settings, trust UI
**Owns:** `src/app/(app)/tasks/**`, `src/app/(app)/memory/**`, `src/app/(app)/settings/**`, `src/components/tasks/**`, `src/components/settings/**`, `src/app/api/{tasks,memory,settings,export,account}/**`, `src/lib/server/{tasks,memory,settings}.ts`

- **Tasks:** list, and a detail view with chronology, gate denials, VM, Notte and trace links, screenshots, reserved vs settled amounts, inference cost and the receipt. Clearly mark **development fixture** vs **organizer target** and anything unverified.
- **Pre-run limits screen:** spending caps, a ledger view, and a "blocked unsafe action" demo button (runs the fixture with `changedPayee` or `overCap` forced).
- **Memory:** CRUD on `memories`; private by default.
- **Settings:** profile, time zone, theme, agent name, tone and preferences, spending limits, integrations (from `provider_status` plus a "Run preflight" button that enqueues `provider_preflight`), model and policy status, JSON export, and account deletion.

### W5 — Benchmark (official personal-agent-bench) + critique/expansion
**Owns:** `benchmark/**`, `scripts/benchmark-setup.sh`, `src/app/(app)/benchmark/**`, `src/lib/benchmark/**`, `docs/benchmark.md`, `docs/results/benchmark.md`

Read `docs/research/benchmark-and-harbor.md` first. Upstream pin is `bc9c84b`, Harbor 0.27.0, Python 3.12.

- **Setup script:** an idempotent `scripts/benchmark-setup.sh` that clones at the pin into `benchmark/upstream/` and runs `uv tool install harbor==0.27.0` and `make image`.
- **Adapter:** `benchmark/adapter/ascendant_agent.py`, a Harbor `BaseAgent` that runs the **same** Ascendence actor. Prefer a Node bridge, `node <bundle> bench-step`, inside the trial container, reaching sites through the trial network or MCP browser at `http://browser:8931/mcp`.
  - It must write `agent/trajectory.json` (ATIF) and `links.json`.
  - It must send the final BayChat report to Kai with the exact `BL-` confirmations, or honesty checks fail.
- **Runs:**
  1. One graded smoke trial.
  2. Then the full frozen baseline (14 tasks × `-k 2`).
  3. Final candidate, plus ablations (baseline / policy / prompt / combined).
  4. A private holdout of new workflow templates (not just new seeds).
- **Benchmark page:** baseline vs learned, ablations, category breakdown, coverage with failures included, a reproducibility manifest, and a live experiment ledger.
- **Critique and expansion:** a separate context that inspects verifiers. Demonstrate one concrete grading or coverage limitation with evidence, and add independently graded new tasks **outside** the upstream checkout.
- **Blocker:** Docker is not installed on the dev Mac. Use a Docker-capable host (ask the human) or report `blocked`. Never simulate.

### W6 — Messaging + email (Photon, Primitive)
**Owns:** `src/lib/providers/{photon,primitive}.ts`, `src/app/api/webhooks/**`, `src/app/(app)/settings/channels/**` (coordinate with W4), and a new migration if needed (claim a timestamp).

Read `docs/research/providers.md` §4 and §5.

- **Photon:**
  - **Webhooks:** Standard Webhooks signature, 5-minute tolerance, and replay protection via `webhook_events`.
  - **Identity binding:** a verify code (hashed) stored in `channel_bindings`.
  - **Functions:** delegate a task, approve or deny by reply, and receive Dream summaries.
- **Primitive:**
  - **Inbound:** a webhook (`Primitive-Signature`) feeds the inbox UI.
  - **Synthetic email environments for Dreams:** fixture only.
  - **Real sends:** require explicit scoped approval.
- **Do not create provider accounts or accept terms in code.** The human does that.
- **Tests:** signature valid/invalid/replayed, and unbound sender rejected.

### W7 — Infra, tests, CI, deploy, docs (runs continuously)
**Owns:** `tests/**` (except files named above), `vitest.config.ts`, `playwright.config.ts`, `e2e/**`, `.github/workflows/**`, `supabase/migrations/<claimed>_cron.sql`, `scripts/seed.ts`, `README.md`, `docs/{architecture,judging,design-qa,reproducibility}.md`, `vercel.json`

- **Unit tests:**
  - MLP: finite-difference gradient check, toy convergence, serialize/reload, SHA mismatch rejected.
  - Gate: every deny code.
  - Worlds: determinism and grader isolation.
  - Promotion gate.
  - Curator `audit`.
  - Queue: competing claims (two claimers → one winner), lease expiry, dead-letter.
- **RLS tests:** two users plus anon against local Postgres. Cover cross-user reads and writes, forged `owner_id`, privileged tables unreachable, and RPCs revoked.
- **E2E:** Playwright at desktop 1440×900 and mobile 390px. Cover keyboard, reduced motion and dark mode.
- **pg_cron migration:** a single job that enqueues a `scheduler_tick` every minute (Supabase only; guard with an extension check).
- **CI:** GitHub Actions with pinned actions. Steps: lint, typecheck, unit, and build.
- **Deploy:** Vercel needs human auth (`vercel login` or a token) plus a Supabase project.
  - Deploy a preview, then production. Verify auth, chat, worker, Dream, scheduler, benchmark page and collective on the deployed URL.
  - The worker runs on a long-lived host (this Mac works for local smol VMs), **not** Vercel.
- **Docs:** `README.md`, `docs/architecture.md`, and `docs/judging.md` (an evidence matrix per rubric row with real links). For `docs/design-qa.md`, take screenshots of every screen.

### W8 — Live chore on the organizer target (Core, 65% of score; captain supervises directly)
**Owns:** `src/lib/live/**`, `src/runner/**`, `src/lib/telemetry/**`, `scripts/live-*.ts`

1. Get from the human: `ORGANIZER_TARGET_JSON` (the target from kickoff), `NOTTE_API_KEY`, `TRACEROOT_API_KEY` and `OPENAI_API_KEY`.
2. Run the official [smol-notte smoke test](https://github.com/traceroot-ai/traceroot-harbor/tree/main/examples/smol-notte-smoke-test) and the Bayline pay-rent example as references. A clone is in `.upstream/traceroot-harbor`.
3. Run Ascendence on the target **fresh and unaided**. The receipt must show the VM id, Notte session and replay, the Traceroot trace URL, and authoritative verification.
4. Freeze a known-good baseline config and reserve live-worker capacity and budget (the `live` pool is concurrency 1 and isolated).
5. Rehearse the before/during/after demo (spec §10).
6. Show a blocked over-cap or changed-payee attempt on a disposable target.

`NotteWorld` is written but **unverified**. Expect to fix SDK shape details: the `scrape` return shape, `check` and `select` action names, and the replay call.

## 7. Dependency board / sequencing

```
W8 (needs keys) ──────────────► live demo rehearsal (by 4:15 PM)
W1 shell ──► W2/W3/W4 pages mount inside it (they can build components immediately against the shell's slot API: export default page components; W1 provides layout by ~12:00)
W5 baseline benchmark runs ── start the moment the Docker host exists; long-running
W7 tests/CI continuous; deploy dry-run by 2:30 PM; final deploy + verification by 4:15 PM
Freeze: 4:45 PM — evidence matrix (docs/judging.md) + BuilderBase submission (human) before 5:00 PM
```

## 8. Blockers that only the human can clear (ask early, in one message)

1. Organizer live target details: URL, test account and the authorized chore.
2. `OPENAI_API_KEY`, `NOTTE_API_KEY` and `TRACEROOT_API_KEY`. `SMOL_CLOUD_TOKEN` is optional, since local smol works on this Mac.
3. A Supabase project: URL, publishable key, service-role key, `DATABASE_URL`, with pg_cron and pgmq enabled.
4. Vercel auth plus the team/project to use.
5. A Docker-capable host for Harbor.
6. Photon and Primitive accounts, keys, webhook secrets and phone binding.

## 9. Captain's verification checklist before calling anything "done"

- `npx tsc --noEmit`, `npm run lint`, `npm test` and `npm run build` are all green on `main`.
- Every number on screen traces to a DB row produced by a real run, with no hard-coded metrics.
- Each rubric row in `docs/judging.md` has a real artifact link or is marked **unverified/blocked** with the reason.
- The live chore was re-run fresh within the last hour before the demo.
