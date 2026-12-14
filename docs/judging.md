# Judging evidence

Local synthetic verification is not a live run, deployment, provider integration, or proof of improvement. Record the exact commit and continue to mark blocked rows until their evidence exists.

| Rubric | Weight | Evidence and current limit |
| --- | ---: | --- |
| Real chore, end to end | 30% | **Blocked:** organizer target and required provider configuration are not available to this verification run. No authoritative live receipt linked. |
| Self-improvement and evaluation | 25% | **Local only:** [neural mechanics, independent fixture grading, and promotion tests](https://github.com/James-Software/Ascendant/pull/5/files) exercise mechanics, not measured uplift. **Measured:** [official public suite](results/benchmark.md): frozen baseline 1/14 trusted; open arm 6 → 8 → 11 → 10/14 across four iterations (best 79%). Tuned on the public set; held-out tasks not run. |
| Trust and spending limits | 20% | **Local only:** [gate denials](https://github.com/James-Software/Ascendant/pull/5/files) and [database role isolation](https://github.com/James-Software/Ascendant/actions/runs/49151345893). No verified hosted authorization, transaction-limit refusal, or provider-backed receipt is linked. One declared gate code is not emitted by the current implementation. |
| Stack and house rules | 15% | **Blocked:** no verified run with a correlated real smol VM ID, Notte browser session, and Traceroot replay on the same fresh organizer chore. A provider status check alone cannot fulfill this row. |
| Taste and fun | 10% inferred | [Design research](design-research.md) and [browser QA](design-qa.md). **Unverified:** polished product and interactive Dreams flow pending browser evidence. Confirm inferred weight with organizers. |

The 65% live path requires evidence from the **same run**: authorized sandbox and limits before the chore; unaided execution and authoritative verification during it; correlated trace/replay plus an independently verified fix and safe refusal after it. Keep collective consent and A/B→C transfer results separate from neural unit tests and from the 65% live path. See [reproducibility](reproducibility.md) for the run manifest.
