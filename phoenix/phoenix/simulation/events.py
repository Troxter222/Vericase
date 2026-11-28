"""Events in a recovery scenario."""

from typing import TypedDict


class MachineFailure(TypedDict):
    machine: str
    repair: int
