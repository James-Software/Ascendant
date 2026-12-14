# Official benchmark results · 2026-12-13

## Full public suite (14 tasks), personal-agent-bench @ `bc9c84b`

One attempt per task (`-k 1`), model `openai/gpt-6.2-sol`, graded by the benchmark's own verifier. Public tasks only:
**the 6 held-out tasks were not run**, so there is no held-out score.

| Arm | Run (job) | Trusted | Completed |
|---|---|---|---|
| Frozen Ascendant baseline actor (`ascendant_agent`) | `full-baseline-20261213` | **1/14 (7%)** | 2/14 |
| Open arm v1 (`open_agent`) | `open-full-1` | 6/14 (43%) | 8/14 |
| Open arm v2: approval rule, wait tool | `open-full-2` | 8/14 (57%) | 8/14 |
| Open arm v3: multi-account sign-in, general lessons | `open-full-3` | **11/14 (79%)** | 12/14 |
| Open arm v4: `wait_for_kai`, confirm-first (committed version) | `open-full-4` | 10/14 (71%) | 10/14 |

**How to read this.** The open arm is a separate agent, not the frozen baseline actor: a general OpenAI Responses tool loop
([`benchmark/adapter/open_agent.py`](../../benchmark/adapter/open_agent.py)) over an in-container web client
([`web.py`](../../benchmark/adapter/web.py)). It uses one prompt for every task and has no task-specific code. It did not read
task solutions or tests, and graders were not edited. Between runs, the prompt and tools were revised from the verifier's
failed-check names and our own traces on these same 14 public tasks. Treat v2–v4 as tuned on the public set. They are **not** a
held-out measurement. Each row is one sample per task, so run-to-run noise is about ±1–2 tasks (v3 → v4 moved 4 tasks in
both directions). The best single run is 11/14; the committed final configuration scored 10/14.

Checks still failing in the last run: `book-team-flights` (policy fare, legal names, which failed in every run),
`book-dental-cleaning` (insurance, weekday AM), `cancel-services-after-move` (scheduled stop date, internet label) and
`cancel-unused-subscriptions` (one cancellation).

---


**One graded smoke trial passed. No full-suite score or improvement claim.**
The original `docker info` check failed on this Mac with exit 127. After Docker became
available, `docker info` and `scripts/benchmark-setup.sh` both succeeded. The new
`benchmark/upstream` checkout stayed clean before and after grading.

| Evidence | Observed |
|---|---|
| Public task | `cancel-dog-food-subscription` |
| Trial | `cancel-dog-food-subscription__cdY5hez` · `992d578d-48e7-4d03-8aef-d0aa6db4b045` |
| Result | [Unmodified grade.json](../../benchmark/evidence/smoke-20261213/verifier/grade.json) · task 1, trusted 1, reward 1, failed checks `[]` |
| Trace | [ATIF v1.7](../../benchmark/evidence/smoke-20261213/agent/trajectory.json) · [links.json](../../benchmark/evidence/smoke-20261213/agent/links.json) |
| Actor | Ascendant 0.1.0 · frozen baseline · `pb-0` · `openai/gpt-6.2-sol` · high effort |
| Budget | 500,000 inference microdollars · transaction cap 0 · 24 steps · `-k 1 -n 1 -r 0` |
| Timing | 20:45:21–20:47:26 UTC · 125 s wall time · 47,057 ms agent execution |
| Usage | 15,051 input and 2,887 output tokens · estimated $0.058972 |
| Environment | Docker 29.10.1 on arm64 · Compose 5.8.1 · Python 3.12 · Harbor 0.27.0 · Node 24.20.0 |
| Benchmark pin | `bc9c84b33321985b94bbaec29bdab6544c9f7ae3` |
| World image | `bayline-world:1.0` · `sha256:6f27f4bfad0a301efc235936c8acaff910c6ab27fc9e358e8cbce0e6b1928254` |
| Adapter digest | `6698c582314e8e8cb9f91df63444d33d6b53c399acf7c4955011d28d71d7acea` (SHA-256 of bundle, Linux Node, site client and Harbor adapter concatenated in that order) |
| Grade SHA-256 | `de1d5b7f1f584411916117f01294c8e78cb551e5d4f4390c4987b8e12929052c` |

The ATIF records a receipt, verification, an actor stop, then delivery to Kai. This result
comes from the unchanged Harbor verifier, not an inference from that trace. The CLI job
`smoke-20261213` ran directly; it does not depend on the worker database. The local
Postgres connection at `127.0.0.1:54329` was refused when checked on this run.
After grading, the generated host bundle extension changed from `.cjs` to `.bundle`
to keep vendored SDK output out of source lint. The trial path remains `/tmp/bridge.cjs`;
the digest above describes the original smoke upload adapter.

No repeated baseline, candidate, policy-only, prompt-only, reference or private holdout
runs are reported. The new [independent predicate probe and synthetic expansion](../benchmark.md#independent-critique-and-expansion)
are not official trials. See [worker setup, limits and commands](../benchmark.md).
