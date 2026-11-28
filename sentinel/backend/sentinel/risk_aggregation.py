import torch


def risk_index(aggregate):
    return -100 * torch.expm1(-aggregate)
