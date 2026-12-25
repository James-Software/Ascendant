"""A single raw 128 -> 16 -> 1 readout. No agent or model SDK required."""
import json
from pathlib import Path

import numpy as np


def positive_logit(log_probs):
    """Pass 128 log probabilities in head.json token order, or an N by 128 batch."""
    model = json.loads(Path(__file__).with_name("head.json").read_text())
    x = np.asarray(log_probs, dtype=float)
    if x.ndim not in (1, 2) or x.shape[-1] != 128 or not np.isfinite(x).all():
        raise ValueError("Expected 128 finite log probabilities per example")
    w, b, v, c = map(np.asarray, model["weights"])
    normalized = (x - model["mean"]) / model["std"]
    hidden = np.maximum(0, normalized @ w + b)
    return (hidden @ v + c)[..., 0]
