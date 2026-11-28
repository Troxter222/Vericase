"""Optimization entry point with a common budget and independent verification."""

from time import monotonic

from app.analytics.metrics import metrics
from app.domain.model import Config, Incumbent, Result, Snapshot, SolverProfile
from app.optimization import brute_force, cp_sat, edd, fifo, greedy, spt, wspt
from app.optimization.constraints import Problem
from app.optimization.dispatch import dispatch
from app.optimization.objective import bounds, normalization_limits, score
from app.optimization.validator import validate_schedule

STRATEGIES = {
    "fifo": fifo,
    "spt": spt,
    "edd": edd,
    "wspt": wspt,
    "greedy": greedy,
    "brute_force": brute_force,
}
SUCCESS = {"FEASIBLE", "OPTIMAL"}


def verified_score(problem, rows, dropped, config):
    indicators = metrics(problem, rows, dropped)
    return indicators, score(
        indicators, bounds(problem), config, normalization_limits(problem)
    )


def solve(snapshot: Snapshot, config: Config) -> Result:
    started = monotonic()
    deadline = started + config.time_limit
    problem = Problem(snapshot, config.horizon)
    trace: list[Incumbent] = []
    base_profile = SolverProfile(time_limit_s=config.time_limit)

    def report(status, profile=base_profile, **kwargs):
        return Result(
            status=status,
            algorithm=config.algorithm,
            elapsed_ms=(monotonic() - started) * 1000,
            progress=tuple(trace),
            profile=profile,
            **kwargs,
        )

    frozen_errors = validate_schedule(
        problem, snapshot.fixed, snapshot.forced_drop, partial=True
    )
    if frozen_errors:
        return report("INVALID_SNAPSHOT", diagnostics=tuple(frozen_errors))
    if config.algorithm in {"cp_sat", "hybrid"}:
        incumbent = None
        if config.algorithm == "hybrid":
            heuristic = dispatch(
                problem,
                config,
                "edd",
                min(deadline, monotonic() + config.time_limit * 0.25),
            )
            if heuristic[0] == "FEASIBLE" and not validate_schedule(
                problem,
                heuristic[1],
                heuristic[2],
                allow_drop=config.allow_drop,
            ):
                incumbent = heuristic
        status, rows, dropped, bound, diagnostics, profile = cp_sat.optimize(
            problem,
            config,
            trace,
            deadline,
            incumbent[1] if incumbent else (),
        )
        if incumbent and status != "MODEL_INVALID":
            verified = verified_score(problem, incumbent[1], incumbent[2], config)[1]
            if status == "INFEASIBLE":
                return report(
                    "OBJECTIVE_MISMATCH",
                    profile,
                    diagnostics=(
                        "CP-SAT rejected an independently feasible incumbent.",
                    ),
                )
            if status == "UNKNOWN" or (
                status == "FEASIBLE"
                and profile.solver_objective is not None
                and verified < profile.solver_objective
            ):
                status, rows, dropped, _, _ = incumbent
                profile = profile.model_copy(update={"incumbent_source": "dispatch"})
                diagnostics += ("Used independently validated EDD incumbent.",)
    else:
        if config.algorithm == "critical_ratio":
            status, rows, dropped, bound, diagnostics = dispatch(
                problem, config, config.algorithm, deadline
            )
        else:
            status, rows, dropped, bound, diagnostics = STRATEGIES[
                config.algorithm
            ].optimize(problem, config, deadline)
        profile = base_profile.model_copy(
            update={
                "solver_ms": (monotonic() - started) * 1000,
                "solver_status": status,
                "incumbent_source": "dispatch"
                if status in SUCCESS and config.algorithm != "brute_force"
                else None,
                "timed_out": status == "UNKNOWN"
                or "Dispatch time limit reached." in diagnostics
                or (config.algorithm == "brute_force" and status == "FEASIBLE"),
            }
        )
    if status not in SUCCESS:
        return report(status, profile, diagnostics=diagnostics)
    validation_started = monotonic()
    rows = tuple(
        sorted(rows, key=lambda row: (row.start, row.machine, row.job, row.operation))
    )
    dropped = tuple(sorted(dropped))
    violations = validate_schedule(problem, rows, dropped, allow_drop=config.allow_drop)
    profile = profile.model_copy(
        update={"validation_ms": (monotonic() - validation_started) * 1000}
    )
    if violations:
        return report("INVALID_SCHEDULE", profile, diagnostics=tuple(violations))
    indicators, value = verified_score(problem, rows, dropped, config)
    if profile.incumbent_source == "solver" and profile.solver_objective != value:
        return report(
            "OBJECTIVE_MISMATCH",
            profile,
            diagnostics=(
                f"Solver objective {profile.solver_objective}; independent recomputation {value}.",
            ),
        )
    gap = None if bound is None else max(0, value - bound) / max(1, abs(value))
    return report(
        status,
        profile,
        schedule=rows,
        dropped=dropped,
        metrics=indicators,
        objective_value=value,
        best_bound=bound,
        gap=gap,
        diagnostics=diagnostics,
    )
