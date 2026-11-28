import math


def normalize(value, expected, tolerance):
    if value is None or not math.isfinite(value):
        return 0.
    return max(-18., min(18., (value - expected) / max(tolerance, 1e-9)))
