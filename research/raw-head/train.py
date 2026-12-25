"""Output-only probes. Run from this directory with Python 3 and NumPy."""
import json
import math
from pathlib import Path

import numpy as np


def forward(params, x):
    if len(params) == 2:
        return x @ params[0] + params[1], x
    w, b, v, c = params
    h = np.maximum(x @ w + b, 0)
    return h @ v + c, h


def gradient(params, x, y, decay):
    logits, h = forward(params, x)
    delta = (1 / (1 + np.exp(-np.clip(logits, -50, 50))) - y) / len(y)
    grads = [h.T @ delta + decay * params[-2], delta.sum(axis=0)]
    if len(params) == 4:
        dh = (delta @ params[2].T) * (h > 0)
        grads = [x.T @ dh + decay * params[0], dh.sum(axis=0)] + grads
    return grads


def fit(x, y, hidden, seed, lr, decay):
    rng = np.random.default_rng(seed)
    widths = [x.shape[1], *hidden, 1]
    params = []
    for n, m in zip(widths, widths[1:]):
        params.extend([rng.normal(0, np.sqrt(2 / (n + m)), (n, m)), np.zeros(m)])
    first = [np.zeros_like(p) for p in params]
    second = [np.zeros_like(p) for p in params]
    checkpoints = {}
    for epoch in range(1, 201):
        for j, g in enumerate(gradient(params, x, y, decay)):
            first[j] = .9 * first[j] + .1 * g
            second[j] = .999 * second[j] + .001 * g * g
            step = first[j] / (1 - .9**epoch)
            params[j] -= lr * step / (np.sqrt(second[j] / (1 - .999**epoch)) + 1e-8)
        if epoch in (10, 30, 100, 200):
            checkpoints[epoch] = [p.copy() for p in params]
    return checkpoints


def predict(heads, x):
    return np.stack([forward(p, x)[0] for p in heads])


def choose(x, y, xd, yd, hidden):
    best = None
    for lr in (.001, .01):
        for decay in (0, .001):
            fits = [fit(x, y, hidden, seed, lr, decay) for seed in range(5)]
            for epoch in fits[0]:
                heads = [f[epoch] for f in fits]
                logits = predict(heads, xd).mean(axis=0)
                loss = float(np.mean(np.logaddexp(0, logits) - yd * logits))
                if best is None or loss < best[0]["dev_loss"]:
                    best = (dict(dev_loss=loss, lr=lr, decay=decay, epoch=epoch), heads)
    return best


def threshold(margin, y):
    values = np.unique(margin)
    candidates = [values[0]-1, *((values[1:]+values[:-1])/2), values[-1]+1, 0.]
    return float(min(candidates, key=lambda t: (np.sum((margin > t) != y), abs(t))))


def paired(a, b):
    d = a.astype(int).ravel() - b.astype(int).ravel()
    win, loss = int(sum(d > 0)), int(sum(d < 0))
    n = win + loss
    p = min(1., 2 * sum(math.comb(n, k) for k in range(min(win, loss)+1)) / (2**n))
    boot = np.random.default_rng(42).choice(d, size=(10000, len(d))).mean(axis=1)
    return dict(wins=win, losses=loss, delta_pp=float(100*d.mean()),
                ci95_pp=np.quantile(100*boot, [.025, .975]).tolist(), p=p)


def main():
    rows = [json.loads(s) for s in Path("scores.jsonl").read_text().splitlines()]
    assert len(rows) == len({(r["split"], r["i"]) for r in rows}) == 672
    def load(split, size):
        r = [v for v in rows if v["split"] == split]
        x = np.array([v["x"] for v in r])
        y = np.array([[v["y"]] for v in r])
        assert x.shape == (size, 128) and np.isfinite(x).all()
        assert set(np.unique(y)) == {0, 1}
        return x, y

    x, y = load("train", 256)
    xd, yd = load("dev", 96)
    mu, sd = x.mean(axis=0), np.maximum(x.std(axis=0), 1e-6)
    cut = threshold(x[:, 1:2] - x[:, :1], y)
    selected = {name: choose((x-mu)/sd, y, (xd-mu)/sd, yd, hidden)
                for name, hidden in [("linear", []), ("mlp", [16])]}
    # Export a standalone member, fixed before comparing test performance.
    model = dict(token_ids=json.loads(Path("ids.json").read_text()),
                 mean=mu.tolist(), std=sd.tolist(),
                 weights=[v.tolist() for v in selected["mlp"][1][0]])
    Path("head.json").write_text(json.dumps(model, separators=(",", ":"))+"\n")
    xt, yt = load("test", 320)
    margin = xt[:, 1:2] - xt[:, :1]
    preds = {"native": margin > 0, "threshold": margin > cut}
    report = dict(threshold=cut, positives=int(yt.sum()))
    for name, (cfg, heads) in selected.items():
        logits = predict(heads, (xt-mu)/sd)
        preds[name] = logits.mean(axis=0) > 0
        preds[name+"_seed0"] = logits[0] > 0
        report[name] = dict(config=cfg, per_seed_correct=((logits > 0) == yt).sum(axis=(1,2)).tolist())
    ok = {k: v == yt for k, v in preds.items()}
    report["correct"] = {k: int(v.sum()) for k, v in ok.items()}
    comparisons = {k: paired(ok["mlp"], ok[k]) for k in ["native", "threshold", "linear"]}
    prev = 0.
    for i, stats in enumerate(sorted(comparisons.values(), key=lambda v: v["p"])):
        prev = stats["holm_p"] = max(prev, min(1., stats["p"] * (3-i)))
    report["mlp_vs"] = comparisons
    Path("results.json").write_text(json.dumps(report, indent=2)+"\n")
    indices = [v["i"] for v in rows if v["split"] == "test"]
    with open("predictions.csv", "w") as f:
        print("index,label", *preds, sep=",", file=f)
        for j, idx in enumerate(indices):
            print(idx, yt[j,0], *(int(v[j,0]) for v in preds.values()), sep=",", file=f)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
