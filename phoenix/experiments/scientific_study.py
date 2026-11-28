"""Execute the predeclared V0.4 synthetic research protocol and render the figures."""

import argparse
import csv
import hashlib
import json
import resource
import subprocess
import sys
from pathlib import Path

import numpy as np
from app.analytics.benchmark import (
    benchmark,
    comparisons,
    environment,
    record,
    summarize,
)
from app.analytics.diagnostics import deadline_analysis
from app.domain.model import Config, ExternalEvent
from app.services.presets import preset
from app.simulation.engine import Factory

ROOT = Path(__file__).resolve().parents[1]
MAIN_FAMILIES = ["normal", "mixer", "simultaneous"]
SEEDS = list(range(1, 11))
ALGORITHMS = [
    "fifo",
    "spt",
    "edd",
    "wspt",
    "critical_ratio",
    "greedy",
    "cp_sat",
    "hybrid",
]
SIZES = [3, 5, 10, 20, 50, 100, 200, 500]
REPAIRS = [10, 20, 32, 55, 90]
STRESS = [
    "sole_oven",
    "all_mixers",
    "staff",
    "materials",
    "tight",
    "peak",
    "repeated",
    "long_repair",
    "repair_extension",
    "restricted_capacity",
    "light",
    "loose",
    "high_utilization",
    "oven",
    "stress",
    "critical_staff",
    "decision_timeout",
]


def write(path, data):
    temp = path.with_name(path.name + ".tmp")
    temp.write_text(
        json.dumps(data, indent=2, ensure_ascii=False, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    temp.replace(path)


def write_csv(path, rows):
    columns = list(dict.fromkeys(key for row in rows for key in row))
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=columns)
        writer.writeheader()
        for row in rows:
            writer.writerow(
                {
                    key: json.dumps(value, ensure_ascii=False, sort_keys=True)
                    if isinstance(value, (dict, list))
                    else value
                    for key, value in row.items()
                }
            )


def config(algorithm, seconds, **updates):
    return Config(
        algorithm=algorithm,
        time_limit=seconds,
        seed=101,
        threads=1,
        allow_drop=True,
        deterministic_time=seconds * 0.15
        if algorithm in {"cp_sat", "hybrid"}
        else None,
        **updates,
    )


def source_fingerprint():
    digest = hashlib.sha256()
    sources = list((ROOT / "backend/app").rglob("*.py")) + list(
        (ROOT / "experiments").glob("*.py")
    )
    for file in sorted(sources):
        digest.update(file.relative_to(ROOT).as_posix().encode())
        digest.update(file.read_bytes())
    return digest.hexdigest()


def probe(size, algorithm, budget, variant="standard"):
    scenario = preset("normal", 1, size)
    if variant == "shorter_route":
        jobs = tuple(
            job.model_copy(update={"operations": job.operations[:4]})
            for job in scenario.jobs
        )
        scenario = scenario.model_copy(update={"jobs": jobs})
    elif variant == "denser_route":
        jobs = tuple(
            job.model_copy(
                update={
                    "operations": tuple(
                        operation.model_copy(
                            update={
                                "predecessors": tuple(
                                    previous.id for previous in job.operations[:index]
                                )
                            }
                        )
                        for index, operation in enumerate(job.operations)
                    )
                }
            )
            for job in scenario.jobs
        )
        scenario = scenario.model_copy(update={"jobs": jobs})
    elif variant == "fixed_machines":
        jobs = tuple(
            job.model_copy(
                update={
                    "operations": tuple(
                        operation.model_copy(update={"modes": operation.modes[:1]})
                        for operation in job.operations
                    )
                }
            )
            for job in scenario.jobs
        )
        scenario = scenario.model_copy(update={"jobs": jobs})
    elif variant == "larger_crew":
        oven_operator = next(
            worker for worker in scenario.workers if worker.id == "W-03"
        )
        workers = (*scenario.workers, oven_operator.model_copy(update={"id": "W-06"}))
        scenario = scenario.model_copy(update={"workers": workers})
    elif variant == "outages":
        scenario = preset("stress", 1, size)
    row = record(
        scenario,
        config(algorithm, budget),
        True,
        scenario_family="normal",
    )
    row["variant"] = variant
    scale = 1024 * 1024 if sys.platform == "darwin" else 1024
    row["peak_process_rss_mib"] = (
        resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / scale
    )
    return row


def scaling(budget):
    cases = [(size, "standard") for size in SIZES]
    cases.extend(
        (20, variant)
        for variant in (
            "shorter_route",
            "denser_route",
            "fixed_machines",
            "larger_crew",
            "outages",
        )
    )
    for size, variant in cases:
        for algorithm in ("edd", "cp_sat", "hybrid"):
            try:
                run = subprocess.run(
                    [
                        sys.executable,
                        __file__,
                        "--probe",
                        str(size),
                        algorithm,
                        str(budget),
                        variant,
                    ],
                    cwd=ROOT,
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=True,
                )
                row = json.loads(run.stdout)
            except subprocess.TimeoutExpired:
                row = {
                    "scenario_size": size,
                    "algorithm": algorithm,
                    "status": "PROCESS_TIMEOUT",
                    "variant": variant,
                }
            except (subprocess.SubprocessError, ValueError) as error:
                row = {
                    "scenario_size": size,
                    "algorithm": algorithm,
                    "status": "ERROR",
                    "error": str(error),
                    "variant": variant,
                }
            yield row


def drop_manual(scenario):
    manuals = {
        resource.id for resource in scenario.machines if resource.kind == "manual"
    }
    jobs = []
    for job in scenario.jobs:
        ops = []
        for op in job.operations:
            modes = (
                tuple(mode for mode in op.modes if mode.machine not in manuals)
                or op.modes
            )
            ops.append(op.model_copy(update={"modes": modes}))
        jobs.append(job.model_copy(update={"operations": tuple(ops)}))
    return scenario.model_copy(update={"jobs": tuple(jobs)})


def relax_labor(scenario):
    return scenario.model_copy(
        update={
            "jobs": tuple(
                job.model_copy(
                    update={
                        "operations": tuple(
                            op.model_copy(update={"workers": ()})
                            for op in job.operations
                        )
                    }
                )
                for job in scenario.jobs
            )
        }
    )


def ablation(budget):
    for seed in range(1, 4):
        baseline = preset("mixer", seed, 5)
        restricted = drop_manual(baseline)
        for label, scenario, algorithm, adaptive, options in (
            ("A static EDD", baseline, "edd", False, {}),
            ("B adaptive EDD", baseline, "edd", True, {}),
            ("C CP-SAT, manual excluded", restricted, "cp_sat", True, {}),
            ("D CP-SAT, manual allowed", baseline, "cp_sat", True, {}),
            (
                "E labor relaxed, analytical only",
                relax_labor(baseline),
                "cp_sat",
                True,
                {},
            ),
            (
                "F weighted, stability off",
                baseline,
                "cp_sat",
                True,
                {"objective": "weighted", "weights": {"stability": 0}},
            ),
            (
                "G weighted, stability on",
                baseline,
                "cp_sat",
                True,
                {"objective": "weighted", "weights": {"stability": 2}},
            ),
        ):
            yield record(
                scenario,
                config(algorithm, budget, **options),
                adaptive,
                variant=label,
                scenario_family="mixer",
            )


def stress(budget):
    for family in STRESS:
        scenario = preset(
            family if family not in {"critical_staff", "decision_timeout"} else "mixer",
            1,
            5,
        )
        if family == "critical_staff":
            scenario = scenario.model_copy(
                update={
                    "events": (
                        ExternalEvent(
                            time=0,
                            type="WORKER_UNAVAILABLE",
                            resource="W-03",
                            duration=scenario.horizon,
                        ),
                    )
                }
            )
        for algorithm in ("edd", "cp_sat", "hybrid"):
            yield record(
                scenario,
                config(algorithm, 0.00001 if family == "decision_timeout" else budget),
                True,
                scenario_family=family,
            )


def repair_sensitivity(budget):
    for duration in REPAIRS:
        for seed in (1, 2, 3):
            scenario = preset("mixer", seed, 5, repair_minutes=duration)
            for algo in ("edd", "cp_sat"):
                yield {
                    "repair_minutes": duration,
                    **record(
                        scenario, config(algo, budget), True, scenario_family="mixer"
                    ),
                }


def demo():
    scenario = preset("mixer", 1)
    output = {}
    final = ()
    for algorithm in ("edd", "cp_sat", "hybrid"):
        solver = config(algorithm, 2)
        factory = Factory(scenario, solver)
        factory.advance(scenario.horizon)
        state = factory.state()
        output[algorithm] = {
            "actual": state["actual"],
            "status": state["plan"].status,
            "searches": [decision["status"] for decision in state["decisions"]],
        }
        if algorithm == "cp_sat":
            final = state["completed"]
    return {
        "scenario": scenario.model_dump(mode="json"),
        "results": output,
        "diagnostics": deadline_analysis(
            scenario, realized=final, time_limit=4, worker_counterfactual=True
        ),
    }


def figures(out, main, paired, scale, ablations, repairs):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.style.use("seaborn-v0_8-whitegrid")
    active = [
        row for row in main if row["adaptive"] and row["successful_validated_policy"]
    ]
    names = [
        name for name in ALGORITHMS if any(row["algorithm"] == name for row in active)
    ]
    colors = [
        "#2563a5" if name not in {"cp_sat", "hybrid"} else "#da681d" for name in names
    ]

    def save(name, title, label, render, *, height=5.0):
        fig, ax = plt.subplots(figsize=(9.8, height), layout="constrained")
        render(ax)
        ax.set_title(title, loc="left", fontweight="bold")
        ax.set_ylabel(label)
        fig.savefig(out / (name + ".png"), dpi=156)
        plt.close(fig)

    for file, title, metric, label in (
        (
            "algorithm_comparison",
            "Realized weighted tardiness",
            "weighted_tardiness",
            "Priority × minutes",
        ),
        (
            "economic_loss_comparison",
            "Mean modeled economic loss",
            "economic_loss",
            "UZS",
        ),
        (
            "on_time_completion",
            "Share of batches completed on time",
            "on_time_rate",
            "Share",
        ),
    ):
        values = [
            np.mean([row[metric] for row in active if row["algorithm"] == name])
            for name in names
        ]
        save(
            file,
            title,
            label,
            lambda ax, data=values: ax.bar(names, data, color=colors),
        )
    save(
        "loss_distribution",
        "Economic loss by adaptive strategy",
        "UZS",
        lambda ax: ax.boxplot(
            [
                [row["economic_loss"] for row in active if row["algorithm"] == name]
                for name in names
            ],
            tick_labels=names,
            showmeans=True,
        ),
    )

    def scale_chart(ax):
        for name in ("edd", "cp_sat", "hybrid"):
            rows = [
                item
                for item in scale
                if item["algorithm"] == name
                and item.get("request_ms")
                and item["variant"] == "standard"
            ]
            ax.plot(
                [row["scenario_size"] for row in rows],
                [row["request_ms"] for row in rows],
                "-o",
                label=name,
            )
        ax.set(xlabel="Batches", xscale="log", yscale="log")
        ax.legend()

    save(
        "performance_scaling",
        "Shift processing time in isolated processes",
        "Milliseconds",
        scale_chart,
    )

    def ablation_chart(ax):
        labels = list(dict.fromkeys(row["variant"] for row in ablations))
        values = [
            np.mean(
                [
                    row["economic_loss"]
                    for row in ablations
                    if row["variant"] == label and row["successful_validated_policy"]
                ]
            )
            for label in labels
        ]
        ax.barh(labels, values, color="#2563a5")
        ax.invert_yaxis()
        ax.set_xlabel("Modeled economic loss, UZS")

    save(
        "ablation_study",
        "Ablation and separately labeled labor relaxation",
        "",
        ablation_chart,
        height=5.5,
    )

    def wins(ax):
        rows = [
            row
            for row in paired
            if row["metric"] == "economic_loss" and row["adaptive"]
        ]
        labels = [row["algorithm"] for row in rows]
        bottom = np.zeros(len(rows))
        for kind, color in (
            ("win", "#23805c"),
            ("tie", "#9ca3af"),
            ("loss", "#bd4b32"),
        ):
            values = [row[kind] for row in rows]
            ax.bar(labels, values, bottom=bottom, label=kind, color=color)
            bottom += values
        ax.legend()

    save(
        "win_tie_loss",
        "CP-SAT vs. alternative adaptive strategies",
        "Matched scenarios",
        wins,
    )

    def repairs_chart(ax):
        for algorithm in ("edd", "cp_sat"):
            means = [
                np.mean(
                    [
                        row["economic_loss"]
                        for row in repairs
                        if row["repair_minutes"] == duration
                        and row["algorithm"] == algorithm
                        and row["successful_validated_policy"]
                    ]
                )
                for duration in REPAIRS
            ]
            ax.plot(REPAIRS, means, "-o", label=algorithm)
        ax.set_xlabel("Actual repair duration (minutes); estimate unchanged")
        ax.legend()

    save(
        "repair_duration_sensitivity",
        "Mixer repair duration sensitivity",
        "Modeled economic loss, UZS",
        repairs_chart,
    )


def study(out, budget):
    out.mkdir(parents=True, exist_ok=True)
    settings = {
        "scenario_families": MAIN_FAMILIES,
        "seeds": SEEDS,
        "solver_seed": 101,
        "algorithms": ALGORITHMS,
        "per_decision_s": budget,
        "deterministic_budget_multiplier": 0.15,
        "threads": 1,
        "scaling_sizes": SIZES,
        "repair_durations": REPAIRS,
        "stress_families": STRESS,
        "synthetic": True,
    }
    write(out / "benchmark_config.json", settings)
    write(
        out / "environment.json",
        {**environment(), "source_sha256": source_fingerprint()},
    )
    raw, scenarios = [], {}
    for family in MAIN_FAMILIES:
        result = benchmark(
            {
                "preset": family,
                "size": 5,
                "seeds": SEEDS,
                "algorithms": ALGORITHMS,
                "objective": "tardiness",
                "time_limit": budget,
                "compare_static": True,
            }
        )
        raw.extend(result["runs"])
        scenarios[family] = result["scenario_inputs"]
        write_csv(out / "raw_results.csv", raw)
        print(f"{family}: {len(result['runs'])} replications", flush=True)
    paired = comparisons(raw) + [
        row
        for row in comparisons(raw, "hybrid")
        if row["algorithm"] == "cp_sat" and row["adaptive"]
    ]
    statistics = {
        "method": "paired percentile bootstrap of mean clustered by scenario seed, 5000 resamples, seed 2026; exploratory intervals",
        "comparisons": paired,
    }
    write(out / "statistical_analysis.json", statistics)
    aggregate = [
        {
            "algorithm": a["algorithm"],
            "adaptive": a["adaptive"],
            "runs": a["runs"],
            "valid_runs": a["valid_runs"],
            "feasibility_rate": a["feasibility_rate"],
            "timeout_rate": a["timeout_rate"],
            "metric": key,
            **summary,
        }
        for a in summarize(raw)
        for key, summary in a["metrics"].items()
    ]
    write_csv(out / "aggregated_results.csv", aggregate)
    scales = []
    for row in scaling(budget):
        scales.append(row)
        write_csv(out / "scaling_results.csv", scales)
    labs, stress_rows, repairs = (
        list(ablation(budget)),
        list(stress(budget)),
        list(repair_sensitivity(budget)),
    )
    write_csv(out / "ablation_results.csv", labs)
    write_csv(out / "stress_results.csv", stress_rows)
    write_csv(out / "repair_sensitivity.csv", repairs)
    write(
        out / "scenario_results.json",
        {
            "inputs": scenarios,
            "original_demo": demo(),
            "stress": stress_rows,
            "ablation": labs,
            "repair_sensitivity": repairs,
        },
    )
    figures(
        out,
        raw,
        [row for row in paired if row["target"] == "cp_sat"],
        scales,
        labs,
        repairs,
    )
    feasibility = [row for row in summarize(raw) if row["adaptive"]]
    lines = [
        "# PHOENIX V0.4 — Synthetic benchmark",
        "",
        f"{len(raw)} policy runs across {len(SEEDS) * len(MAIN_FAMILIES)} paired inputs.",
        "",
        "| Algorithm | Valid / total | Mean loss (UZS) | On time | Solver feasible | Timeout |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for row in feasibility:
        economic = row["metrics"]["economic_loss"]["mean"]
        timely = row["metrics"]["on_time_rate"]["mean"]
        lines.append(
            f"| {row['algorithm']} | {row['valid_runs']}/{row['runs']} | {economic:,.1f} | {timely:.1%} | {row['feasibility_rate']:.1%} | {row['timeout_rate']:.1%} |"
        )
    (out / "benchmark_summary.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(
        f"Saved {len(raw)} main, {len(scales)} scaling, {len(labs)} ablation and {len(stress_rows)} stress runs.",
        flush=True,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=ROOT / "results")
    parser.add_argument("--budget", type=float, default=0.35)
    parser.add_argument("--probe", nargs=4)
    args = parser.parse_args()
    if args.probe:
        size, algorithm, budget, variant = args.probe
        print(json.dumps(probe(int(size), algorithm, float(budget), variant)))
    else:
        study(args.out, args.budget)


if __name__ == "__main__":
    main()
