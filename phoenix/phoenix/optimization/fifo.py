"""Queue-based FIFO, SPT and EDD baselines."""

from phoenix.optimization.greedy import dispatch


def schedule_queue(jobs, machines, algorithm):
    order = list(range(len(jobs)))
    if algorithm == "spt":
        order.sort(key=lambda index: jobs[index].duration)
    elif algorithm == "edd":
        order.sort(key=lambda index: jobs[index].deadline)
    return dispatch(jobs, machines, order)
