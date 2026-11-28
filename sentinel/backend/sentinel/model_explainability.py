import json

import torch

from .analytical_weights import DIRECTIONS
from .fault_signatures import SIGNATURES
from .physics_features import FEATURES


def describe(model):
    labels = {"directional": DIRECTIONS, "signatures": [row[1] for row in SIGNATURES], "aggregation": ["Индекс риска"]}
    return {
        "version": model.version,
        "features": FEATURES,
        "layers": {
            name: {"weights": layer.weight.tolist(), "bias": layer.bias.tolist(), "labels": labels[name],
                   "activation": "100 × (1 − exp(−x))" if name == "aggregation" else "ReLU"}
            for name, layer in model.layers.items()
        },
    }


def export(model, directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "weights.json").write_text(json.dumps(describe(model), ensure_ascii=False, indent=2))
    torch.save(model.state_dict(), directory / "model_state.pt")
