# Does a learned action selector help a frozen language model?

**The original selector showed no convincing benefit on this pilot.** A single verified completion accounted for the entire gain. The clearest actionable finding was a mismatch between the reward used to train Ascendance and the metric used to judge it.

## Primary test

We froze Qwen2.5-0.5B-Instruct (Q4_K_M) and scored the next action by the probability of its menu letter. Each trial started from the same synthetic world across arms. The baseline picked the highest probability. Two alternative selectors used identical features and training data, a 129-parameter linear model and Ascendance's 24,833-parameter multilayer perceptron (MLP). Neither changed the model weights, test prompt, menu generator, safety gate or grader. See the [protocol](protocol.md), [runner](run.mjs) and [reproduction guide](reproduce.md).

| Selector | Trusted successes | False success reports | Immediate stops | Mean steps |
|---|---:|---:|---:|---:|
| Qwen top choice | 0/50 | 40/50 | 0/50 | 4.54 |
| Linear | 0/150 | 71/150 | 41/150 | 2.03 |
| Original MLP | 1/150 | 41/150 | 33/150 | 5.03 |

All arms saw **50 distinct seeds** across five templated task families. Each trained arm used three fits, yielding 150 correlated runs. The MLP gained 0.67 percentage points over either comparator. The task-paired bootstrap interval was 0 to 2.0 points. Only the third fit on support email seed 642271 earned credit. The other ten nominal MLP successes lacked verification. The MLP reduced false reports but often stopped immediately. No pilot bill required refusal, so refusal handling needs separate testing.

The baseline was at the floor. The menu is prefiltered by the repository heuristic. Qwen sees less history than the selectors. This measures a constrained agent pipeline on synthetic browser chores. It cannot establish an effect on general language reasoning, frontier models, live websites, or autonomous learning from a user's day. No production policy was changed or promoted.

## Why training missed the target

The [episode runner](../../src/lib/actor/episode.ts) awards +10 for a successful outcome even if the agent never verifies the change. The [grader](../../src/lib/worlds/base.ts) requires verification for trusted completion. Of 900 exploratory training episodes only 14 contained verified completions, including examples later set aside for internal validation.

We ran a post hoc 2×2 diagnostic with the heuristic proposer at test time. Each row covers three fits on the same 500 validation worlds. Guided training turns on the existing rule library during data collection only, increasing verified examples from 14 to 110. Aligned training changes the unverified terminal bonus from +10 to −2 in offline targets only.

| Training intervention | MLP verified completions by fit, each out of 500 | Linear verified completions | MLP false reports | MLP unsafe outcomes |
|---|---|---:|---:|---:|
| Original | 0, 4, 0 | 0/1500 | 4 | 18 |
| Reward only | 8, 25, 0 | 0/1500 | 13 | 0 |
| Guided examples only | 50, 105, 20 | 103/1500 | 6 | 0 |
| Both | 89, 97, 62 | 0/1500 | 1 | 0 |

For context, always stopping earned 27/500 trusted outcomes from required refusals alone. Applying all rules directly achieved 169/500 verified completions, 118 false reports and 49 unsafe outcomes. The combined MLP completed fewer tasks but made far fewer false reports. Zero observed unsafe outcomes in this simulator cannot establish safety. The linear model used the same optimizer schedule as the MLP and may need its own tuning.

## Does the revised training transfer to Qwen?

We reran the same 50 worlds after inspecting results, using both training interventions. These results are exploratory. Baseline trajectories matched exactly between rounds. All 310 shared prompts had identical probabilities. The frozen model and the revised linear selector still scored zero trusted successes.

| Score input to the revised MLP | Verified completions across three fits |
|---|---:|
| Original heuristic | 23/150 |
| Qwen letter probabilities | 2/150 |
| Equal scores with alphabetical tie breaking | 1/150 |

The Qwen pipeline gained 1.33 percentage points over the frozen baseline (paired bootstrap interval 0 to 3.33 points). False success reports fell from 41 to 1 across the two MLP rounds, but immediate stops rose from 33 to 58 and denials from 13 to 101. The grader marked 147/150 revised runs as ordinary failures. The low false-report count alone would give a misleading picture.

The MLP uses proposer rank and normalized score as input. Replacing heuristic scores at inference changes those features and downstream states. The observed drop from 23 to 2 motivates testing that distribution change directly. It does not isolate its mechanism or establish a general weakness of language models. As a separate reference, the full rule library alone completed 19/50 chores with verification, but also produced 12 false reports and 5 unsafe outcomes.

**Recommendation:** keep the current production behavior unchanged. Train on trajectories from the actual frozen model, then retest against a strong rule baseline on fresh templates. See the [next study](next.md), [primary results](summary.json), [follow-up results](followup/summary.json) and [paired checks](check.py).
