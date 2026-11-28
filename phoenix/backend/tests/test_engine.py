from itertools import permutations

import pytest
from pydantic import ValidationError

from app.domain.model import (
    Assignment,
    Config,
    ExternalEvent,
    Job,
    Machine,
    Mode,
    Need,
    Operation,
    Scenario,
    Snapshot,
    Window,
    Worker,
)
from app.economics.impact import Assumptions, impact
from app.optimization.base import solve
from app.optimization.constraints import Problem
from app.optimization.validator import validate_schedule
from app.simulation.engine import Comparison, Factory


def operation(id, modes, *, predecessors=(), workers=(), **options):
    return Operation(
        id=id,
        name=id,
        modes=tuple(
            Mode(machine=machine, duration=duration) for machine, duration in modes
        ),
        predecessors=predecessors,
        workers=workers,
        **options,
    )


def job(id, deadline, *operations, **options):
    return Job(
        id=id,
        name=id,
        product=id,
        deadline=deadline,
        operations=operations,
        quantity=10,
        unit_cost=20,
        unit_margin=30,
        late_fee_per_minute=4,
        **options,
    )


def tiny(**options):
    return Scenario(
        name="Test",
        horizon=18,
        machines=(Machine(id="M", name="Mixer", cost_per_minute=2),),
        jobs=(
            job("A", 6, operation("mix", [("M", 5)]), priority=5),
            job("B", 3, operation("mix", [("M", 3)]), priority=3),
        ),
        **options,
    )


@pytest.mark.parametrize("objective", ["tardiness", "weighted", "economic", "makespan"])
def test_cp_sat_matches_exhaustive_oracle(objective):
    snapshot = Snapshot(scenario=tiny(), blocked={"M": (Window(start=5, end=7),)})
    exact = solve(snapshot, Config(algorithm="brute_force", objective=objective))
    result = solve(snapshot, Config(objective=objective))
    assert exact.status == result.status == "OPTIMAL"
    assert result.objective_value == exact.objective_value
    assert result.best_bound == result.objective_value
    assert not validate_schedule(Problem(snapshot), result.schedule)


def test_independent_analytical_weighted_tardiness():
    scenario = tiny()
    losses = []
    for order in permutations(scenario.jobs):
        end = loss = 0
        for item in order:
            end += item.operations[0].modes[0].duration
            loss += item.priority * max(0, end - item.deadline)
        losses.append(loss)
    result = solve(Snapshot(scenario=scenario), Config())
    assert result.objective_value == min(losses) == 10


def test_dag_and_worker_capacity_and_alternative_machine():
    scenario = Scenario(
        name="Branch",
        horizon=25,
        machines=(
            Machine(id="M", name="Mixer", capacity=2),
            Machine(id="O", name="Oven"),
            Machine(id="H", name="Manual", kind="manual"),
        ),
        workers=(
            Worker(
                id="W",
                name="Operator",
                skills={"skill": 2},
                windows=(Window(start=2, end=18),),
            ),
        ),
        jobs=(
            job(
                "A",
                18,
                operation("mix", [("M", 3)], workers=(Need(skill="skill", level=2),)),
                operation("form", [("M", 3)], workers=(Need(skill="skill"),)),
                operation(
                    "bake",
                    [("O", 3), ("H", 5)],
                    predecessors=("mix", "form"),
                    max_wait={"mix": 6, "form": 6},
                ),
            ),
        ),
    )
    snapshot = Snapshot(scenario=scenario, blocked={"O": (Window(start=0, end=25),)})
    result = solve(snapshot, Config(objective="makespan"))
    a, b, c = result.schedule
    assert a.workers == b.workers == ("W",)
    assert a.start == 2 and a.end <= b.start and b.end == c.start
    assert c.machine == "H"
    assert any(
        "overlapping work" in error
        for error in validate_schedule(
            Problem(snapshot),
            (a, b.model_copy(update={"start": a.start, "end": a.end}), c),
        )
    )
    assert any(
        "machine unavailable" in error
        for error in validate_schedule(
            Problem(snapshot),
            (
                *result.schedule[:2],
                c.model_copy(update={"machine": "O", "end": c.start + 3}),
            ),
        )
    )


def test_cumulative_and_infeasible_material_or_skill():
    resource = Machine(id="M", name="Tray", capacity=2)
    batches = tuple(
        job(item, 6, operation("work", [("M", 3)])) for item in ("A", "B", "C")
    )
    scenario = Scenario(name="Capacity", horizon=8, machines=(resource,), jobs=batches)
    result = solve(Snapshot(scenario=scenario), Config(objective="makespan"))
    assert result.status == "OPTIMAL" and result.metrics["makespan"] == 6
    invalid = tuple(
        Assignment(job=item.id, operation="work", machine="M", start=0, end=3)
        for item in batches
    )
    assert "M: machine capacity exceeded" in validate_schedule(
        Problem(Snapshot(scenario=scenario)), invalid
    )
    assert solve(Snapshot(scenario=scenario), Config(horizon=2)).status == "INFEASIBLE"
    impossible = tuple(
        job("D", 8, operation("work", [("M", 3)], workers=(Need(skill="none"),)))
        for _ in range(1)
    )
    assert (
        solve(
            Snapshot(scenario=scenario.model_copy(update={"jobs": impossible})),
            Config(),
        ).status
        == "INFEASIBLE"
    )


def test_setup_cannot_take_place_during_downtime():
    machine = Machine(id="M", name="Mixer", setup={"A": {"B": 3}, "B": {"A": 3}})
    scenario = tiny().model_copy(update={"machines": (machine,)})
    snapshot = Snapshot(scenario=scenario, blocked={"M": (Window(start=5, end=7),)})
    exact = solve(snapshot, Config(algorithm="brute_force", objective="makespan"))
    result = solve(snapshot, Config(objective="makespan"))
    assert result.objective_value == exact.objective_value == 13
    assert not validate_schedule(Problem(snapshot), result.schedule)


def test_invalid_cycle():
    with pytest.raises(ValidationError, match="cycle"):
        Scenario(
            name="Cycle",
            machines=(Machine(id="M", name="M"),),
            jobs=(
                job(
                    "A",
                    10,
                    operation("a", [("M", 2)], predecessors=("b",)),
                    operation("b", [("M", 2)], predecessors=("a",)),
                ),
            ),
        )


def test_failure_truth_does_not_reach_solver():
    def scenario(duration):
        return tiny(
            events=(
                ExternalEvent(
                    time=1,
                    type="MACHINE_FAILURE",
                    resource="M",
                    duration=duration,
                    estimate=3,
                    policy="resume",
                ),
            )
        )

    short, long = (Factory(scenario(duration), Config()) for duration in (5, 8))
    for factory in (short, long):
        factory.advance(4)
        assert factory.aborted[0]["stop"] == 1
        assert factory.snapshot().scenario.events == ()
        assert factory.snapshot().blocked["M"][0].end == 18
    assert short.result.schedule == long.result.schedule
    short.advance(6)
    assert not short.failures
    assert all(long.failures)


def test_repeated_and_overlapping_failures_preserve_completed_and_do_not_double_count():
    scenario = Scenario(
        name="Failures",
        horizon=30,
        machines=(Machine(id="M", name="M"), Machine(id="O", name="O")),
        jobs=(
            job(
                "A",
                28,
                operation("prep", [("O", 2)]),
                operation(
                    "mix", [("M", 8)], predecessors=("prep",), interruption="resume"
                ),
            ),
        ),
        events=(
            ExternalEvent(
                time=4, type="MACHINE_FAILURE", resource="M", duration=4, estimate=4
            ),
            ExternalEvent(
                time=6, type="MACHINE_FAILURE", resource="M", duration=5, estimate=5
            ),
            ExternalEvent(
                time=5, type="MACHINE_FAILURE", resource="O", duration=5, estimate=5
            ),
        ),
    )
    a = Config(algorithm="edd", objective="makespan", allow_drop=True)
    b = Config(objective="makespan", allow_drop=True)
    comparison = Comparison(scenario, a, b)
    comparison.advance(8)
    assert comparison.phoenix.completed["A", "prep"].end == 2
    assert "M" in comparison.phoenix.failures and "O" in comparison.phoenix.failures
    comparison.advance(30)
    factory = comparison.phoenix
    assert factory.completed["A", "mix"].end - factory.completed["A", "mix"].start == 6
    assert factory.state()["actual"]["completed_quantity"] == 10
    assert (
        len([event for event in factory.log if event["type"] == "OPERATION_COMPLETED"])
        == 2
    )
    assert factory.failure_history["M"] == [{"start": 4, "end": 11}]
    other = Factory(scenario, b)
    other.advance(30)
    assert factory.completed == other.completed
    assert factory.log == other.log


def test_scrap_economics_and_optional_drop():
    scenario = tiny(
        events=(
            ExternalEvent(
                time=1,
                type="MACHINE_FAILURE",
                resource="M",
                duration=2,
                estimate=2,
                policy="scrap",
            ),
        )
    )
    factory = Factory(scenario, Config(objective="makespan", allow_drop=True))
    factory.advance(18)
    actual = factory.state()["actual"]
    assert actual["wasted_quantity"] == 10
    assert actual["waste"] == 200 and actual["unfulfilled"] == 300
    assert actual["completed_quantity"] == 10
    cases = impact(
        120, 20, Assumptions(capex=200, monthly_opex=10, failures_per_month=2)
    )
    assert cases["monthly_benefit"] == 190
    assert cases["payback_months"] == 200 / 190


def test_time_limit_never_returns_invalid_assignment():
    result = solve(Snapshot(scenario=tiny()), Config(time_limit=0.00001))
    assert result.status in {"UNKNOWN", "OPTIMAL", "FEASIBLE"}
    if result.status == "UNKNOWN":
        assert not result.schedule and result.objective_value is None


def test_material_release_budget_and_cancellation():
    from app.domain.model import Material

    machine = Machine(id="M", name="Mixer")
    scenario = Scenario(
        name="Raw material budget",
        horizon=25,
        machines=(machine,),
        materials=(Material(id="flour", quantity=2, available_at=5),),
        jobs=tuple(
            job(item, 10, operation("mix", [("M", 2)], materials={"flour": 2}))
            for item in ("A", "B")
        ),
    )
    snapshot = Snapshot(scenario=scenario)
    assert solve(snapshot, Config()).status == "INFEASIBLE"
    result = solve(snapshot, Config(allow_drop=True))
    assert result.status == "OPTIMAL"
    assert len(result.dropped) == len(result.schedule) == 1
    assert result.schedule[0].start >= 5


@pytest.mark.parametrize(
    "objective", ["on_time_volume", "overtime", "changeovers", "stability"]
)
def test_additional_objectives_agree_with_oracle(objective):
    machine = Machine(id="M", name="Mixer", setup={"A": {"B": 1}})
    staff = Worker(id="W", name="Operator", skills={"dough": 1}, regular_end=5)
    batches = (
        job("A", 4, operation("mix", [("M", 3)], workers=(Need(skill="dough"),))),
        job("B", 3, operation("mix", [("M", 3)], workers=(Need(skill="dough"),))),
    )
    scenario = Scenario(
        name="Extra objectives",
        horizon=10,
        machines=(machine,),
        workers=(staff,),
        jobs=batches,
    )
    reference = (Assignment(job="A", operation="mix", machine="M", start=1, end=4),)
    snapshot = Snapshot(scenario=scenario, reference=reference)
    expected = solve(
        snapshot, Config(objective=objective, algorithm="brute_force", allow_drop=True)
    )
    result = solve(snapshot, Config(objective=objective, allow_drop=True))
    assert result.status == expected.status == "OPTIMAL"
    assert result.objective_value == expected.objective_value


def test_seeded_random_failures_are_identical_and_hidden_until_observed():
    from app.domain.model import RandomFailures

    randomization = RandomFailures(
        probability=1,
        min_duration=3,
        max_duration=7,
        min_time=2,
        max_time=4,
        estimate=5,
    )
    scenario = tiny(random_failures=randomization)
    baseline = Config(algorithm="edd", allow_drop=True)
    phoenix = Config(allow_drop=True)
    simulation = Comparison(scenario, baseline, phoenix)
    assert simulation.phoenix.snapshot().scenario.random_failures is None
    assert not simulation.baseline.failures and not simulation.phoenix.failures
    simulation.advance(18)
    extra = ("MACHINE_FAILURE", "MACHINE_REPAIRED")

    def external(factory):
        return [
            (row["time"], row["type"]) for row in factory.log if row["type"] in extra
        ]

    assert (
        external(simulation.phoenix)
        == external(simulation.baseline)
        == external(simulation.static_baseline)
    )
    assert len(external(simulation.phoenix)) == 2
