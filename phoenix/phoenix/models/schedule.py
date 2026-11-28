"""Build a chronological list of operations from a solver route."""

from phoenix.models.operation import ScheduledOperation


def build_schedule(jobs, machines, route) -> list[ScheduledOperation]:
    rows = [
        ScheduledOperation(
            job=jobs[job_index].id,
            machine=machines[machine_index].id,
            start=start,
            end=start + jobs[job_index].duration,
        )
        for job_index, machine_index, start in route
    ]
    return sorted(rows, key=lambda row: row["start"])
