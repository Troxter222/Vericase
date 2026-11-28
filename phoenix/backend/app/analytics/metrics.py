"""Manufacturing, financial and utilization metrics."""

from app.optimization.objective import components


def metrics(problem, rows, dropped):
    result = components(problem, rows, dropped)
    completed = {}
    for row in rows:
        completed.setdefault(row.job, []).append(row.end)
    jobs = [
        job
        for job in problem.jobs.values()
        if job.id not in dropped
        and len(completed.get(job.id, ())) == len(job.operations)
    ]
    late = [max(0, max(completed[job.id]) - job.deadline) for job in jobs]
    on_time = [job for job, delay in zip(jobs, late) if delay == 0]
    volume = sum(job.quantity for job in jobs)
    ordered = sum(job.quantity for job in problem.jobs.values())
    machine_capacity = sum(
        machine.capacity
        * (
            problem.horizon
            - sum(end - start for start, end in problem.machine_blocks[machine.id])
        )
        for machine in problem.machines.values()
    )
    workforce_capacity = sum(
        problem.horizon
        - sum(end - start for start, end in problem.worker_blocks[worker])
        for worker in problem.workers
    )
    machine_minutes = sum(
        (row.end - row.start) * problem.mode(row.key, row.machine).load for row in rows
    )
    worker_minutes = sum((row.end - row.start) * len(row.workers) for row in rows)
    result.update(
        weighted_tardiness=result["delay"],
        total_tardiness=sum(late),
        mean_tardiness=sum(late) / len(late) if late else 0,
        max_tardiness=max(late, default=0),
        completed_jobs=len(jobs),
        late_jobs=sum(delay > 0 for delay in late),
        on_time_rate=len(on_time) / len(problem.jobs),
        on_time_quantity_rate=sum(job.quantity for job in on_time) / ordered,
        completed_quantity=volume,
        plan_rate=volume / ordered,
        unfulfilled_quantity=ordered - volume,
        machine_utilization=machine_minutes / machine_capacity
        if machine_capacity
        else 0,
        worker_utilization=worker_minutes / workforce_capacity
        if workforce_capacity
        else 0,
        economic_loss=sum(
            result[key] for key in ("late_fees", "cost", "waste", "unfulfilled")
        ),
    )
    return result
