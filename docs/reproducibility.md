# Reproduce and record results

Always capture the exact Git commit, lockfile, Node/Postgres/browser versions, fixture or provider mode, and command exits. This document is a checklist, not a claim that a run occurred.

| Purpose | Command or artifact | Interpretation |
| --- | --- | --- |
| Static verification | `npm run lint`, `npx tsc --noEmit`, `npm run build` | Record each exit; a build is not a deploy. |
| Test suite | `npm test`; enable `ASCENDANT_TEST_POSTGRES=1` and set `ASCENDANT_TEST_DATABASE_URL` for real database tests | Record per-suite pass, skip, and todo counts. CI creates a local Postgres service. No external live credentials are needed. |
| Browser | `npx playwright install chromium`, `npm run test:e2e` | Record viewport, browser build, theme and motion, routes verified, and skipped flows. Screenshots are evidence only of the screens captured. |
| Synthetic worlds | `npx tsx scripts/smoke-worlds.ts` | Heuristic policy on synthetic fixtures. No external execution or benchmark grade. |
| Local seed | `npm run db:seed` with the documented local mode | Synthetic identities and messages only; no real accounts, endorsements, actions, or measured results. |
| Dream / collective | Record input spec, feature/reward versions, seeds, incumbent/candidate IDs and artifact SHA, dataset manifest, paired per-arm results, and promotion verdict | Use the same eligible action set and disjoint evaluation partitions. Record rejections and negative or inconclusive results without censoring. |
| Official benchmark | Record upstream commit, adapter commit, task IDs and repeats, raw verifier outputs, failures and cost, and separate public/ablation/holdout manifests | Do not alter the upstream grader, consume hidden benchmark data, or substitute fixture scores for official scores. |
| Live organizer chore | Record the mandate/caps, worker build, provider/model configuration names, task ID, VM ID, browser session and authorized replay, correlated trace, and authoritative outcome | Never include secrets or private logs. No rehearsal on a fixture replaces a fresh chore, and partial provider readiness does not count as completion. |

Before release, attach the actual reproducibility outputs to the [judging matrix](judging.md), not just this procedure. Keep raw private traces and provider credentials out of Git.
