"""Independent exhaustive integer-time oracle for tiny instances."""

from itertools import combinations, product
from time import monotonic

import networkx as nx

from app.domain.model import Assignment
from app.optimization.objective import bounds, components, normalization_limits, score
from app.optimization.validator import validate_schedule


def optimize(problem, config, deadline):
    if len(problem.operations) > 7 or problem.horizon > 40:
        return (
            "UNSUPPORTED",
            (),
            (),
            None,
            ("Brute force requires at most 7 operations and a 40-minute horizon.",),
        )
    fixed = list(problem.fixed.values())
    graph = nx.DiGraph()
    graph.add_nodes_from(problem.operations)
    for key, operation in problem.operations.items():
        graph.add_edges_from(
            ((key[0], predecessor), key) for predecessor in operation.predecessors
        )
    order = list(nx.topological_sort(graph))
    limits = bounds(problem)
    units = normalization_limits(problem)
    best = None

    def visit(pending, rows, dropped):
        nonlocal best
        if monotonic() >= deadline:
            return
        if not pending:
            if validate_schedule(problem, rows, dropped):
                return
            value = score(components(problem, rows, dropped), limits, config, units)
            if best is None or value < best[0]:
                best = value, tuple(rows), dropped
            return
        batch, operation = key = pending[0]
        roster = [problem.eligible(need) for need in problem.slots(key)]
        for mode in problem.modes(key):
            for crew in product(*roster):
                if len(set(crew)) != len(crew):
                    continue
                for start in range(
                    problem.earliest(key), problem.horizon - mode.duration + 1
                ):
                    if monotonic() >= deadline:
                        return
                    row = Assignment(
                        job=batch,
                        operation=operation,
                        machine=mode.machine,
                        start=start,
                        end=start + mode.duration,
                        workers=crew,
                        slots=crew,
                    )
                    candidate = [*rows, row]
                    if not validate_schedule(
                        problem, candidate, dropped, partial=True, check_setup=False
                    ):
                        visit(pending[1:], candidate, dropped)

    droppable = {
        job.id
        for job in problem.jobs.values()
        if job.id not in problem.snapshot.forced_drop
        and any((job.id, op.id) not in problem.fixed for op in job.operations)
    }
    for count in range(len(droppable) + 1 if config.allow_drop else 1):
        for selection in combinations(sorted(droppable), count):
            if monotonic() >= deadline:
                break
            dropped = problem.snapshot.forced_drop | set(selection)
            visit(
                [
                    key
                    for key in order
                    if key not in problem.fixed and key[0] not in dropped
                ],
                fixed,
                dropped,
            )
    timed_out = monotonic() >= deadline
    if best is None:
        return ("UNKNOWN" if timed_out else "INFEASIBLE"), (), (), None, ()
    value, rows, dropped = best
    return (
        ("FEASIBLE" if timed_out else "OPTIMAL"),
        rows,
        dropped,
        (None if timed_out else value),
        (),
    )
