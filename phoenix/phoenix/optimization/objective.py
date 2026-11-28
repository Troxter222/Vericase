"""Scheduling objectives."""


def weighted_tardiness(end, deadline, priority):
    return priority * max(0, end - deadline)
