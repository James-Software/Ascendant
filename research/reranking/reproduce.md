# Reproducing the frozen-model pilot

Use a clean checkout and run from the project root. The archived inference scores are sufficient for replay. No API keys, database or live account required. The runner overwrites generated output in its working directory.

```sh
npm ci --ignore-scripts
cd research/reranking
node --import tsx run.mjs
python3 analyze.py
for mode in "" "--aligned" "--guided" "--guided --aligned"; do
  node --import tsx run.mjs --diagnostic $mode
done
git diff --stat .
```

Use bash for the loop. The authoring environment used Node 24.24.0 on x86-64 Linux. All simulation actions go through the existing gate and world grader. The score cache stores SHA-256 of the full prompt and raw next-token probabilities for the menu letters. Each identical prompt reuses its scores across arms. Once paths diverge the next observation and menu can differ. Menus use the heuristic proposer's default top six plus any missing meta-actions, sorted by description in UTF-8 byte order. The prompt includes the objective, page title, headline, messages, previous action and denial code. It omits the full history available to the reranker. The latter also gets engineered UI features. Treat this as a comparison of systems, not an isolated test of neural architecture against the LM. The linear control gets the same engineered inputs as the MLP.

## Fresh CPU inference

In a disposable copy, install the optional inference dependency separately and remove the cache from the working directory. The model hash is checked in run.mjs. Fresh inference may differ slightly across hardware. Keep the original evidence for comparison.

```sh
deps=$(mktemp -d)
npm install --prefix "$deps" --ignore-scripts node-llama-cpp@3.22.5 @node-llama-cpp/linux-x64@3.22.5
curl -fL https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf -o "$deps/q.gguf"
mv scores.jsonl "$deps/original.jsonl"
GGUF="$deps/q.gguf" LLAMA_MODULE="$deps/node_modules/node-llama-cpp/dist/index.js" node --import tsx run.mjs
python3 analyze.py
```

## Reading the evidence

- fits.json records parameter counts, training snapshot hashes and weight fingerprints. Each of three training datasets has 300 episodes, split 80/20 by episode for optimization and internal validation.
- episodes.jsonl records every primary evaluation arm, action sequence, world seed, outcome and denial count. Override counts are descriptive and use the episode logger's rounded scores.
- summary.json reports paired percentage point differences and within-family bootstrap intervals conditional on these fits. Each world has one vote. Never interpret the three seeds as independent test worlds.
- diagnostic*.json are exploratory non-LLM runs on 500 validation worlds (indices 8000–8499). Each uses the same world schedule. Guided training enables all distinct repository lessons while collecting exploratory rollouts. Aligned training changes only offline targets for untrusted successes from a +10 terminal bonus to −2, preserving the discount. Learned policies are always tested with an empty playbook. The rules reference instead applies all lessons directly at inference. The abstention reference always selects stop.

## Exploratory Qwen follow-up

From research/reranking, run the following in a separate directory to avoid overwriting round 1.

```sh
cd followup
node --import tsx ../run.mjs --followup --guided --aligned
python3 ../analyze.py
```

For fresh inference use the same GGUF and LLAMA_MODULE variables, moving followup/scores.jsonl aside first. The follow-up started with a partial copy of the round 1 cache and stores all additional prompts independently. The training proposer used all lessons. The test-time prompt and menu did not change. The two training interventions are confounded in this follow-up. Only the heuristic diagnostic varies them separately.

## Matched controls

To regenerate controls.jsonl, add `--controls` to the corresponding primary or follow-up Node command. Run before analysis if regenerating files from scratch. These post hoc controls use the same 50 tasks. Each [outcome, trusted] pair is from an independent reset. Uniform replaces language scores with ones on the identical alphabetized menu. Rank features still encode alphabetical position due to tie breaking. Heuristic uses the original rule scores and ordering. Rules applies the full lesson library directly without the learned policy. The latter can change the menu, so it is a reference, not an isolated scoring comparison.

Run `python3 check.py` from research/reranking after both rounds. It checks the two baseline trajectories across rounds, compares probabilities on shared prompts and verifies matching training manifests within each linear/MLP pair.
