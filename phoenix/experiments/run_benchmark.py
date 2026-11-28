"""Run a benchmark independently of the web application."""

import argparse
import json
from pathlib import Path

from app.analytics.benchmark import benchmark, configuration_hash
from app.schemas.requests import BenchmarkRequest
from app.services.presets import PRESETS

if __package__:
    from .scientific_study import (
        ALGORITHMS,
        source_fingerprint,
        study,
        write,
        write_csv,
    )
else:
    from scientific_study import ALGORITHMS, source_fingerprint, study, write, write_csv


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--scenario", "--preset", dest="preset", choices=PRESETS, default="mixer"
    )
    parser.add_argument("--jobs", "--size", dest="size", type=int, default=5)
    parser.add_argument(
        "--seeds",
        type=int,
        nargs="+",
        default=[1, 2, 3],
        help="Explicit random seeds or use --replications for 1 through N.",
    )
    parser.add_argument("--replications", type=int)
    parser.add_argument("--solver-seed", type=int, default=101)
    parser.add_argument("--time-limit", type=float, default=0.35)
    parser.add_argument("--algorithms", nargs="+", default=ALGORITHMS)
    parser.add_argument("--objective", default="tardiness")
    parser.add_argument("--operational", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--study", action="store_true")
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if args.study:
        study(args.out or Path("results"), args.time_limit)
        return
    args.out = args.out or Path("results/v04-experiment")
    settings = BenchmarkRequest(
        preset=args.preset,
        size=args.size,
        seeds=list(range(1, args.replications + 1))
        if args.replications is not None
        else args.seeds,
        solver_seed=args.solver_seed,
        time_limit=args.time_limit,
        algorithms=[piece for item in args.algorithms for piece in item.split(",")],
        execution="operational" if args.operational else "idealized",
        objective=args.objective,
    ).model_dump(mode="json")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    journal = args.out.with_suffix(".jsonl")
    fingerprint = configuration_hash(
        {"configuration": settings, "source": source_fingerprint()}
    )
    previous = []
    if args.resume and journal.exists():
        lines = journal.read_text(encoding="utf-8").splitlines()
        if not lines or json.loads(lines[0]).get("configuration") != fingerprint:
            parser.error("Cannot resume: the journal uses different inputs.")
        previous = [json.loads(line) for line in lines[1:] if line.strip()]
    else:
        journal.write_text(
            json.dumps({"configuration": fingerprint}) + "\n", encoding="utf-8"
        )
    with journal.open("a", encoding="utf-8") as stream:

        def checkpoint(row):
            stream.write(json.dumps(row, allow_nan=False) + "\n")
            stream.flush()

        result = benchmark(settings, on_record=checkpoint, previous=previous)
    write(args.out.with_suffix(".json"), result)
    write_csv(args.out.with_suffix(".csv"), result["runs"])
    lines = [
        "# PHOENIX benchmark",
        "",
        f"{len(result['runs'])} policy runs; scenario {args.preset}; {args.size} batches.",
    ]
    for row in result["summary"]:
        lines.append(
            f"- {row['algorithm']} ({'adaptive' if row['adaptive'] else 'static'}): {row['valid_runs']}/{row['runs']} validated policy runs."
        )
    args.out.with_suffix(".md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    shown = [
        (
            row["algorithm"] + (" · A" if row["adaptive"] else " · S"),
            row["metrics"]["economic_loss"]["mean"],
        )
        for row in result["summary"]
        if row["metrics"]["economic_loss"]["mean"] is not None
    ]
    if shown:
        fig, chart = plt.subplots(figsize=(9, 4.4), layout="constrained")
        chart.barh(
            [label for label, _ in shown],
            [value for _, value in shown],
            color="#2563a5",
        )
        chart.set(
            xlabel="Modeled economic loss (UZS)",
            title=f"{args.preset} · {args.size} batches",
        )
        fig.savefig(args.out.with_suffix(".png"), dpi=144)
        plt.close(fig)
    print(f"Saved {len(result['runs'])} runs to {args.out}.*")


if __name__ == "__main__":
    main()
