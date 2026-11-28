"""Schedule single-operation batches on interchangeable machines."""

import argparse
import json
from pathlib import Path
import sys

from phoenix.evaluation.metrics import core_metrics
from phoenix.models.schedule import build_schedule
from phoenix.optimization.constraints import read_scenario
from phoenix.optimization.exact import optimize
from phoenix.optimization.fifo import schedule_queue


def schedule(data: dict, *, algorithm: str = "phoenix") -> dict:
    """Return a JSON-compatible schedule and weighted tardiness metrics."""
    if algorithm not in ("phoenix", "fifo", "spt", "edd"):
        raise ValueError(f"Неизвестный алгоритм: {algorithm}.")
    jobs, machines = read_scenario(data)
    if algorithm == "phoenix":
        machines.sort(key=lambda machine: machine.available_at)
        route = optimize(jobs, machines)
    else:
        route = schedule_queue(jobs, machines, algorithm)

    rows = build_schedule(jobs, machines, route)
    return {"schedule": rows, "metrics": core_metrics(jobs, rows)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", nargs="?", type=Path, help="JSON file (default: stdin)")
    parser.add_argument("--algorithm", choices=("phoenix", "fifo", "spt", "edd"), default="phoenix")
    args = parser.parse_args()
    try:
        source = args.input.read_text(encoding="utf-8") if args.input else sys.stdin.read()
        result = schedule(json.loads(source), algorithm=args.algorithm)
    except (OSError, ValueError) as error:
        parser.exit(2, f"{error}\n")
    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
    print()


if __name__ == "__main__":
    main()
