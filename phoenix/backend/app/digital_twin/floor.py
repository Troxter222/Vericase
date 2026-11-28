"""Factory-floor projections derived from executed operations and the current plan."""


def floor(factory, problem):
    forecast = {row.key: row for row in factory.result.schedule}
    active = factory.running
    finished = factory.completed
    queue = {machine: [] for machine in problem.machines}
    buffer = []
    for job in problem.jobs.values():
        if job.release > factory.now or job.id in factory.forced_drop:
            continue
        for operation in job.operations:
            key = job.id, operation.id
            if key in finished or key in active:
                continue
            if any(
                (job.id, predecessor) not in finished
                for predecessor in operation.predecessors
            ):
                continue
            if problem.earliest(key) > factory.now:
                continue
            proposed = forecast.get(key)
            item = {
                "job": job.id,
                "operation": operation.id,
                "quantity": job.quantity,
                "from": [
                    finished[job.id, predecessor].machine
                    for predecessor in operation.predecessors
                ],
                "stage": problem.machines[proposed.machine].stage if proposed else None,
            }
            if proposed and proposed.start >= factory.now:
                queue[proposed.machine].append(item)
            else:
                buffer.append(item)
    return {"machine_queues": queue, "buffer": buffer}


def comparison_indicators(baseline, phoenix, scenario, baseline_state, phoenix_state):
    def completed(factory):
        return {
            job.id
            for job in scenario.jobs
            if all(
                (job.id, op.id) in factory.completed
                and factory.completed[job.id, op.id].end <= job.deadline
                for op in job.operations
            )
        }

    left, right = completed(baseline), completed(phoenix)
    recovered, lost = right - left, left - right
    b, p = baseline_state["actual"], phoenix_state["actual"]
    fields = {}
    for name in (
        "weighted_tardiness",
        "economic_loss",
        "on_time_rate",
        "on_time_quantity_rate",
        "plan_rate",
        "total_tardiness",
        "max_tardiness",
        "wasted_quantity",
        "cost",
        "computational_time_ms",
    ):
        direction = (
            -1 if name in {"on_time_rate", "on_time_quantity_rate", "plan_rate"} else 1
        )
        delta = (b[name] - p[name]) * direction
        fields[name] = {
            "baseline": b[name],
            "phoenix": p[name],
            "improvement": delta,
            "relative_improvement": delta / abs(b[name]) if b[name] else None,
        }
    return {
        "metrics": fields,
        "recovered_on_time_jobs": sorted(recovered),
        "lost_on_time_jobs": sorted(lost),
        "net_extra_on_time_quantity": sum(
            job.quantity for job in scenario.jobs if job.id in recovered
        )
        - sum(job.quantity for job in scenario.jobs if job.id in lost),
    }
