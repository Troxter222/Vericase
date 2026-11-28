import torch

from .fault_signatures import SIGNATURES
from .physics_features import FEATURES

DIRECTIONS = tuple(f"{name}{sign}" for name, _, _ in FEATURES for sign in ("+", "-"))
MARGINS = (1.2, 1.3, 1.25, 1.4, 1.35, 1.3, 1.25, 1.25, 1.65, 1.3, 1.4, 1.)


def build():
    directional = torch.zeros(len(DIRECTIONS), len(FEATURES))
    for col in range(len(FEATURES)):
        directional[2 * col, col] = 1.
        directional[2 * col + 1, col] = -1.
    signature = torch.zeros(len(SIGNATURES), len(DIRECTIONS))
    for row, (_, _, _, contributions) in enumerate(SIGNATURES):
        for key, value in contributions.items():
            signature[row, DIRECTIONS.index(key)] = value / sum(contributions.values())
    return {
        "directional": (directional, -torch.tensor(MARGINS).repeat_interleave(2)),
        "signatures": (signature, torch.full((len(SIGNATURES),), -.18)),
        "aggregation": (torch.full((1, len(SIGNATURES)), .19), torch.zeros(1)),
    }
