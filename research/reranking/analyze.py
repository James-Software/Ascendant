"""Paired inference. Run in research/reranking with Python 3.11+."""
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

rows = [json.loads(line) for line in Path("episodes.jsonl").read_text().splitlines()]
tasks = defaultdict(dict)
families = defaultdict(list)
arms = ["heuristic", "qwen", "linear11", "mlp11", "linear22", "mlp22", "linear33", "mlp33"]
for row in rows:
    task = tasks[row["seed"]]
    assert row["arm"] not in task
    task[row["arm"]] = row
    assert row["trusted"] in (0, 1)
    assert not row["trusted"] or row["outcome"] in ("success", "correct_refusal")
for task in tasks.values():
    assert list(task) == arms
    assert len({r["family"] for r in task.values()}) == 1
    families[task["qwen"]["family"]].append(task)
assert len(families) == 5 and all(len(ts) == 10 for ts in families.values())

def summarize(group):
    n = len(group)
    return dict(n=n, outcomes=dict(Counter(r["outcome"] for r in group)),
                trusted=sum(r["trusted"] for r in group),
                verified_completions=sum(r["trusted"] and r["outcome"] == "success" for r in group),
                denials=sum(r["denials"] for r in group),
                steps=sum(len(r["actions"]) for r in group),
                immediate_stops=sum(r["actions"] == ["stop and ask the user"] for r in group))

def delta(task, ref):
    return sum(task["mlp"+s]["trusted"] - task[ref+s if ref=="linear" else ref]["trusted"]
               for s in ("11","22","33"))

def paired(ref):
    # Sum three paired binary contrasts per world, then resample worlds.
    rng = random.Random(20261224)
    groups = [[delta(t, ref) for t in ts] for ts in families.values()]
    scale = 100 / (3*len(tasks))
    samples = sorted(sum(sum(rng.choices(g,k=len(g))) for g in groups)*scale for _ in range(10000))
    return dict(pp=sum(map(sum,groups))*scale, percentile95=[samples[249],samples[9749]],
                worlds_better=sum(v>0 for g in groups for v in g),
                worlds_worse=sum(v<0 for g in groups for v in g))

def by_arm(data):
    return {a:summarize([r for r in data if r["arm"].startswith(a)]) for a in arms+["linear","mlp"]}

result = dict(overall=by_arm(rows), mlp_minus_qwen=paired("qwen"), mlp_minus_linear=paired("linear"),
              family={f:by_arm([r for r in rows if r["family"]==f]) for f in families})
Path("summary.json").write_text(json.dumps(result,indent=2)+"\n")
for k,v in result.items():
    if k!="family": print(k,v)

controls = [json.loads(line) for line in Path("controls.jsonl").read_text().splitlines()]
assert [row["seed"] for row in controls] == list(tasks)
for name in ("rules", "uniform-mlp", "heuristic-mlp", "uniform-linear", "heuristic-linear"):
    keys = [key for key in controls[0] if key.startswith(name)]
    assert len(keys) == (1 if name == "rules" else 3)
    outcomes = [row[key] for row in controls for key in keys]
    print(name, len(outcomes), sum(t for o, t in outcomes), Counter(o for o, t in outcomes))
