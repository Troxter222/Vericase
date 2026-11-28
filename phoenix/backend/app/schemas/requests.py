"""Validated API inputs."""

from typing import Literal

from pydantic import Field, model_validator

from app.domain.model import Algorithm, Config, Id, Model, Objective, Scenario
from app.economics.impact import Assumptions
from app.services.presets import PRESETS


class ScenarioInput(Model):
    id: Id | None = None
    scenario: Scenario


class ScenarioChoice(Model):
    scenario_id: Id | None = None
    scenario_version: int | None = Field(default=None, ge=1)
    scenario: Scenario | None = None

    @model_validator(mode="after")
    def one_source(self):
        if (self.scenario_id is None) == (self.scenario is None):
            raise ValueError("Provide a scenario or a scenario ID")
        return self


class RunRequest(ScenarioChoice):
    configuration: Config = Field(default_factory=Config)


class SimulationRequest(ScenarioChoice):
    baseline: Config = Field(
        default_factory=lambda: Config(algorithm="edd", allow_drop=True)
    )
    phoenix: Config = Field(default_factory=lambda: Config(allow_drop=True))
    adaptive_baseline: bool = True

    @model_validator(mode="after")
    def comparison(self):
        if self.baseline.horizon != self.phoenix.horizon:
            raise ValueError("Both strategies require the same horizon")
        if (
            self.baseline.objective != self.phoenix.objective
            or self.baseline.weights != self.phoenix.weights
        ):
            raise ValueError("Both strategies require the same objective and weights")
        if self.baseline.allow_drop != self.phoenix.allow_drop:
            raise ValueError("Both strategies require the same cancellation policy")
        if (self.baseline.execution, self.baseline.seconds_per_sim_minute) != (
            self.phoenix.execution,
            self.phoenix.seconds_per_sim_minute,
        ):
            raise ValueError(
                "Both strategies require the same rules for decision latency"
            )
        return self


class Speed(Model):
    minutes: int = Field(default=5, ge=1, le=240)


class BenchmarkRequest(Model):
    preset: str = "mixer"
    size: int = Field(default=5, ge=1, le=500)
    seeds: tuple[int, ...] = Field(default=(1, 2, 3), min_length=1, max_length=40)
    algorithms: tuple[Algorithm, ...] = Field(
        default=("fifo", "spt", "edd", "wspt", "greedy", "cp_sat"),
        min_length=1,
        max_length=8,
    )
    objective: Objective = "tardiness"
    time_limit: float = Field(default=2, gt=0, le=20)
    compare_static: bool = True
    solver_seed: int = Field(default=101, ge=0, le=2_147_483_647)
    execution: str = Field(default="idealized", pattern="^(idealized|operational)$")

    @model_validator(mode="after")
    def inputs(self):
        if self.preset not in PRESETS:
            raise ValueError("Unknown scenario preset")
        if len(set(self.seeds)) != len(self.seeds) or any(
            not 0 <= seed <= 2_147_483_647 for seed in self.seeds
        ):
            raise ValueError("Seeds must be unique non-negative 32-bit integers")
        if (
            len(set(self.algorithms)) != len(self.algorithms)
            or "brute_force" in self.algorithms
        ):
            raise ValueError(
                "Select unique strategies supported by the industrial benchmark"
            )
        return self


class ImpactRequest(Model):
    report_id: Id
    assumptions: Assumptions = Field(default_factory=Assumptions)


class DataImport(Model):
    format: Literal["csv", "json"]
    source: str = Field(min_length=1, max_length=5_000_000)
