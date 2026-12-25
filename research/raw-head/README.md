# Can a tiny neural head improve a frozen language model?

**Yes for this sentiment prompt. The evidence for needing a nonlinear layer is weak.** The single 2,081-parameter network got 295 of 320 reviews right, compared with 170 for the direct model response and 297 for a single linear head. No Ascendance components enter this experiment.

## Design

A frozen Qwen2.5-0.5B-Instruct Q4_K_M scores one next token for each movie review. The prompt assigns A to negative and B to positive. We select A, B and 126 other tokens from an empty-review prompt before training. The raw network gets these 128 log probabilities, standardized using training data. It applies a 16-unit ReLU hidden layer followed by one output logit. No review text or manual sentiment features reach the head. Training uses 256 labeled reviews, with 96 separate validation reviews for selecting settings. Test results use 320 unique held-out reviews from the binary Stanford Sentiment Treebank test split.

## Accuracy on the same 320 reviews

| Decision rule | Correct | Accuracy |
|---|---:|---:|
| Direct A/B choice | 170 | 53.13% |
| Fitted cutoff on B versus A | 263 | 82.19% |
| Single linear head, seed 0 | 297 | 92.81% |
| Single neural head, seed 0 | 295 | 92.19% |
| Linear ensemble, 5 seeds | 299 | 93.44% |
| Neural ensemble, 5 seeds | 294 | 91.88% |

The direct baseline predicted negative on 298 reviews, including 150 of the 172 positive ones. A fitted cutoff recovered 93 net correct answers. The direct score measures this particular prompt and token mapping. It should not be used as a general benchmark for Qwen.

The [prespecified comparison](protocol.md) uses mean logits over five fits, with one vote per review. The neural ensemble improved over the direct choice by 38.75 percentage points (paired bootstrap 95% interval +32.81 to +44.69) and over the tuned cutoff by 9.69 points (+5.31 to +14.06). Both Holm-adjusted exact McNemar p-values were below 0.001. Against the linear ensemble, the network corrected two errors and introduced seven. The difference was −1.56 points (−3.44 to +0.31, adjusted p = 0.18). Individual neural fits ranged from 288 to 301 correct. The best seed was not selected for deployment.

## Interpretation and limits

These raw outputs contain information a supervised decoder can use beyond the A/B margin. A linear decoder captured it well. This study cannot establish that a neural head improves general intelligence, that it beats a well-prompted baseline, or that it transfers beyond sentiment. Pretraining exposure to the benchmark is unknown. All heads see the same frozen scores. Quantized inference is sensitive to batching, as detailed in [reproduction](reproduce.md).

The next test should lock multiple prompt formats on development data, reverse A/B labels, include direct sentiment words and compare with a tuned linear head on a new external dataset. Those comparisons would distinguish prompt repair from improvements that transfer.

## Artifacts

- [Standalone NumPy head](head.py) and [trained weights](head.json) for seed 0. All 320 exported predictions matched the training implementation.
- [Training and analysis](train.py), [tests](test_train.py), [metrics](results.json) and [paired predictions](predictions.csv).
- [Score extraction](extract.mjs), [archived outputs](scores.jsonl) and [reproduction instructions](reproduce.md). Repeated training reproduced the metrics, weights and predictions byte for byte.
