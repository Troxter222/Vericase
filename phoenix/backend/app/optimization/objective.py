"""Objective scales and the same integer score for every planning strategy."""

COMPONENTS = ("delay", "cost", "waste", "unfulfilled", "stability", "makespan")
SCALE = 10_000
LEXICOGRAPHIC = {
    "tardiness": "delay",
    "makespan": "makespan",
    "overtime": "overtime",
    "changeovers": "changeovers",
    "stability": "stability",
}


def bounds(problem):
    horizon = problem.horizon
    operating = 0
    for key in problem.operations:
        slots = problem.slots(key)
        max_labor = max(
            (
                w.cost_per_minute + w.overtime_per_minute
                for w in problem.workers.values()
            ),
            default=0,
        )
        operating += horizon * (
            max(
                problem.machines[mode.machine].cost_per_minute
                for mode in problem.modes(key)
            )
            + len(slots) * max_labor
        )
    return {
        "delay": sum(job.priority * horizon for job in problem.jobs.values()),
        "late_fees": sum(
            job.late_fee_per_minute * horizon for job in problem.jobs.values()
        ),
        "cost": operating + problem.snapshot.sunk_cost,
        "waste": problem.snapshot.waste,
        "unfulfilled": sum(
            job.quantity * job.unit_margin for job in problem.jobs.values()
        ),
        "stability": sum(
            max(row.start, horizon) + horizon for row in problem.reference.values()
        ),
        "makespan": horizon,
        "overtime": len(problem.workers) * horizon,
        "changeovers": len(problem.operations),
        "late_or_missing_quantity": sum(job.quantity for job in problem.jobs.values()),
        "on_time_tiebreak": len(problem.jobs) + 1,
    }


def normalization_limits(problem):
    """Use stable units for all replans of a scenario, including recovery overhead."""
    horizon = problem.horizon
    limits = {
        "delay": sum(job.priority * horizon for job in problem.jobs.values()),
        "unfulfilled": sum(
            job.quantity * job.unit_margin for job in problem.jobs.values()
        ),
        "waste": sum(job.quantity * job.unit_cost for job in problem.jobs.values()),
        "stability": 2 * horizon * len(problem.operations),
        "makespan": horizon,
    }
    maximum_machine_rate = max(
        machine.cost_per_minute for machine in problem.machines.values()
    )
    maximum_labor_rate = sum(
        worker.cost_per_minute + worker.overtime_per_minute
        for worker in problem.workers.values()
    )
    capacity = sum(machine.capacity for machine in problem.machines.values())
    limits["cost"] = horizon * (capacity * maximum_machine_rate + maximum_labor_rate)
    return limits


def stability(problem, row):
    old = problem.reference.get(row.key)
    if old is None:
        return 0
    return abs(row.start - old.start) + problem.horizon * (row.machine != old.machine)


def overtime_minutes(worker, start, end, horizon):
    regular_end = worker.regular_end if worker.regular_end is not None else horizon
    return max(0, end - max(start, regular_end))


def worker_cost(worker, start, end, horizon):
    return (end - start) * worker.cost_per_minute + (
        overtime_minutes(worker, start, end, horizon) * worker.overtime_per_minute
    )


def normalization_step(limit):
    return max(1, (limit + SCALE - 1) // SCALE)


def drop_penalty(limits, config):
    return limits[LEXICOGRAPHIC[config.objective]] + 1


def score(values, limits, config, normalization=None):
    if config.objective in LEXICOGRAPHIC:
        return values[LEXICOGRAPHIC[config.objective]] + values[
            "dropped_count"
        ] * drop_penalty(limits, config)
    if config.objective in {"on_time_volume", "on_time_jobs"}:
        indicator = (
            "late_or_missing_quantity"
            if config.objective == "on_time_volume"
            else "late_or_missing_jobs"
        )
        return values[indicator] * limits["on_time_tiebreak"] + values["dropped_count"]
    if config.objective == "economic":
        return sum(
            values[key] for key in ("late_fees", "cost", "waste", "unfulfilled")
        ) + (config.weights.stability * values["stability"])
    return sum(
        getattr(config.weights, key)
        * (values[key] // normalization_step((normalization or limits)[key]))
        for key in COMPONENTS
    )


def components(problem, rows, dropped):
    completed = {}
    values = dict.fromkeys((*COMPONENTS, "late_fees", "overtime", "changeovers"), 0)
    values["late_or_missing_quantity"] = sum(
        job.quantity for job in problem.jobs.values()
    )
    values["late_or_missing_jobs"] = len(problem.jobs)
    changeover_rows = {}
    values["dropped_count"] = len(dropped)
    values["cost"] = problem.snapshot.sunk_cost
    values["interruption_cost"] = problem.snapshot.sunk_cost
    values["machine_operating_cost"] = 0
    values["labor_cost"] = 0
    values["overtime_premium"] = 0
    values["production_value"] = 0
    values["completed_contribution_margin"] = 0
    values["waste"] = problem.snapshot.waste
    for row in rows:
        completed[row.job] = max(completed.get(row.job, 0), row.end)
        machine = (row.end - row.start) * problem.machines[row.machine].cost_per_minute
        labor = sum(
            worker_cost(problem.workers[worker], row.start, row.end, problem.horizon)
            for worker in row.workers
        )
        overtime = {
            worker: overtime_minutes(
                problem.workers[worker], row.start, row.end, problem.horizon
            )
            for worker in row.workers
        }
        values["machine_operating_cost"] += machine
        values["labor_cost"] += labor
        values["overtime_premium"] += sum(
            minutes * problem.workers[worker].overtime_per_minute
            for worker, minutes in overtime.items()
        )
        values["cost"] += machine + labor
        values["overtime"] += sum(overtime.values())
        values["stability"] += stability(problem, row)
        if problem.machines[row.machine].setup:
            changeover_rows.setdefault(row.machine, []).append(row)
    for machine, visits in changeover_rows.items():
        ordered = sorted(visits, key=lambda row: (row.start, row.end))
        values["changeovers"] += sum(
            problem.setup(machine, left.job, right.job) > 0
            for left, right in zip(ordered, ordered[1:])
        )
    by_job = {}
    for row in rows:
        by_job[row.job] = by_job.get(row.job, 0) + 1
    for job in problem.jobs.values():
        if job.id in dropped:
            values["unfulfilled"] += job.quantity * job.unit_margin
        elif by_job.get(job.id, 0) == len(job.operations):
            values["production_value"] += job.quantity * job.unit_price
            values["completed_contribution_margin"] += job.quantity * job.unit_margin
            tardiness = max(0, completed[job.id] - job.deadline)
            if tardiness == 0:
                values["late_or_missing_quantity"] -= job.quantity
                values["late_or_missing_jobs"] -= 1
            values["delay"] += job.priority * tardiness
            values["late_fees"] += job.late_fee_per_minute * tardiness
    values["makespan"] = max(completed.values(), default=0)
    return values
