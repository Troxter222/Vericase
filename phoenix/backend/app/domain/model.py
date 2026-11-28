"""Validated integer-minute production inputs and planning snapshots."""

from typing import Annotated, Literal

import networkx as nx
from pydantic import BaseModel, ConfigDict, Field, model_validator

Minute = Annotated[int, Field(strict=True, ge=0, le=100_000)]
Positive = Annotated[int, Field(strict=True, gt=0, le=100_000)]
Money = Annotated[int, Field(strict=True, ge=0, le=1_000_000_000)]
Id = Annotated[str, Field(min_length=1, max_length=80, pattern=r"^[\w.-]+$")]
Algorithm = Literal[
    "fifo",
    "spt",
    "edd",
    "wspt",
    "critical_ratio",
    "greedy",
    "brute_force",
    "cp_sat",
    "hybrid",
]
Objective = Literal[
    "tardiness",
    "weighted",
    "economic",
    "makespan",
    "on_time_volume",
    "on_time_jobs",
    "overtime",
    "changeovers",
    "stability",
]
Policy = Literal["resume", "restart", "transfer", "scrap"]
EventType = Literal[
    "JOB_ARRIVAL",
    "OPERATION_STARTED",
    "OPERATION_COMPLETED",
    "MACHINE_FAILURE",
    "MACHINE_REPAIRED",
    "REPAIR_ESTIMATE_UPDATED",
    "REPAIR_ESTIMATE_EXPIRED",
    "MACHINE_MAINTENANCE",
    "WORKER_UNAVAILABLE",
    "MATERIAL_UNAVAILABLE",
    "DEADLINE_REACHED",
    "SHIPMENT_DEPARTED",
    "RESCHEDULE_REQUESTED",
    "RESCHEDULE_COMPLETED",
    "PRODUCT_DISCARDED",
]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Window(Model):
    start: Minute
    end: Minute

    @model_validator(mode="after")
    def ordered(self):
        if self.start >= self.end:
            raise ValueError("An availability window must have positive length")
        return self


class Machine(Model):
    id: Id
    name: str
    stage: Id = "production"
    kind: Literal["equipment", "manual"] = "equipment"
    capacity: Positive = 1
    windows: tuple[Window, ...] | None = None
    cost_per_minute: Money = 0
    idle_cost_per_minute: Money = 0
    setup: dict[Id, dict[Id, Minute]] = Field(default_factory=dict)


class Worker(Model):
    id: Id
    name: str
    skills: dict[Id, Positive]
    windows: tuple[Window, ...] | None = None
    regular_end: Minute | None = None
    cost_per_minute: Money = 0
    overtime_per_minute: Money = 0


class Material(Model):
    id: Id
    quantity: Minute
    available_at: Minute = 0


class Need(Model):
    skill: Id
    level: Positive = 1
    count: Annotated[int, Field(strict=True, ge=1, le=20)] = 1


class Mode(Model):
    machine: Id
    duration: Positive
    load: Positive = 1


class Operation(Model):
    id: Id
    name: str
    predecessors: tuple[Id, ...] = ()
    max_wait: dict[Id, Minute] = Field(default_factory=dict)
    modes: tuple[Mode, ...] = Field(min_length=1)
    workers: tuple[Need, ...] = ()
    materials: dict[Id, Positive] = Field(default_factory=dict)
    interruption: Policy = "transfer"
    restart_cost: Money = 0
    transfer_machines: tuple[Id, ...] | None = None


class Job(Model):
    id: Id
    product: Id
    name: str
    quantity: Positive = 1
    release: Minute = 0
    deadline: Minute
    priority: Positive = 1
    unit_price: Money = 0
    unit_cost: Money = 0
    unit_margin: Money = 0
    late_fee_per_minute: Money = 0
    shipment: str = ""
    storage: str = ""
    operations: tuple[Operation, ...] = Field(min_length=1, max_length=30)


EXTERNAL_EVENTS = {
    "REPAIR_ESTIMATE_UPDATED",
    "MACHINE_FAILURE",
    "MACHINE_REPAIRED",
    "MACHINE_MAINTENANCE",
    "WORKER_UNAVAILABLE",
    "MATERIAL_UNAVAILABLE",
}


class ExternalEvent(Model):
    time: Minute
    type: Literal[
        "REPAIR_ESTIMATE_UPDATED",
        "MACHINE_FAILURE",
        "MACHINE_REPAIRED",
        "MACHINE_MAINTENANCE",
        "WORKER_UNAVAILABLE",
        "MATERIAL_UNAVAILABLE",
    ]
    resource: Id
    duration: Positive | None = None
    estimate: Positive | None = None
    policy: Policy | None = None

    @model_validator(mode="after")
    def maintenance_duration(self):
        if self.type == "REPAIR_ESTIMATE_UPDATED" and (
            self.estimate is None or self.duration is not None
        ):
            raise ValueError(
                "A repair estimate update requires an estimate and has no actual duration"
            )
        if self.type in {
            "MACHINE_MAINTENANCE",
            "WORKER_UNAVAILABLE",
            "MATERIAL_UNAVAILABLE",
        }:
            if self.duration is None:
                raise ValueError(f"{self.type} requires a duration")
        return self


class RandomFailures(Model):
    probability: float = Field(ge=0, le=1, allow_inf_nan=False)
    min_duration: Positive
    max_duration: Positive
    min_time: Minute = 1
    max_time: Minute
    estimate: Positive | None = None

    @model_validator(mode="after")
    def ordered(self):
        if self.min_duration > self.max_duration or self.min_time > self.max_time:
            raise ValueError("Random failure ranges must be ordered")
        return self


class Scenario(Model):
    name: str = Field(min_length=1, max_length=120)
    horizon: Positive = 480
    synthetic: bool = True
    seed: int = Field(default=1, ge=0, le=2_147_483_647)
    machines: tuple[Machine, ...] = Field(min_length=1, max_length=80)
    workers: tuple[Worker, ...] = Field(default=(), max_length=100)
    materials: tuple[Material, ...] = ()
    jobs: tuple[Job, ...] = Field(min_length=1, max_length=500)
    events: tuple[ExternalEvent, ...] = Field(default=(), max_length=100)
    random_failures: RandomFailures | None = None

    @model_validator(mode="after")
    def check_references(self):
        if self.random_failures and self.random_failures.max_time >= self.horizon:
            raise ValueError("Random failure times must be before the horizon")
        machines = unique(self.machines, "machine")
        workers = unique(self.workers, "worker")
        materials = unique(self.materials, "material")
        unique(self.jobs, "job")
        if any(machine.capacity > 1 and machine.setup for machine in self.machines):
            raise ValueError(
                "Sequence-dependent setup requires a single-capacity machine"
            )
        for resource in (*self.machines, *self.workers):
            windows = sorted(resource.windows or (), key=lambda item: item.start)
            if any(left.end > right.start for left, right in zip(windows, windows[1:])):
                raise ValueError(f"{resource.id}: availability windows overlap")
        for job in self.jobs:
            operations = unique(job.operations, f"{job.id} operation")
            graph = nx.DiGraph()
            graph.add_nodes_from(operations)
            for operation in job.operations:
                if set(operation.predecessors) - operations.keys():
                    raise ValueError(f"{job.id}/{operation.id}: unknown predecessor")
                if set(operation.max_wait) - set(operation.predecessors):
                    raise ValueError(
                        f"{job.id}/{operation.id}: max_wait must refer to a predecessor"
                    )
                graph.add_edges_from(
                    (predecessor, operation.id)
                    for predecessor in operation.predecessors
                )
                modes = {mode.machine for mode in operation.modes}
                if operation.transfer_machines is not None and (
                    operation.interruption != "transfer"
                    or not operation.transfer_machines
                    or set(operation.transfer_machines) - modes
                ):
                    raise ValueError(
                        f"{job.id}/{operation.id}: invalid transfer authorization"
                    )
                if len(modes) != len(operation.modes) or modes - machines.keys():
                    raise ValueError(
                        f"{job.id}/{operation.id}: invalid machine alternatives"
                    )
                if any(
                    mode.load > machines[mode.machine].capacity
                    for mode in operation.modes
                ):
                    raise ValueError(
                        f"{job.id}/{operation.id}: operation exceeds machine capacity"
                    )
                if operation.materials.keys() - materials.keys():
                    raise ValueError(f"{job.id}/{operation.id}: unknown material")
            if not nx.is_directed_acyclic_graph(graph):
                raise ValueError(f"{job.id}: route contains a cycle")
        for event in self.events:
            resources = {
                "WORKER_UNAVAILABLE": workers,
                "MATERIAL_UNAVAILABLE": materials,
            }.get(event.type, machines)
            if event.resource not in resources or event.time > self.horizon:
                raise ValueError(
                    "Event has an unknown resource or occurs outside the horizon"
                )
        return self


def unique(items, label):
    result = {item.id: item for item in items}
    if len(result) != len(items):
        raise ValueError(f"Duplicate {label} ID")
    return result


class Weights(Model):
    delay: Minute = 1
    cost: Minute = 1
    waste: Minute = 1
    unfulfilled: Minute = 1
    stability: Minute = 1
    makespan: Minute = 0


class Config(Model):
    algorithm: Algorithm = "cp_sat"
    objective: Objective = "tardiness"
    weights: Weights = Field(default_factory=Weights)
    time_limit: float = Field(default=2, gt=0, le=60, allow_inf_nan=False)
    seed: int = Field(default=1, ge=0, le=2_147_483_647)
    deterministic_time: float | None = Field(
        default=None, gt=0, le=100, allow_inf_nan=False
    )
    threads: int = Field(default=1, ge=1, le=8)
    gap: float = Field(default=0, ge=0, le=0.5, allow_inf_nan=False)
    horizon: Positive | None = None
    allow_drop: bool = False
    execution: Literal["idealized", "operational"] = "idealized"
    seconds_per_sim_minute: float = Field(
        default=60, gt=0, le=3600, allow_inf_nan=False
    )


class Assignment(Model):
    job: Id
    operation: Id
    machine: Id
    start: Minute
    end: Minute
    workers: tuple[Id, ...] = ()
    slots: tuple[Id, ...] = ()

    @model_validator(mode="after")
    def ordered(self):
        if self.start >= self.end:
            raise ValueError("An operation must have positive duration")
        return self

    @property
    def key(self) -> tuple[str, str]:
        return self.job, self.operation


class Snapshot(Model):
    scenario: Scenario
    now: Minute = 0
    fixed: tuple[Assignment, ...] = ()
    reference: tuple[Assignment, ...] = ()
    blocked: dict[Id, tuple[Window, ...]] = Field(default_factory=dict)
    worker_blocked: dict[Id, tuple[Window, ...]] = Field(default_factory=dict)
    material_ready: dict[Id, Minute] = Field(default_factory=dict)
    consumed_material: dict[Id, Minute] = Field(default_factory=dict)
    mode_overrides: dict[tuple[str, str], tuple[Mode, ...]] = Field(
        default_factory=dict
    )
    forced_drop: frozenset[Id] = frozenset()
    waste: int = 0
    sunk_cost: int = 0


class Incumbent(Model):
    time_s: float
    value: float
    bound: float


class SolverProfile(Model):
    time_limit_s: float
    build_ms: float = 0
    solver_ms: float = 0
    validation_ms: float = 0
    variables: int | None = None
    constraints: int | None = None
    branches: int | None = None
    conflicts: int | None = None
    solver_status: str | None = None
    solver_objective: int | None = None
    incumbent_source: Literal["solver", "dispatch", "retained", "shifted"] | None = None
    timed_out: bool = False


class Result(Model):
    status: str
    algorithm: Algorithm
    schedule: tuple[Assignment, ...] = ()
    dropped: tuple[Id, ...] = ()
    metrics: dict[str, int | float | None] = Field(default_factory=dict)
    objective_value: int | None = None
    best_bound: float | None = None
    gap: float | None = None
    elapsed_ms: float
    diagnostics: tuple[str, ...] = ()
    progress: tuple[Incumbent, ...] = ()
    profile: SolverProfile | None = None
