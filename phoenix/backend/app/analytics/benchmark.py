"""Reproducible paired experiments with per-decision status and provenance."""

import hashlib
import platform
import subprocess
from collections import Counter, defaultdict
from importlib.metadata import PackageNotFoundError, version
from time import monotonic

import numpy as np

from app.domain.model import Config
from app.services.presets import preset
from app.simulation.engine import Factory
from app.simulation.events import external_events

ALGORITHM_VERSION = "phoenix-v0.4"
OPTIMIZERS = {"cp_sat", "hybrid"}
SAMPLE_METRICS = (
    "weighted_tardiness",
    "weighted_tardiness_accrued",
    "total_tardiness",
    "mean_tardiness",
    "max_tardiness",
    "economic_loss",
    "on_time_rate",
    "on_time_quantity_rate",
    "plan_rate",
    "completed_quantity",
    "unfulfilled_quantity",
    "wasted_quantity",
    "machine_utilization",
    "worker_utilization",
    "cost",
    "makespan",
    "rescheduling_latency_ms",
    "computational_time_ms",
    "solver_feasibility_rate",
    "solver_timeout_rate",
    "decision_delay_minutes",
    "model_build_ms",
    "solver_ms",
    "validation_ms",
    "request_ms",
    "variables",
    "constraints",
    "gap",
)


def environment():
    try:
        revision = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], text=True, stderr=subprocess.DEVNULL
        ).strip()
        working_tree_changed = bool(
            subprocess.check_output(["git", "status", "--porcelain"], text=True)
        )
    except (OSError, subprocess.SubprocessError):
        revision, working_tree_changed = None, None
    libraries = {}
    for package in (
        "ortools",
        "numpy",
        "pandas",
        "pydantic",
        "networkx",
        "fastapi",
        "matplotlib",
    ):
        try:
            libraries[package] = version(package)
        except PackageNotFoundError:
            pass
    try:
        from pathlib import Path

        cpu = next(
            line.split(":", 1)[1].strip()
            for line in Path("/proc/cpuinfo").read_text().splitlines()
            if line.startswith("model name")
        )
    except (OSError, StopIteration):
        cpu = platform.processor() or platform.machine()
    return {
        "python": platform.python_version(),
        "platform": platform.platform(),
        "cpu": cpu,
        "dependencies": libraries,
        "git_commit": revision,
        "working_tree_changed": working_tree_changed,
        "algorithm_version": ALGORITHM_VERSION,
    }


def describe(values):
    values = np.asarray(values, dtype=float)
    if not len(values):
        return {
            key: None
            for key in (
                "mean",
                "median",
                "std",
                "min",
                "max",
                "ci95",
                "bootstrap_ci95",
                "paired_effect_dz",
            )
        }
    mean = float(values.mean())
    deviation = float(values.std(ddof=1)) if len(values) > 1 else 0.0
    ci = None
    if len(values) >= 5:
        random = np.random.default_rng(2026)
        sampled = values[
            random.integers(0, len(values), size=(5000, len(values)))
        ].mean(axis=1)
        ci = np.quantile(sampled, [0.025, 0.975]).tolist()
    return {
        "mean": mean,
        "median": float(np.median(values)),
        "std": deviation,
        "min": float(values.min()),
        "max": float(values.max()),
        "ci95": ci,
        "bootstrap_ci95": ci,
        "paired_effect_dz": mean / deviation if deviation else None,
    }


def clustered_interval(pairs, differences):
    """Preserve paired observations and common seeds spanning scenario families."""
    buckets = defaultdict(list)
    for (left, _), difference in zip(pairs, differences):
        buckets[left["seed"]].append(difference)
    if len(buckets) < 5:
        return None
    totals = np.asarray([sum(bucket) for bucket in buckets.values()], dtype=float)
    counts = np.asarray([len(bucket) for bucket in buckets.values()], dtype=float)
    rng = np.random.default_rng(2026)
    index = rng.integers(0, len(buckets), size=(5000, len(buckets)))
    result = totals[index].sum(axis=1) / counts[index].sum(axis=1)
    return np.quantile(result, [0.025, 0.975]).tolist()


def record(scenario, config, adaptive, *, variant="", scenario_family=None):
    started = monotonic()
    result = {
        "scenario": scenario_family or scenario.name,
        "scenario_size": len(scenario.jobs),
        "seed": scenario.seed,
        "solver_seed": config.seed,
        "algorithm": config.algorithm,
        "adaptive": adaptive,
        "variant": variant,
        "time_limit_s": config.time_limit,
        "deterministic_limit": config.deterministic_time,
        "threads": config.threads,
        "execution": config.execution,
        "objective": config.objective,
    }
    try:
        factory = Factory(scenario, config, adaptive=adaptive)
        factory.advance(scenario.horizon)
        state = factory.state()
        decisions = state["decisions"]
        profiles = [entry["profile"] for entry in decisions if entry["profile"]]
        gaps = [entry["gap"] for entry in decisions if entry["gap"] is not None]
        result.update(
            state["actual"],
            status=state["plan"].status,
            decisions=len(decisions),
            statuses=dict(Counter(entry["status"] for entry in decisions)),
            raw_solver_statuses=dict(
                Counter(profile.solver_status for profile in profiles)
            ),
            solver_feasible_count=sum(entry["feasible"] for entry in decisions),
            solver_timeout_count=sum(profile.timed_out for profile in profiles),
            model_build_ms=sum(profile.build_ms for profile in profiles),
            solver_ms=sum(profile.solver_ms for profile in profiles),
            validation_ms=sum(profile.validation_ms for profile in profiles),
            variables=max((profile.variables or 0 for profile in profiles), default=0),
            constraints=max(
                (profile.constraints or 0 for profile in profiles), default=0
            ),
            gap=float(np.mean(gaps)) if gaps else None,
            successful_validated_policy=not any(
                entry["status"]
                in {
                    "INVALID_SNAPSHOT",
                    "OBJECTIVE_MISMATCH",
                    "INVALID_SCHEDULE",
                    "MODEL_INVALID",
                }
                for entry in decisions
            ),
        )
        result.update(request_ms=(monotonic() - started) * 1000)
    except Exception as error:
        result.update(
            status="ERROR",
            error=f"{type(error).__name__}: {error}",
            request_ms=(monotonic() - started) * 1000,
            successful_validated_policy=False,
        )
    return result


def summarize(records):
    groups = defaultdict(list)
    for row in records:
        groups[row["algorithm"], row["adaptive"]].append(row)
    outcome = []
    for (algorithm, adaptive), rows in sorted(groups.items()):
        ratios = sum(row.get("decisions", 0) for row in rows)
        common = [row for row in rows if row["successful_validated_policy"]]
        outcome.append(
            {
                "algorithm": algorithm,
                "adaptive": adaptive,
                "runs": len(rows),
                "valid_runs": len(common),
                "errors": len(rows) - len(common),
                "status_counts": dict(Counter(row["status"] for row in rows)),
                "feasibility_rate": sum(
                    row.get("solver_feasible_count", 0) for row in rows
                )
                / ratios
                if ratios
                else None,
                "timeout_rate": sum(row.get("solver_timeout_count", 0) for row in rows)
                / ratios
                if ratios
                else None,
                "metrics": {
                    key: describe(
                        [row[key] for row in common if row.get(key) is not None]
                    )
                    for key in SAMPLE_METRICS
                },
            }
        )
    return outcome


def comparisons(records, target="cp_sat"):
    def key(row):
        return row["scenario"], row["scenario_size"], row["seed"]

    phoenix = {
        key(row): row
        for row in records
        if row["algorithm"] == target and row["adaptive"]
    }
    groups = defaultdict(list)
    for row in records:
        if (row["algorithm"], row["adaptive"]) == (target, True):
            continue
        groups[row["algorithm"], row["adaptive"]].append(row)
    output = []
    for (algorithm, adaptive), rows in sorted(groups.items()):
        pairs = [
            (row, phoenix[key(row)])
            for row in rows
            if key(row) in phoenix
            and row["successful_validated_policy"]
            and phoenix[key(row)]["successful_validated_policy"]
        ]
        for metric in (
            "weighted_tardiness",
            "economic_loss",
            "completed_quantity",
            "on_time_quantity_rate",
            "plan_rate",
        ):
            maximizing = metric in {
                "completed_quantity",
                "on_time_quantity_rate",
                "plan_rate",
            }
            diffs = [
                (b[metric] - a[metric]) if maximizing else (a[metric] - b[metric])
                for a, b in pairs
            ]
            statistics = describe(diffs)
            confidence = clustered_interval(pairs, diffs)
            statistics.update(ci95=confidence, bootstrap_ci95=confidence)
            output.append(
                {
                    "target": target,
                    "algorithm": algorithm,
                    "adaptive": adaptive,
                    "metric": metric,
                    "pairs": len(pairs),
                    "excluded_pairs": len(rows) - len(pairs),
                    "win": sum(delta > 0 for delta in diffs),
                    "tie": sum(delta == 0 for delta in diffs),
                    "loss": sum(delta < 0 for delta in diffs),
                    "delta": statistics,
                    "values": [
                        {
                            "scenario": a["scenario"],
                            "seed": a["seed"],
                            "difference": delta,
                        }
                        for (a, _), delta in zip(pairs, diffs)
                    ],
                }
            )
    return output


def benchmark(parameters, *, on_record=None, previous=()):
    records = list(previous)
    completed = {
        (row["scenario"], row["seed"], row["algorithm"], row["adaptive"])
        for row in records
    }
    scenarios = {}
    for seed in parameters["seeds"]:
        scenario = preset(parameters["preset"], seed, parameters["size"])
        scenarios[str(seed)] = {
            "factory": scenario.model_dump(mode="json"),
            "event_tape": [
                event.model_dump(mode="json") for event in external_events(scenario)
            ],
        }
        for algorithm in parameters["algorithms"]:
            modes = (
                (True, False)
                if parameters["compare_static"] and algorithm not in OPTIMIZERS
                else (True,)
            )
            for adaptive in modes:
                if (parameters["preset"], seed, algorithm, adaptive) in completed:
                    continue
                config = Config(
                    algorithm=algorithm,
                    objective=parameters["objective"],
                    time_limit=parameters["time_limit"],
                    threads=1,
                    seed=parameters.get("solver_seed", 101),
                    allow_drop=True,
                    deterministic_time=parameters["time_limit"] * 0.15
                    if algorithm in OPTIMIZERS
                    else None,
                    execution=parameters.get("execution", "idealized"),
                )
                row = record(
                    scenario, config, adaptive, scenario_family=parameters["preset"]
                )
                records.append(row)
                if on_record:
                    on_record(row)
    summary = summarize(records)
    paired = comparisons(records)
    for row in summary:
        match = next(
            (
                item
                for item in paired
                if item["metric"] == "economic_loss"
                and (item["algorithm"], item["adaptive"])
                == (row["algorithm"], row["adaptive"])
            ),
            None,
        )
        if match and match["pairs"]:
            row.update(
                phoenix_win_rate=match["win"] / match["pairs"],
                equal_economic_rate=match["tie"] / match["pairs"],
                paired_economic_delta=match["delta"],
            )
    return {
        "parameters": parameters,
        "synthetic": True,
        "runs": records,
        "summary": summary,
        "paired": paired,
        "scenario_inputs": scenarios,
        "environment": environment(),
    }


def configuration_hash(parameters):
    import json

    return hashlib.sha256(json.dumps(parameters, sort_keys=True).encode()).hexdigest()
