"""Check pairing, score consistency and training equivalence across selectors."""
import json
from pathlib import Path


def records(path):
    return [json.loads(line) for line in Path(path).read_text().splitlines()]


original, repeat = (records(p + "episodes.jsonl") for p in ("", "followup/"))
assert len(original) == len(repeat) == 400
for a, b in zip(original, repeat, strict=True):
    for field in ("arm", "seed", "family"):
        assert a[field] == b[field]
    if a["arm"] in ("heuristic", "qwen"):
        assert a == b

scores, other = (dict(records(p + "scores.jsonl")) for p in ("", "followup/"))
common = scores.keys() & other.keys()
assert common
differences = []
for key in common:
    differences.extend(abs(x-y) for x, y in zip(scores[key], other[key], strict=True))
print(len(common), "shared prompts, largest absolute probability change", max(differences))

for directory in (Path("."), Path("followup")):
    fits = json.loads((directory / "fits.json").read_text())
    assert len(fits) == 6
    for linear, mlp in zip(fits[::2], fits[1::2], strict=True):
        assert linear["manifest"] == mlp["manifest"]
        assert linear["manifest"]["episodes"] == 300
        assert (linear["parameters"], mlp["parameters"]) == (129, 24833)
print("Paired arms, frozen baselines, training snapshots and parameter counts verified.")
