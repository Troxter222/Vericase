"""Deterministic serial dispatch with feasible calendar insertion."""

from fractions import Fraction
from functools import cache
from itertools import product
from time import monotonic

from app.domain.model import Assignment
from app.optimization.constraints import overlap
from app.optimization.validator import validate_schedule
from app.optimization.objective import (
    normalization_limits,
    normalization_step,
    stability,
    worker_cost,
)


def crews(problem, key):
    for slots in product(*(problem.eligible(need) for need in problem.slots(key))):
        if len(set(slots)) == len(slots):
            yield slots


def candidate_times(problem, key, mode, slots, rows):
    earliest = problem.earliest(key)
    predecessors = problem.operations[key].predecessors
    earliest = max(
        earliest,
        *(
            row.end
            for row in rows
            if row.job == key[0] and row.operation in predecessors
        ),
        0,
    )
    machine_rows = [row for row in rows if row.machine == mode.machine]
    relevant_workers = set(slots)
    points = {earliest}
    points.update(row.end for row in rows if relevant_workers.intersection(row.workers))
    points.update(row.end for row in machine_rows)
    machine_blocks = problem.machine_blocks[mode.machine]
    points.update(end for _, end in machine_blocks)
    points.update(end for worker in slots for _, end in problem.worker_blocks[worker])
    setups = {problem.setup(mode.machine, row.job, key[0]) for row in machine_rows}
    points.update(
        row.end + problem.setup(mode.machine, row.job, key[0]) for row in machine_rows
    )
    points.update(end + setup for _, end in machine_blocks for setup in setups)
    points.update(problem.snapshot.now + setup for setup in setups)
    return sorted(
        start
        for start in points
        if earliest <= start <= problem.horizon - mode.duration
    )


def fits(problem, key, mode, slots, start, rows):
    end = start + mode.duration
    operation = problem.operations[key]
    for row in rows:
        if row.job == key[0] and row.operation in operation.predecessors:
            if start < row.end or start - row.end > operation.max_wait.get(
                row.operation, problem.horizon
            ):
                return False
    if any(
        overlap(start, end, *block) for block in problem.machine_blocks[mode.machine]
    ):
        return False
    for worker in slots:
        if any(overlap(start, end, *block) for block in problem.worker_blocks[worker]):
            return False
        if any(
            worker in row.workers and overlap(start, end, row.start, row.end)
            for row in rows
        ):
            return False
    machine = problem.machines[mode.machine]
    entries = [row for row in rows if row.machine == mode.machine]
    concurrent = [row for row in entries if overlap(start, end, row.start, row.end)]
    if concurrent:
        changes = sorted(
            (time, change)
            for row in concurrent
            for time, change in (
                (max(start, row.start), problem.mode(row.key, machine.id).load),
                (min(end, row.end), -problem.mode(row.key, machine.id).load),
            )
        )
        load = mode.load
        for _, change in changes:
            load += change
            if load > machine.capacity:
                return False
    if machine.setup:
        previous = max(
            (row for row in entries if row.end <= start),
            key=lambda row: row.end,
            default=None,
        )
        following = min(
            (row for row in entries if row.start >= end),
            key=lambda row: row.start,
            default=None,
        )
        pairs = []
        if previous:
            pairs.append((previous.end, start, previous.job, key[0]))
        if following:
            pairs.append((end, following.start, key[0], following.job))
        for left, right, first, second in pairs:
            setup = problem.setup(machine.id, first, second)
            if setup and (
                right - left < setup
                or (right == start and start - setup < problem.snapshot.now)
                or any(
                    overlap(right - setup, right, *block)
                    for block in problem.machine_blocks[machine.id]
                )
            ):
                return False
    return True


def placements(problem, key, rows, deadline):
    usage = problem.material_usage(rows)
    if any(
        usage[item] + amount > problem.materials[item].quantity
        for item, amount in problem.operations[key].materials.items()
    ):
        return
    for mode in problem.modes(key):
        for slots in crews(problem, key):
            for start in candidate_times(problem, key, mode, slots, rows):
                if monotonic() >= deadline:
                    return
                if fits(problem, key, mode, slots, start, rows):
                    yield Assignment(
                        job=key[0],
                        operation=key[1],
                        machine=mode.machine,
                        start=start,
                        end=start + mode.duration,
                        workers=slots,
                        slots=slots,
                    )
                    break


def critical_tails(problem):
    successors = {key: [] for key in problem.operations}
    for key, op in problem.operations.items():
        for predecessor in op.predecessors:
            successors[key[0], predecessor].append(key)

    @cache
    def length(key):
        return min(mode.duration for mode in problem.modes(key)) + max(
            (length(other) for other in successors[key]), default=0
        )

    return {key: length(key) for key in problem.operations}


def queue_key(problem, key, algorithm, position, tails, now):
    job = problem.jobs[key[0]]
    duration = min(mode.duration for mode in problem.modes(key))
    ranked = {
        "fifo": (job.release,),
        "spt": (duration,),
        "edd": (job.deadline,),
        "wspt": (Fraction(duration, job.priority),),
        "critical_ratio": (Fraction(job.deadline - max(now, job.release), tails[key]),),
    }
    return (*ranked.get(algorithm, ()), position[key[0]], key[1])


def local_cost(problem, row, config, limits, tails):
    job = problem.jobs[row.job]
    duration = min(mode.duration for mode in problem.modes(row.key))
    tail = tails[row.key] - duration
    optimistic_end = row.end + tail
    delay = max(0, optimistic_end - job.deadline) - max(
        0, problem.earliest(row.key) + tails[row.key] - job.deadline
    )
    if config.objective in {"economic", "weighted"}:
        cost = (row.end - row.start) * problem.machines[row.machine].cost_per_minute
        cost += sum(
            worker_cost(problem.workers[worker], row.start, row.end, problem.horizon)
            for worker in row.workers
        )
        if config.objective == "economic":
            return (
                cost
                + delay * job.late_fee_per_minute
                + config.weights.stability * stability(problem, row)
            )
        return sum(
            getattr(config.weights, key) * value / normalization_step(limits[key])
            for key, value in (
                ("delay", delay * job.priority),
                ("cost", cost),
                ("stability", stability(problem, row)),
                ("makespan", row.end),
            )
        )
    return row.end if config.objective == "makespan" else delay * job.priority


def timeout(problem, rows, pending, dropped, config):
    diagnostic = ("Dispatch time limit reached.",)
    if not config.allow_drop:
        return "UNKNOWN", (), (), None, diagnostic
    cancelled = dropped | {key[0] for key in pending}
    eligible = [
        row for row in rows if row.key in problem.fixed or row.job not in cancelled
    ]
    # Removing a partially dispatched job can introduce a new adjacent changeover.
    if validate_schedule(problem, eligible, cancelled):
        return "UNKNOWN", (), (), None, diagnostic
    return "FEASIBLE", eligible, cancelled, None, diagnostic


def dispatch(problem, config, algorithm, deadline):
    rows = list(problem.fixed.values())
    done = set(problem.fixed)
    position = {job: ordinal for ordinal, job in enumerate(problem.jobs)}
    dropped = set(problem.snapshot.forced_drop)
    limits = normalization_limits(problem)
    tails = critical_tails(problem)
    pending = set(problem.operations) - done
    while pending:
        pending = {key for key in pending if key[0] not in dropped}
        if not pending:
            break
        if monotonic() >= deadline:
            return timeout(problem, rows, pending, dropped, config)
        ready = sorted(
            (
                key
                for key in pending
                if all(
                    (key[0], pred) in done
                    for pred in problem.operations[key].predecessors
                )
            ),
            key=lambda key: queue_key(
                problem, key, algorithm, position, tails, problem.snapshot.now
            ),
        )
        options = []
        for key in ready:
            choices = placements(problem, key, rows, deadline)
            row = min(
                choices,
                default=None,
                key=lambda row: (
                    local_cost(problem, row, config, limits, tails)
                    if algorithm == "greedy"
                    else 0,
                    row.end,
                    row.start,
                    row.machine,
                    row.workers,
                ),
            )
            if row is not None:
                options.append(row)
                if algorithm != "greedy":
                    break
        if options:
            selected = (
                min(
                    options,
                    key=lambda row: (
                        local_cost(problem, row, config, limits, tails),
                        row.end,
                    ),
                )
                if algorithm == "greedy"
                else options[0]
            )
            rows.append(selected)
            done.add(selected.key)
            pending.remove(selected.key)
        elif monotonic() >= deadline:
            return timeout(problem, rows, pending, dropped, config)
        elif config.allow_drop:
            job = max(
                pending,
                key=lambda key: queue_key(
                    problem, key, algorithm, position, tails, problem.snapshot.now
                ),
            )[0]
            dropped.add(job)
            rows = [row for row in rows if row.job != job or row.key in problem.fixed]
        else:
            return (
                "NO_SOLUTION",
                (),
                (),
                None,
                ("The dispatch rule could not place all operations.",),
            )
    return "FEASIBLE", rows, dropped, None, ()
