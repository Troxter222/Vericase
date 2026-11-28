"""Timestamped event records and stable event-queue ordering."""

from dataclasses import dataclass, field
from random import Random

from app.domain.model import ExternalEvent


@dataclass(order=True)
class QueuedEvent:
    time: int
    sequence: int
    event: ExternalEvent = field(compare=False)
    repair_token: int | None = field(default=None, compare=False)


def external_events(scenario):
    yield from scenario.events
    config = scenario.random_failures
    if config is None:
        return
    random = Random(scenario.seed)
    for machine in scenario.machines:
        if machine.kind == "equipment" and random.random() < config.probability:
            yield ExternalEvent(
                time=random.randint(config.min_time, config.max_time),
                type="MACHINE_FAILURE",
                resource=machine.id,
                duration=random.randint(config.min_duration, config.max_duration),
                estimate=config.estimate,
            )
