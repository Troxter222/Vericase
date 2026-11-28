"""Deadline certificates and explicit optimistic relaxations."""

from collections import defaultdict

import networkx as nx

from app.domain.model import Config, Snapshot
from app.optimization.base import solve
from app.optimization.constraints import Problem, overlap


def job_graph(job):
    graph = nx.DiGraph()
    graph.add_nodes_from(op.id for op in job.operations)
    graph.add_edges_from(
        (pred, op.id) for op in job.operations for pred in op.predecessors
    )
    return graph


def available_finish(problem, key, earliest):
    """A one-operation lower bound including simultaneous crew calendars."""
    slots = [problem.eligible(need) for need in problem.slots(key)]
    workers = {worker for eligible in slots for worker in eligible}
    best = None
    for mode in problem.modes(key):
        calendar = problem.machine_blocks[mode.machine]
        boundaries = {earliest, *(right for _, right in calendar)}
        boundaries.update(
            right for worker in workers for _, right in problem.worker_blocks[worker]
        )
        for start in sorted(value for value in boundaries if value >= earliest):
            end = start + mode.duration
            if end > problem.horizon or (best is not None and end >= best):
                break
            if any(overlap(start, end, *window) for window in calendar):
                continue
            choices = nx.Graph()
            choices.add_nodes_from(range(len(slots)), bipartite=0)
            choices.add_edges_from(
                (index, worker)
                for index, options in enumerate(slots)
                for worker in options
                if not any(
                    overlap(start, end, *window)
                    for window in problem.worker_blocks[worker]
                )
            )
            matching = (
                nx.bipartite.maximum_matching(choices, top_nodes=range(len(slots)))
                if slots
                else {}
            )
            if all(index in matching for index in range(len(slots))):
                best = end
                break
    return best


def deadline_analysis(
    scenario, *, realized=(), time_limit=0.8, worker_counterfactual=False
):
    """Scheduled external failures are excluded from the prospective calculation."""
    scenario = scenario.model_copy(update={"events": (), "random_failures": None})
    snapshot = Snapshot(scenario=scenario)
    problem = Problem(snapshot)
    actual = defaultdict(dict)
    for row in realized:
        actual[row.job][row.operation] = row.end
    rows, demand = [], defaultdict(list)
    for job in scenario.jobs:
        graph = job_graph(job)
        order = list(nx.topological_sort(graph))
        length = {
            op: min(mode.duration for mode in problem.modes((job.id, op)))
            for op in order
        }
        path, earliest, tails = {}, {}, {}
        blockers = []
        for op in reversed(order):
            tails[op] = max(
                (length[other] + tails[other] for other in graph.successors(op)),
                default=0,
            )
        for op in order:
            parents = list(graph.predecessors(op))
            path[op] = length[op] + max((path[parent] for parent in parents), default=0)
            key = (job.id, op)
            if any(earliest[parent] is None for parent in parents):
                earliest[op] = None
            else:
                start = max(
                    problem.earliest(key), *(earliest[parent] for parent in parents), 0
                )
                earliest[op] = available_finish(problem, key, start)
                if earliest[op] is None:
                    blockers.append(op)
            latest_end = job.deadline - tails[op]
            for need in problem.slots(key):
                eligible = problem.eligible(need)
                if len(eligible) == 1:
                    demand["worker", eligible[0]].append(
                        (latest_end, length[op], job.id)
                    )
            modes = problem.modes(key)
            if len(modes) == 1:
                demand["machine", modes[0].machine].append(
                    (latest_end, modes[0].duration * modes[0].load, job.id)
                )
        critical = max(path.values())
        optimistic = (
            max(earliest.values())
            if all(value is not None for value in earliest.values())
            else None
        )
        status = (
            "CALENDAR_BLOCKED"
            if optimistic is None
            else "STRUCTURAL_LATE"
            if optimistic > job.deadline
            else "INDIVIDUALLY_POSSIBLE"
        )
        exact = None
        proof = None
        if len(scenario.jobs) <= 12 and optimistic is not None:
            isolated = snapshot.model_copy(
                update={"scenario": scenario.model_copy(update={"jobs": (job,)})}
            )
            minimum = solve(
                isolated, Config(objective="makespan", time_limit=min(0.15, time_limit))
            )
            proof = minimum.status
            if minimum.status == "OPTIMAL":
                exact = minimum.metrics["makespan"]
                status = (
                    "STRUCTURAL_LATE"
                    if exact > job.deadline
                    else "INDIVIDUALLY_FEASIBLE"
                )
            elif minimum.status == "INFEASIBLE":
                status = "ISOLATED_INFEASIBLE"
        end = (
            max(actual[job.id].values())
            if len(actual[job.id]) == len(job.operations)
            else None
        )
        bound = exact if exact is not None else optimistic
        rows.append(
            {
                "job": job.id,
                "deadline": job.deadline,
                "release": job.release,
                "quantity": job.quantity,
                "critical_path_duration": critical,
                "earliest_completion_lower_bound": optimistic,
                "earliest_completion": exact,
                "deadline_slack": job.deadline - bound if bound is not None else None,
                "actual_completion": end,
                "tardiness": max(0, end - job.deadline) if end is not None else None,
                "status": status,
                "blocking_operations": blockers,
                "proof": proof,
            }
        )

    overloads = []
    for (kind, resource), tasks in demand.items():
        calendar = (
            problem.worker_blocks[resource]
            if kind == "worker"
            else problem.machine_blocks[resource]
        )
        capacity = 1 if kind == "worker" else problem.machines[resource].capacity
        largest = None
        for cutoff in sorted(
            {min(problem.horizon, max(0, end)) for end, _, _ in tasks}
        ):
            necessary = [item for item in tasks if item[0] <= cutoff]
            available = capacity * (
                cutoff
                - sum(
                    max(0, min(cutoff, right) - left)
                    for left, right in calendar
                    if left < cutoff
                )
            )
            required = sum(minutes for _, minutes, _ in necessary)
            if available < required and (
                largest is None or required - available > largest["overload"]
            ):
                largest = {
                    "kind": kind,
                    "resource": resource,
                    "by": cutoff,
                    "required": required,
                    "available": available,
                    "overload": required - available,
                    "jobs": sorted({job for _, _, job in necessary}),
                }
        if largest:
            overloads.append(largest)

    def joint(candidate):
        result = solve(
            candidate,
            Config(objective="on_time_jobs", allow_drop=True, time_limit=time_limit),
        )
        unit = len(scenario.jobs) + 1
        # One unit of lateness dominates every drop tie-break.
        lower = (
            len(scenario.jobs) - result.metrics["late_or_missing_jobs"]
            if result.objective_value is not None
            else None
        )
        upper = (
            len(scenario.jobs) - int(max(0, result.best_bound)) // unit
            if result.best_bound is not None
            else len(scenario.jobs)
        )
        return {
            "status": result.status,
            "on_time_lower": lower,
            "on_time_upper": upper,
            "weighted_tardiness": result.metrics.get("weighted_tardiness"),
            "gap": result.gap,
        }

    relaxed = None
    if worker_counterfactual:
        jobs = tuple(
            job.model_copy(
                update={
                    "operations": tuple(
                        op.model_copy(update={"workers": ()}) for op in job.operations
                    )
                }
            )
            for job in scenario.jobs
        )
        relaxed = joint(
            snapshot.model_copy(
                update={"scenario": scenario.model_copy(update={"jobs": jobs})}
            )
        )
    return {
        "synthetic": scenario.synthetic,
        "basis": "known calendars, no future failures",
        "jobs": rows,
        "overloads": sorted(overloads, key=lambda item: -item["overload"]),
        "joint": joint(snapshot),
        "without_worker_constraints": relaxed,
    }
