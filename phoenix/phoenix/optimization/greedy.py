"""Dispatch each job to the first available machine."""


def dispatch(jobs, machines, order):
    clocks = [machine.available_at for machine in machines]
    for job_index in order:
        machine_index = min(range(len(machines)), key=clocks.__getitem__)
        start = clocks[machine_index]
        clocks[machine_index] += jobs[job_index].duration
        yield job_index, machine_index, start
