"""Output of an individual scheduled operation."""

from typing import TypedDict


class ScheduledOperation(TypedDict):
    job: str
    machine: str
    start: int
    end: int
