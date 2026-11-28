import torch
from torch import nn
from torch.nn import functional as F

from .analytical_weights import build
from .risk_aggregation import risk_index


class FixedLinear(nn.Module):
    def __init__(self, weight, bias):
        super().__init__()
        self.weight = nn.Parameter(weight, requires_grad=False)
        self.bias = nn.Parameter(bias, requires_grad=False)

    def forward(self, inputs):
        return F.linear(inputs, self.weight, self.bias)


class SANN(nn.Module):
    version = "1.0.0"

    def __init__(self):
        super().__init__()
        self.layers = nn.ModuleDict({name: FixedLinear(*params) for name, params in build().items()})
        self.eval()

    @torch.inference_mode()
    def forward(self, inputs):
        direction_raw = self.layers["directional"](inputs)
        direction = direction_raw.relu()
        signature_raw = self.layers["signatures"](direction)
        signatures = signature_raw.relu()
        aggregate = self.layers["aggregation"](signatures)
        return risk_index(aggregate), direction_raw, direction, signature_raw, signatures, aggregate

    def explain(self, z):
        risk, direction_raw, direction, signature_raw, signatures, aggregate = self(torch.tensor(z, dtype=torch.float32))
        return dict(risk=risk.item(), health=100 - risk.item(), z=z, directional_raw=direction_raw.tolist(),
                    directional=direction.tolist(), signatures_raw=signature_raw.tolist(),
                    signatures=signatures.tolist(), aggregate=aggregate.item())
