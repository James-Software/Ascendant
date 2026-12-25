# Reproduction

All commands run inside research/raw-head. Python 3 with NumPy 2.3.5 is enough to train the linear and nonlinear heads from the archived outputs. No other repository code is used.

```sh
python -m unittest -v
OPENBLAS_NUM_THREADS=1 python train.py
```

The archived scores contain one row per review, with split, zero-based source index, label and 128 natural log probabilities rounded to five decimals. The first two coordinates are A and B. All remaining token IDs appear in ids.json. predictions.csv holds test decisions. Train with sigmoid cross-entropy. The linear head has 129 parameters and each nonlinear head has 2,081. For a single head, use head.py with head.json. Positive logits mean positive sentiment.

```python
from head import positive_logit
import json
with open("scores.jsonl") as f:
    example = next(json.loads(s) for s in f if '"test"' in s)
print(positive_logit(example["x"]))
```

## Regenerating the frozen outputs

Use a disposable checkout because extraction rewrites the scores. The authoring environment used Linux x64, CPU inference and Node.js 24. The script checks the hashes of Qwen's official quantized weights and all three Stanford Sentiment Treebank binary sentence files before inference. The [dataset](https://nlp.stanford.edu/sentiment/) is credited to Socher et al. (2013). The [mirror](https://github.com/harvardnlp/sent-conv-torch/tree/master/data) supplies the split files. The raw review texts and Qwen weights are not redistributed here.

```sh
set -eu
d=$(mktemp -d)
npm install --prefix "$d" --ignore-scripts node-llama-cpp@3.22.5 @node-llama-cpp/linux-x64@3.22.5
export LLAMA_MODULE="$d/node_modules/node-llama-cpp/dist/index.js"
curl -fL https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf -o "$d/q.gguf"
for split in train dev test; do
  name=sst.$split
  if [ "$split" = test ]; then name=sst; fi
  curl -fL "https://raw.githubusercontent.com/harvardnlp/sent-conv-torch/master/data/stsa.binary.$split" -o "$d/$name"
done
node extract.mjs "$d"
node extract.mjs "$d" --check
OPENBLAS_NUM_THREADS=1 python train.py
```

The production of this dataset used shared-prefix inference. A diagnostic that fed the entire prompt in one batch changed one close A/B decision in the first three training examples checked. With the same prefix schedule, eight training prompts rerun from a cleared context after priming with the empty review reproduced all coordinates within rounding error. The optional check enforces this tolerance. Use the archived scores for exact comparisons. Fresh inference may be sensitive to hardware, quantization and batch boundaries.
