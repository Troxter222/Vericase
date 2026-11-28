"""Metrics for core schedules and recovery plans."""

from phoenix.optimization.objective import weighted_tardiness

METRICS = ("delay", "cost", "waste", "unfulfilled")


def core_metrics(jobs, rows):
    by_id = {job.id: job for job in jobs}
    total_loss = on_time = makespan = 0
    for row in rows:
        job = by_id[row["job"]]
        end = row["end"]
        total_loss += weighted_tardiness(end, job.deadline, job.priority)
        on_time += end <= job.deadline
        makespan = max(makespan, end)
    return {
        "total_loss": total_loss,
        "on_time_rate": on_time / len(jobs) if jobs else 1.0,
        "makespan": makespan,
    }


def summarize_recovery(rows):
    return {
        "rows": rows,
        "metrics": {key: sum(row["metrics"][key] for row in rows) for key in METRICS},
        "score": sum(row["score"] for row in rows),
        "on_time": sum(row["status"] == "on_time" for row in rows),
    }
