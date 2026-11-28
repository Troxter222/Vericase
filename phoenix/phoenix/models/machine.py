"""Machine availability."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Machine:
    id: str
    available_at: int
