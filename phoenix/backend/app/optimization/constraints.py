"""Shared calendar and resource semantics used by optimizers and validation."""

from app.domain.model import Snapshot, unique


def merged(intervals):
    result = []
    for start, end in sorted((a, b) for a, b in intervals if a < b):
        if result and start <= result[-1][1]:
            result[-1] = result[-1][0], max(end, result[-1][1])
        else:
            result.append((start, end))
    return result


def blocks(windows, outages, horizon):
    if windows is None:
        closed = []
    else:
        closed = []
        cursor = 0
        for window in sorted(windows, key=lambda row: row.start):
            closed.append((cursor, window.start))
            cursor = window.end
        closed.append((cursor, horizon))
    closed += [(window.start, window.end) for window in outages]
    return merged((min(start, horizon), min(end, horizon)) for start, end in closed)


def overlap(start, end, left, right):
    return start < right and left < end


class Problem:
    def __init__(self, snapshot: Snapshot, horizon: int | None = None):
        self.snapshot = snapshot
        self.scenario = snapshot.scenario
        self.horizon = min(horizon or self.scenario.horizon, self.scenario.horizon)
        self.jobs = unique(self.scenario.jobs, "job")
        self.machines = unique(self.scenario.machines, "machine")
        self.workers = unique(self.scenario.workers, "worker")
        self.materials = unique(self.scenario.materials, "material")
        self.operations = {
            (job.id, operation.id): operation
            for job in self.jobs.values()
            for operation in job.operations
        }
        self.fixed = {row.key: row for row in snapshot.fixed}
        self.reference = {row.key: row for row in snapshot.reference}
        self.machine_blocks = {
            resource.id: blocks(
                resource.windows, snapshot.blocked.get(resource.id, ()), self.horizon
            )
            for resource in self.machines.values()
        }
        self.worker_blocks = {
            resource.id: blocks(
                resource.windows,
                snapshot.worker_blocked.get(resource.id, ()),
                self.horizon,
            )
            for resource in self.workers.values()
        }

    def modes(self, key):
        return self.snapshot.mode_overrides.get(key, self.operations[key].modes)

    def mode(self, key, machine):
        return next((mode for mode in self.modes(key) if mode.machine == machine), None)

    def earliest(self, key):
        return max(
            self.snapshot.now,
            self.jobs[key[0]].release,
            *(
                max(
                    self.materials[item].available_at,
                    self.snapshot.material_ready.get(item, 0),
                )
                for item in self.operations[key].materials
            ),
        )

    def setup(self, machine, previous, upcoming):
        return (
            self.machines[machine]
            .setup.get(self.jobs[previous].product, {})
            .get(self.jobs[upcoming].product, 0)
        )

    def slots(self, key):
        return [
            need for need in self.operations[key].workers for _ in range(need.count)
        ]

    def eligible(self, need):
        return [
            worker.id
            for worker in self.workers.values()
            if worker.skills.get(need.skill, 0) >= need.level
        ]

    def material_usage(self, rows):
        usage = {
            item: self.snapshot.consumed_material.get(item, 0)
            for item in self.materials
        }
        for row in rows:
            for item, amount in self.operations[row.key].materials.items():
                usage[item] += amount
        return usage
