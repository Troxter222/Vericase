"""Production batches."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Job:
    id: str
    duration: int
    deadline: int
    priority: int
