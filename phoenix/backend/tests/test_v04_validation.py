import csv
import io
import json

from hypothesis import given, settings, strategies as st

from app.analytics.data_quality import report
from app.analytics.diagnostics import deadline_analysis
from app.domain.model import (
    Assignment,
    Config,
    ExternalEvent,
    Job,
    Machine,
    Mode,
    Operation,
    Scenario,
    Snapshot,
    Window,
)
from app.economics.impact import Assumptions, sensitivity
from app.optimization.base import solve
from app.optimization.constraints import Problem
from app.optimization.validator import validate_schedule
from app.services.presets import preset
from app.simulation.engine import Comparison, Factory


def one_job(policy="transfer", *, deadline=6, duration=8):
    operation = Operation(
        id="run",
        name="Run",
        modes=(
            Mode(machine="M1", duration=duration),
            Mode(machine="M2", duration=duration + 2),
        ),
        interruption=policy,
        transfer_machines=("M2",) if policy == "transfer" else None,
    )
    return Scenario(
        name="Test",
        horizon=22,
        machines=(Machine(id="M1", name="Line 1"), Machine(id="M2", name="Line 2")),
        jobs=(
            Job(
                id="J",
                name="Job",
                product="P",
                deadline=deadline,
                priority=2,
                quantity=12,
                unit_cost=30,
                unit_margin=60,
                late_fee_per_minute=4,
                operations=(operation,),
            ),
        ),
    )


@given(
    duration_a=st.integers(1, 4),
    duration_b=st.integers(1, 4),
    deadline_a=st.integers(0, 9),
    deadline_b=st.integers(0, 9),
    priority=st.integers(1, 9),
    capacity=st.integers(1, 2),
    outage=st.booleans(),
    objective=st.sampled_from(["tardiness", "weighted", "economic", "on_time_jobs"]),
)
@settings(max_examples=40, deadline=None, derandomize=True)
def test_cp_matches_independent_enumeration(
    duration_a,
    duration_b,
    deadline_a,
    deadline_b,
    priority,
    capacity,
    outage,
    objective,
):
    scenario = Scenario(
        name="Generated tiny instance",
        horizon=9,
        machines=(
            Machine(id="M1", name="A", capacity=capacity, cost_per_minute=11),
            Machine(id="M2", name="B", cost_per_minute=20),
        ),
        jobs=tuple(
            Job(
                id=key,
                name=key,
                product=key,
                deadline=due,
                priority=weight,
                unit_margin=20,
                late_fee_per_minute=13,
                operations=(
                    Operation(
                        id="O",
                        name="Operation",
                        modes=(
                            Mode(machine="M1", duration=duration),
                            Mode(machine="M2", duration=duration + 2),
                        ),
                    ),
                ),
            )
            for key, due, weight, duration in (
                ("A", deadline_a, priority, duration_a),
                ("B", deadline_b, 3, duration_b),
            )
        ),
    )
    snapshot = Snapshot(
        scenario=scenario, blocked={"M1": (Window(start=2, end=4),)} if outage else {}
    )
    settings_ = Config(time_limit=1.5, objective=objective, allow_drop=True)
    exact = solve(snapshot, settings_.model_copy(update={"algorithm": "brute_force"}))
    actual = solve(snapshot, settings_)
    assert exact.status == actual.status == "OPTIMAL"
    assert (
        exact.objective_value
        == actual.objective_value
        == actual.profile.solver_objective
    )
    assert not validate_schedule(Problem(snapshot), actual.schedule, actual.dropped)


def test_validator_rejects_unapproved_drops_and_illegal_frozen_rows():
    scenario = one_job()
    problem = Problem(Snapshot(scenario=scenario))
    assert "Invalid dropped batch list" in validate_schedule(
        problem, (), ("J",), allow_drop=False
    )
    bad = Assignment(job="J", operation="run", machine="M1", start=1, end=9)
    snapshot = Snapshot(
        scenario=scenario,
        now=2,
        fixed=(bad,),
        blocked={"M1": (Window(start=2, end=12),)},
    )
    assert solve(snapshot, Config()).status == "INVALID_SNAPSHOT"


@given(
    policy=st.sampled_from(["resume", "restart", "transfer", "scrap"]),
    estimate=st.integers(2, 4),
    actual=st.integers(4, 7),
)
@settings(max_examples=16, deadline=None, derandomize=True)
def test_event_invariants_and_recovery(policy, estimate, actual):
    scenario = one_job(policy)
    scenario = scenario.model_copy(
        update={
            "events": (
                ExternalEvent(
                    type="MACHINE_FAILURE",
                    resource="M1",
                    time=2,
                    estimate=estimate,
                    duration=actual,
                ),
                ExternalEvent(
                    type="REPAIR_ESTIMATE_UPDATED",
                    resource="M1",
                    time=3,
                    estimate=estimate,
                ),
            )
        }
    )
    factory = Factory(scenario, Config(objective="makespan"))
    factory.advance(scenario.horizon)
    timestamps = [event["time"] for event in factory.log]
    assert timestamps == sorted(timestamps)
    assert len(factory.aborted) == 1
    assert factory.aborted[0]["stop"] == 2
    finishes = [
        event for event in factory.log if event["type"] == "OPERATION_COMPLETED"
    ]
    actual_state = factory.state()["actual"]
    assert (
        actual_state["completed_quantity"] + actual_state["unfulfilled_quantity"] == 12
    )
    if policy == "scrap":
        assert not finishes and actual_state["waste"] == 360
        assert actual_state["unfulfilled"] == 720
        assert actual_state["economic_loss"] == actual_state["cost"] + 1080
    else:
        assert len(finishes) == 1
        row = factory.completed["J", "run"]
        if policy == "transfer":
            assert row.machine == "M2" and row.end - row.start == 10
        else:
            assert row.machine == "M1" and row.start >= 2 + actual
            assert row.end - row.start == (6 if policy == "resume" else 8)


def test_transfer_override_does_not_relax_authorization():
    scenario = one_job("resume")
    factory = Factory(scenario, Config(objective="makespan"))
    factory.advance(1)
    factory.inject(
        ExternalEvent(
            time=1,
            type="MACHINE_FAILURE",
            resource="M1",
            duration=3,
            estimate=3,
            policy="transfer",
        )
    )
    factory.advance(22)
    assert factory.completed["J", "run"].machine == "M1"
    assert any(event["type"] == "POLICY_OVERRIDE_REJECTED" for event in factory.log)


def test_operational_mode_and_accrued_tardiness_are_explicit():
    scenario = one_job(deadline=2)
    left = Config(algorithm="edd", objective="makespan", execution="operational")
    right = Config(objective="makespan", execution="operational")
    trial = Comparison(scenario, left, right)
    assert not trial.phoenix.running and trial.phoenix.pending_plan
    assert not trial.baseline.running and trial.baseline.pending_plan
    trial.advance(1)
    assert trial.phoenix.running["J", "run"].start == 1
    trial.advance(4)
    state = trial.state()["phoenix"]
    assert not state["actual"]["completed_quantity"]
    assert state["actual"]["open_weighted_tardiness"] == 6
    assert state["actual"]["weighted_tardiness_accrued"] == 6
    assert state["execution"] == "operational"
    trial.advance(25)
    assert trial.state()["phoenix"]["actual"]["completed_quantity"] == 12


def test_original_deadline_bottleneck_certificate_and_no_truth_leakage():
    source = preset("mixer")
    result = deadline_analysis(source, time_limit=4, worker_counterfactual=True)
    same_start = deadline_analysis(
        source.model_copy(update={"events": ()}),
        time_limit=4,
        worker_counterfactual=True,
    )
    assert result == same_start
    job = next(row for row in result["jobs"] if row["job"] == "J-006")
    assert job["deadline_slack"] == -4
    assert result["joint"]["on_time_upper"] == 5
    assert result["without_worker_constraints"]["on_time_lower"] == 7
    assert any(
        item["resource"] == "W-03" and item["overload"] == 14
        for item in result["overloads"]
    )


def test_data_quality_roundtrip_and_reject_bad_units_and_unknown_references():
    scenario = one_job().model_dump(mode="json")
    metadata = {
        "name": scenario["name"],
        "horizon": scenario["horizon"],
        "units": {"time": "minute", "quantity": "unit", "currency": "UZS"},
    }
    stream = io.StringIO()
    writer = csv.writer(stream)
    writer.writerow(("entity", "owner", "id", "payload"))
    writer.writerow(("scenario", "", "factory", json.dumps(metadata)))
    for machine in scenario["machines"]:
        writer.writerow(("machine", "", machine["id"], json.dumps(machine)))
    job = scenario["jobs"][0]
    operations = job.pop("operations")
    writer.writerow(("job", "", job["id"], json.dumps(job)))
    for operation in operations:
        writer.writerow(("operation", "J", operation["id"], json.dumps(operation)))
    result = report(stream.getvalue(), "csv")
    assert result["valid"] and not result["warnings"]
    assert result["scenario"] == one_job().model_dump(mode="json")
    result = report(
        json.dumps({"scenario": result["scenario"], "units": {"time": "hour"}}), "json"
    )
    assert not result["valid"] and result["issues"][0]["code"] == "units"
    assert not report(stream.getvalue().replace("M2", "UNKNOWN", 1), "csv")["valid"]


def test_low_or_negative_annual_return_has_no_payback():
    cases = sensitivity(
        100, 200, Assumptions(capex=5_000, monthly_opex=20, failures_per_month=7)
    )
    assert cases["expected"]["payback_months"] is None
    assert cases["expected"]["break_even_events_per_month"] is None
    assert (
        cases["conservative"]["monthly_benefit"]
        <= cases["expected"]["monthly_benefit"]
        <= cases["optimistic"]["monthly_benefit"]
    )
    assert cases["expected"]["roi_5_years"] < cases["expected"]["annual_roi"]


def test_replanning_does_not_schedule_changeover_in_the_past():
    setup = Machine(id="M1", name="Mixer", setup={"A": {"B": 3}})
    op = Operation(id="O", name="Mix", modes=(Mode(machine="M1", duration=2),))
    jobs = tuple(
        Job(id=id_, name=id_, product=id_, deadline=12, operations=(op,))
        for id_ in ("A", "B")
    )
    scenario = Scenario(
        name="Historical setup", horizon=15, machines=(setup,), jobs=jobs
    )
    finished = Assignment(job="A", operation="O", machine="M1", start=0, end=2)
    snapshot = Snapshot(
        scenario=scenario,
        now=6,
        fixed=(finished,),
        blocked={"M1": (Window(start=4, end=6),)},
    )
    result = solve(snapshot, Config(objective="makespan"))
    assert result.status == "OPTIMAL"
    assert result.schedule[1].start == 9
    assert validate_schedule(
        Problem(snapshot),
        (finished, result.schedule[1].model_copy(update={"start": 6, "end": 8})),
    )
