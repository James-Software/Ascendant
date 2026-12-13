# Official benchmark results · 2026-12-13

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
