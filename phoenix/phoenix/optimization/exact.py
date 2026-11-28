"""Exact optimization for small single-operation scenarios."""

from functools import lru_cache

from phoenix.optimization.objective import weighted_tardiness


def optimize(jobs, machines):
    # For any assignment and per-machine order, starting each job as early
    # as possible yields a minimum loss for that order.
    order = sorted(range(len(jobs)), key=lambda index: jobs[index].deadline)

    @lru_cache(maxsize=None)
    def search(remaining, machine_index, start):
        if not remaining:
            return 0, ()

        best_loss = None
        best_route = ()
        for job_index in order:
            bit = 1 << job_index
            if not remaining & bit:
                continue
            job = jobs[job_index]
            end = start + job.duration
            loss, tail = search(remaining ^ bit, machine_index, end)
            loss += weighted_tardiness(end, job.deadline, job.priority)
            if best_loss is None or loss < best_loss:
                best_loss = loss
                best_route = ((job_index, machine_index, start),) + tail
            if best_loss == 0:
                return best_loss, best_route

        next_machine = machine_index + 1
        if next_machine < len(machines):
            loss, route = search(remaining, next_machine, machines[next_machine].available_at)
            if loss < best_loss:
                return loss, route
        return best_loss, best_route

    _, route = search((1 << len(jobs)) - 1, 0, machines[0].available_at)
    search.cache_clear()
    return route
