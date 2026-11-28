"""Independently verify a proposed schedule without OR-Tools."""

from collections import defaultdict

from app.optimization.constraints import overlap


def validate_schedule(
    problem,
    rows,
    dropped=(),
    *,
    partial=False,
    check_setup=True,
    allow_drop=True,
    allow_past_setup=False,
):
    errors = []
    drop = set(dropped)
    if (
        len(dropped) != len(drop)
        or drop - problem.jobs.keys()
        or not problem.snapshot.forced_drop <= drop
        or (not allow_drop and drop - problem.snapshot.forced_drop)
    ):
        errors.append("Invalid dropped batch list")
    if any(
        job.id in drop
        and job.id not in problem.snapshot.forced_drop
        and all((job.id, operation.id) in problem.fixed for operation in job.operations)
        for job in problem.jobs.values()
    ):
        errors.append("A fully committed batch cannot be dropped")
    if len(problem.fixed) != len(problem.snapshot.fixed):
        errors.append("Duplicate frozen operation")
    by_key = {row.key: row for row in rows}
    if len(by_key) != len(rows) or by_key.keys() - problem.operations.keys():
        return errors + ["Duplicate or unknown operation"]
    machines = defaultdict(list)
    workers = defaultdict(list)

    for key, row in by_key.items():
        fixed = problem.fixed.get(key)
        mode = problem.mode(key, row.machine)
        if fixed is not None and row != fixed:
            errors.append(f"{key}: frozen operation changed")
        if key[0] in drop and fixed is None:
            errors.append(f"{key}: new work for a dropped batch")
        if mode is None or row.end - row.start != mode.duration:
            errors.append(f"{key}: incompatible machine or duration")
            continue
        release = problem.jobs[row.job].release
        if (
            row.end > problem.horizon
            or row.start < release
            or (fixed is None and row.start < problem.earliest(key))
        ):
            errors.append(f"{key}: outside release or horizon")
        if any(
            overlap(row.start, row.end, *block)
            for block in problem.machine_blocks[row.machine]
        ):
            errors.append(f"{key}: machine unavailable")
        machines[row.machine].append((row, mode.load))
        needs = problem.slots(key)
        if (
            len(row.slots) != len(needs)
            or len(set(row.slots)) != len(needs)
            or set(row.workers) != set(row.slots)
            or len(row.workers) != len(needs)
            or any(
                worker not in problem.eligible(need)
                for worker, need in zip(row.slots, needs)
            )
        ):
            errors.append(f"{key}: workforce requirements not met")
        for worker in row.workers:
            if worker not in problem.workers:
                continue
            if any(
                overlap(row.start, row.end, *block)
                for block in problem.worker_blocks[worker]
            ):
                errors.append(f"{key}: worker unavailable")
            workers[worker].append(row)
        operation = problem.operations[key]
        for predecessor in operation.predecessors:
            prev = by_key.get((row.job, predecessor))
            if prev is None or row.start < prev.end:
                errors.append(f"{key}: precedence violated")
            elif (
                predecessor in operation.max_wait
                and row.start - prev.end > operation.max_wait[predecessor]
            ):
                errors.append(f"{key}: maximum wait violated")

    for machine, entries in machines.items():
        entries.sort(key=lambda entry: (entry[0].start, entry[0].end))
        events = sorted(
            (time, change)
            for row, load in entries
            for time, change in ((row.start, load), (row.end, -load))
        )
        load = 0
        for _, change in events:
            load += change
            if load > problem.machines[machine].capacity:
                errors.append(f"{machine}: machine capacity exceeded")
                break
        if check_setup and problem.machines[machine].setup:
            for (left, _), (right, _) in zip(entries, entries[1:]):
                setup = problem.setup(machine, left.job, right.job)
                if setup and (
                    right.start - left.end < setup
                    or (
                        right.key not in problem.fixed
                        and not allow_past_setup
                        and right.start - setup < problem.snapshot.now
                    )
                    or any(
                        overlap(right.start - setup, right.start, *block)
                        for block in problem.machine_blocks[machine]
                    )
                ):
                    errors.append(f"{machine}: invalid changeover")
    for worker, entries in workers.items():
        ordered = sorted(entries, key=lambda row: row.start)
        if any(left.end > right.start for left, right in zip(ordered, ordered[1:])):
            errors.append(f"{worker}: overlapping work")
    for item, amount in problem.material_usage(rows).items():
        if amount > problem.materials[item].quantity:
            errors.append(f"{item}: insufficient material")
    if problem.fixed.keys() - by_key.keys():
        errors.append("Frozen operations are missing")
    if not partial and any(
        key not in by_key and key[0] not in drop for key in problem.operations
    ):
        errors.append("Mandatory operations are missing")
    return errors
