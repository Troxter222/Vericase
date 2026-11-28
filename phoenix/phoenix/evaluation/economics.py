"""Production costs in the recovery model."""


def operation_cost(job, machine, start, end, regular_end):
    if machine is None:
        return 0
    overtime = max(0, end - max(start, regular_end))
    transfer = job["transfer"] if job["machine"] != machine["id"] else 0
    return overtime * machine["overtime"] + transfer
