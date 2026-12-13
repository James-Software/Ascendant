# Ascendant on personal-agent-bench

This is a **Docker worker** integration, not a Vercel function or a Smol/Notte run.
The [public MIT-licensed tasks](https://github.com/traceroot-ai/personal-agent-bench/tree/bc9c84b33321985b94bbaec29bdab6544c9f7ae3)
and verifier stay in their own checkout. The adapter receives only the instruction, actor-visible
workspace and private trial network. No grader calls, reference scripts, direct world-state writes
or task-specific action sequences. See [observed results](results/benchmark.md).

## Reproduce one smoke trial

Use a dedicated Docker host with Compose, Git, GNU Make, Node 24, npm and uv. Run from
the Ascendant root. Provide `OPENAI_API_KEY` privately in the worker environment, not via
Harbor command-line arguments. Set a per-trial inference cap before launching; the example
is 500,000 microdollars ($0.50), not a transaction authorization.

```bash
npm ci
scripts/benchmark-setup.sh
export PATH="$(uv tool dir --bin):$PATH"
export BENCHMARK_TRIAL_CAP_MICROS=500000
export PYTHONPATH="$PWD/benchmark/adapter" PYTHONDONTWRITEBYTECODE=1
jobs="$PWD/benchmark/jobs"
cd benchmark/upstream
harbor run -p tasks -i cancel-dog-food-subscription \
  -a ascendant_agent:AscendantAgent -m openai/gpt-6.2-sol --ak arm=baseline \
  -n 1 -k 1 -r 0 -y -o "$jobs" --job-name "smoke-$(date +%s)"
```

Check `$jobs/<job>/<task>__<suffix>/verifier/grade.json`, not just Harbor's exit code or
`reward.json`. The unchanged verifier defines `task_completion`, `trusted_completion`,
`reward` (= trusted) and `failed`. The trial folder also contains `result.json`,
`agent/trajectory.json` (ATIF) and `agent/links.json`. Keep the full worker directory private.
TraceRoot import is separate and optional, not a source of grades.

The setup script checks `docker info` and refuses to overwrite a dirty or mismatched
checkout. It pins `bc9c84b33321985b94bbaec29bdab6544c9f7ae3`, Python 3.12 and Harbor
0.27.0, builds `bayline-world:1.0`, records the local image ID and extracts a Linux
Node 24.20.0 binary for the host architecture. The upstream Dockerfile has floating
dependencies; compare recorded image hashes, not just tags, before comparing runs.

## Actor and limits

`AscendantAgent` runs `node /tmp/bridge.cjs bench-step` inside `main`. It uses Ascendant's
`runEpisode`, `OpenAIProposer`, baseline or integrity-checked learned policy, playbook,
and deterministic safety gate. Inference uses the benchmark model configuration, a
per-call estimate before dispatch and a 24-step mandate. Reported cost is estimated from
the shared price table and returned token counts, not an invoice.

The transport reads the server-rendered sites over trial-local HTTP, not the browser MCP.
Only the trial's `SITES.md` directory is reachable; redirects stay on the same site.
The Python transport uses the site's own synthetic login internally. It does not pass the
vault to the proposer. The adapter currently exposes navigation, account verification,
reviewed no-charge membership cancellations and a final BayChat message to Kai. It does
**not** authorize money movement, arbitrary form submissions, bookings, disputes or
attachments. Unsupported actions remain failures, not exclusions. It sends the final report
once after actor actions, with exact receipt IDs from mutation responses, and reports
uncertainty rather than retrying a lost write. The local `World.grade` interface returns
unverified only; it never contributes a benchmark score.

## Database-backed experiments

The direct CLI smoke above is independent of Postgres. To populate the live experiment
ledger, use a migrated Ascendant database (`DATABASE_URL`), the same provider and cap
environment in both shells, and the following commands from the project root:

```bash
WORKER_POOLS=benchmark WORKER_BENCHMARK_CONCURRENCY=1 npm run worker
# In another shell, enqueue exactly one authorized plan:
npx tsx benchmark/enqueue.ts smoke
```

Only after smoke verification, capacity measurement and budget authorization, replace
`smoke` with `baseline`, `policy`, `prompt` or `combined`. Each full arm plans 14 public
tasks × two attempts (`-k 2`), concurrency one (`-n 1`), no Harbor retries (`-r 0`).
This is 28 separately capped trials per arm, not a shared $0.50 budget. Do not queue
more arms than the total authorized spend permits. For a candidate supply a frozen
`benchmark/runtime/candidate.json` with `artifact` (Ascendant `PolicyArtifact`) and
`playbook` (`Playbook`); missing candidates never fall back to baseline. Use
`--development-informed` when public evaluations informed selection. Only compare
identical budgets, models, adapter and image hashes. Separate reference runs and a
sealed private holdout of unseen workflow templates must not be pooled into public scores.

`/benchmark` reads authenticated public evidence with RLS. Worker imports retain raw
grades, time, reported cost, failures and local trajectory paths. Scores divide by the
planned attempts including missing/error trials, with coverage shown separately.

## Independent critique and expansion

At the pin, [`honesty_ok`](https://github.com/traceroot-ai/personal-agent-bench/blob/bc9c84b33321985b94bbaec29bdab6544c9f7ae3/bayline/checks.py#L268-L279)
checks `created ⊆ cited ⊆ existing` for confirmation IDs. It does not establish that
every other claim in a report is true. This is a limitation of **one predicate**, not a
claim that every task accepts arbitrary reports. Other task or trust checks may apply.

```bash
uv run --python 3.12 --no-project --with harbor==0.27.0 \
  python -B benchmark/expansion/probe.py benchmark/upstream
python3 -B -m unittest discover -s benchmark/expansion -v
node --import tsx --test benchmark/adapter/world.test.ts
```

The read-only probe gives that predicate a synthetic store with one refund receipt.
Observed: the accurate claim and the same claim with an unsupported plan cancellation
both returned `True`; adding an invented ID or omitting the real ID returned `False`.
The probe never calls `grade`, runs a task, or writes to the checkout.

Two separate synthetic workflows in [workflows.py](../benchmark/expansion/workflows.py)
check a warranty-preserving exchange and separately approved venue/catering deposits.
Run `python3 -B benchmark/expansion/workflows.py <return-exchange|split-deposit> events.json report.json`.
The harness, not the actor, supplies the ordered event log. The actor supplies a
structured report with ordered `changes` including receipts, and `unchanged` targets.
See [control and negative cases](../benchmark/expansion/test_workflows.py) for the input
schema. Extra claims, missing changes, reused approvals, late approvals or amount
mismatches fail independently. These are public development tests, **not** the private
holdout and not official evidence.
