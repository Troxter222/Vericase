"""Causal discrete-event simulation. The solver sees only the observed snapshot."""

from bisect import bisect_right
from collections import Counter, defaultdict
from heapq import heappop, heappush
from itertools import count
from math import ceil

from app.analytics.metrics import metrics
from app.digital_twin.floor import comparison_indicators, floor
from app.domain.model import (
    Assignment,
    Config,
    ExternalEvent,
    Job,
    Mode,
    Result,
    Snapshot,
    Window,
)
from app.optimization.base import solve, verified_score
from app.optimization.constraints import Problem
from app.optimization.objective import score, bounds, normalization_limits, worker_cost
from app.optimization.validator import validate_schedule
from app.simulation.events import QueuedEvent, external_events


def diff(previous, current):
    old = {row.key: row for row in previous}
    new = {row.key: row for row in current}
    changes = []
    for key in sorted(old.keys() | new.keys()):
        left, right = old.get(key), new.get(key)
        if left != right:
            changes.append(
                {"job": key[0], "operation": key[1], "before": left, "after": right}
            )
    return changes


def plan_changes(previous, current, problem):
    changes = diff(previous, current)
    before = Counter(
        row.machine for row in previous if row.start >= problem.snapshot.now
    )
    after = Counter(row.machine for row in current if row.start >= problem.snapshot.now)
    ends = []
    for rows in (previous, current):
        by_job = defaultdict(list)
        for row in rows:
            by_job[row.job].append(row.end)
        ends.append(
            {
                job.id: max(by_job[job.id])
                for job in problem.jobs.values()
                if len(by_job[job.id]) == len(job.operations)
            }
        )
    jobs = []
    for job in problem.jobs.values():
        old, new = (plan.get(job.id) for plan in ends)
        if old != new:
            jobs.append(
                {
                    "job": job.id,
                    "deadline": job.deadline,
                    "before": old,
                    "after": new,
                    "tardiness_before": max(0, old - job.deadline)
                    if old is not None
                    else None,
                    "tardiness_after": max(0, new - job.deadline)
                    if new is not None
                    else None,
                }
            )
    return {
        "changes": changes,
        "changed_machines": sum(
            item["before"] is not None
            and item["after"] is not None
            and item["before"].machine != item["after"].machine
            for item in changes
        ),
        "queue_delta": {
            machine: after[machine] - before[machine]
            for machine in sorted(before.keys() | after.keys())
            if before[machine] != after[machine]
        },
        "job_delta": jobs,
    }


class Factory:
    def __init__(self, scenario, config: Config, *, adaptive=True):
        self.scenario = scenario
        self.config = config
        self.horizon = min(config.horizon or scenario.horizon, scenario.horizon)
        self.adaptive = adaptive
        self.now = 0
        self.queue: list[QueuedEvent] = []
        self.sequence = count(1)
        self.log: list[dict] = []
        self.completed: dict[tuple[str, str], Assignment] = {}
        self.running: dict[tuple[str, str], Assignment] = {}
        self.aborted: list[dict] = []
        self.failures: dict[str, tuple[int, int, int, str]] = {}
        self.failure_history: dict[str, list[dict[str, int]]] = {}
        self.worker_blocks: dict[str, list[Window]] = {}
        self.material_ready: dict[str, int] = {}
        self.mode_overrides: dict[tuple[str, str], tuple[Mode, ...]] = {}
        self.forced_drop: set[str] = set()
        self.consumed_material: Counter[str] = Counter()
        self.waste = 0
        self.sunk_cost = 0
        self.rescheduling_ms: list[float] = []
        self.decisions: list[dict] = []
        self.pending_plan: tuple[int, Result, tuple[Assignment, ...]] | None = None
        self.expired_estimates: set[tuple[int, int]] = set()
        self.explanation = None
        self.result = Result(status="PENDING", algorithm=config.algorithm, elapsed_ms=0)
        self.planning = Problem(Snapshot(scenario=scenario), self.horizon)
        self.arrivals: dict[int, list[Job]] = defaultdict(list)
        self.deadlines: dict[int, list[Job]] = defaultdict(list)
        for job in scenario.jobs:
            self.arrivals[job.release].append(job)
            self.deadlines[job.deadline].append(job)
        self.milestones = sorted(self.arrivals.keys() | self.deadlines.keys())
        for event in external_events(scenario):
            self.enqueue(event)
        self.process()
        self.initial_plan = self.result

    def emit(self, kind, **payload):
        self.log.append(
            {
                "id": next(self.sequence),
                "time": self.now,
                "type": kind,
                "payload": payload,
            }
        )

    def enqueue(self, event, repair_token=None):
        heappush(
            self.queue,
            QueuedEvent(event.time, next(self.sequence), event, repair_token),
        )

    def snapshot(self, reference=()):
        blocked = {
            machine: tuple(
                Window(**interval)
                for interval in history
                if interval["start"] < interval["end"]
            )
            for machine, history in self.failure_history.items()
        }
        for machine, (start, estimate, _, _) in self.failures.items():
            end = estimate if estimate > self.now else self.horizon
            if start < end:
                blocked[machine] = (
                    *blocked.get(machine, ()),
                    Window(start=start, end=end),
                )
        return Snapshot(
            scenario=self.scenario.model_copy(
                update={"events": (), "random_failures": None}
            ),
            now=self.now,
            fixed=tuple((*self.completed.values(), *self.running.values())),
            reference=tuple(reference),
            blocked=blocked,
            worker_blocked={
                key: tuple(value) for key, value in self.worker_blocks.items()
            },
            material_ready=self.material_ready,
            mode_overrides=self.mode_overrides,
            forced_drop=frozenset(self.forced_drop),
            consumed_material=dict(self.consumed_material),
            waste=self.waste,
            sunk_cost=self.sunk_cost,
        )

    def replan(self, *, reason, affected=()):
        old = self.result
        snapshot = self.snapshot(old.schedule)
        problem = Problem(snapshot, self.horizon)
        self.emit("RESCHEDULE_REQUESTED", reason=reason)
        old_errors = validate_schedule(
            problem,
            old.schedule,
            old.dropped,
            allow_drop=self.config.allow_drop,
            allow_past_setup=True,
        )
        old_loss = None
        if not old_errors:
            _, old_loss = verified_score(
                problem, old.schedule, old.dropped, self.config
            )
        result = solve(snapshot, self.config)
        self.decisions.append(
            {
                "time": self.now,
                "reason": reason,
                "status": result.status,
                "feasible": result.objective_value is not None,
                "gap": result.gap,
                "elapsed_ms": result.elapsed_ms,
                "profile": result.profile,
            }
        )
        if (
            result.objective_value is None
            and old_loss is not None
            and result.status in {"UNKNOWN", "NO_SOLUTION"}
        ):
            result = Result(
                status="FEASIBLE",
                algorithm=self.config.algorithm,
                schedule=old.schedule,
                dropped=old.dropped,
                metrics=metrics(problem, old.schedule, old.dropped),
                objective_value=old_loss,
                elapsed_ms=result.elapsed_ms,
                diagnostics=(*result.diagnostics, "Retained previous feasible plan."),
                profile=result.profile.model_copy(
                    update={"incumbent_source": "retained"}
                )
                if result.profile
                else None,
            )
        self.rescheduling_ms.append(result.elapsed_ms)
        self.pending_plan = None
        if (
            self.config.execution == "operational"
            and result.objective_value is not None
        ):
            latency = max(
                1, ceil(result.elapsed_ms / (1000 * self.config.seconds_per_sim_minute))
            )
            due = min(self.now + latency, self.horizon)
            self.pending_plan = (due, result, old.schedule)
            self.result = Result(
                status="PENDING_APPLICATION",
                algorithm=self.config.algorithm,
                schedule=snapshot.fixed,
                elapsed_ms=result.elapsed_ms,
                profile=result.profile,
            )
            self.emit("RESCHEDULE_COMPLETED", status=result.status, apply_at=due)
        else:
            self.result = result
        self.explanation = {
            "reason": reason,
            "affected": sorted(set(affected)),
            "previous_feasible_loss": old_loss,
            "previous_forecast_loss": old.objective_value,
            "new_loss": result.objective_value,
            "previous_metrics": old.metrics,
            "new_metrics": result.metrics,
            "old_dropped": old.dropped,
            "new_dropped": result.dropped,
            **plan_changes(old.schedule, result.schedule, problem),
        }
        if self.pending_plan is None:
            self.emit(
                "RESCHEDULE_COMPLETED",
                status=result.status,
                loss=result.objective_value,
                changed=len(self.explanation["changes"]),
            )

    def apply_pending(self):
        due, candidate, reference = self.pending_plan
        self.pending_plan = None
        cutoff = self.decisions[-1]["time"]
        snapshot = self.snapshot(reference)
        problem = Problem(snapshot, self.horizon)
        positions = list(problem.fixed.values())
        shift = due - cutoff
        for row in candidate.schedule:
            if row.key in problem.fixed:
                continue
            if row.end + shift > self.horizon:
                break
            positions.append(
                row.model_copy(
                    update={"start": row.start + shift, "end": row.end + shift}
                )
            )
        errors = validate_schedule(
            problem, positions, candidate.dropped, allow_drop=self.config.allow_drop
        )
        if errors:
            self.result = Result(
                status="APPLICATION_INFEASIBLE",
                algorithm=self.config.algorithm,
                elapsed_ms=candidate.elapsed_ms,
                schedule=snapshot.fixed,
                profile=candidate.profile,
                diagnostics=tuple(errors),
            )
        else:
            metrics_, value = verified_score(
                problem, positions, candidate.dropped, self.config
            )
            self.result = candidate.model_copy(
                update={
                    "status": "FEASIBLE",
                    "schedule": tuple(positions),
                    "metrics": metrics_,
                    "objective_value": value,
                    "best_bound": None,
                    "gap": None,
                    "profile": candidate.profile.model_copy(
                        update={"incumbent_source": "shifted"}
                    )
                    if candidate.profile
                    else None,
                }
            )
        self.decisions[-1]["application_status"] = self.result.status
        self.decisions[-1]["decision_delay_minutes"] = shift
        self.explanation.update(
            new_loss=self.result.objective_value,
            new_metrics=self.result.metrics,
            **plan_changes(reference, self.result.schedule, problem),
        )
        self.emit(
            "PLAN_APPLIED", status=self.result.status, decision_delay_minutes=shift
        )

    def interrupt(self, row, policy):
        self.running.pop(row.key)
        operation = self.planning.operations[row.key]
        current = next(
            mode
            for mode in self.mode_overrides.get(row.key, operation.modes)
            if mode.machine == row.machine
        )
        if policy == "transfer" and operation.interruption != "transfer":
            policy = operation.interruption
            self.emit(
                "POLICY_OVERRIDE_REJECTED",
                job=row.job,
                operation=row.operation,
                effective=policy,
            )
        if policy == "scrap":
            if row.job not in self.forced_drop:
                job = self.planning.jobs[row.job]
                self.waste += job.unit_cost * job.quantity
                self.forced_drop.add(row.job)
                self.emit("PRODUCT_DISCARDED", job=row.job, quantity=job.quantity)
            self.consumed_material.update(operation.materials)
        elif policy == "resume":
            remainder = max(1, row.end - self.now)
            self.mode_overrides[row.key] = (
                current.model_copy(update={"duration": remainder}),
            )
        elif policy == "restart":
            original = next(
                mode for mode in operation.modes if mode.machine == row.machine
            )
            self.mode_overrides[row.key] = (original,)
        elif operation.transfer_machines is not None:
            self.mode_overrides[row.key] = tuple(
                mode
                for mode in operation.modes
                if mode.machine in operation.transfer_machines
            )
        else:
            self.mode_overrides.pop(row.key, None)
        self.sunk_cost += (self.now - row.start) * self.planning.machines[
            row.machine
        ].cost_per_minute
        self.sunk_cost += sum(
            worker_cost(
                self.planning.workers[worker], row.start, self.now, self.horizon
            )
            for worker in row.workers
        )
        if policy != "resume":
            self.sunk_cost += operation.restart_cost if policy != "scrap" else 0
        self.aborted.append({"assignment": row, "stop": self.now, "policy": policy})

    def external(self, queued):
        event = queued.event
        resource = event.resource
        affected = []
        if event.type in {"MACHINE_FAILURE", "MACHINE_MAINTENANCE"}:
            old = self.failures.get(resource)
            # The actual repair time is kept in the event queue, outside every solver input.
            repair_estimate = (
                event.estimate if event.type == "MACHINE_FAILURE" else event.duration
            )
            estimate = (
                min(self.horizon, self.now + repair_estimate)
                if repair_estimate
                else self.horizon
            )
            token = next(self.sequence)
            self.failures[resource] = (
                old[0] if old else self.now,
                estimate,
                token,
                event.type,
            )
            if event.duration is not None and self.now + event.duration <= self.horizon:
                self.enqueue(
                    ExternalEvent(
                        time=self.now + event.duration,
                        type="MACHINE_REPAIRED",
                        resource=resource,
                    ),
                    token,
                )
            affected = self.interrupt_machine(resource, event.policy)
            affected += [
                row.job
                for row in self.result.schedule
                if row.machine == resource
                and row.end > self.now
                and row.start < estimate
            ]
            self.emit(
                event.type,
                resource=resource,
                estimated_repair=estimate if repair_estimate else None,
            )
        elif event.type == "REPAIR_ESTIMATE_UPDATED":
            active = self.failures.get(resource)
            if active is None:
                return False, ()
            start, _, token, kind = active
            estimate = min(self.horizon, self.now + event.estimate)
            self.failures[resource] = start, estimate, token, kind
            affected = [
                row.job
                for row in self.result.schedule
                if row.machine == resource and row.start >= self.now
            ]
            self.emit(event.type, resource=resource, estimated_repair=estimate)
        elif event.type == "MACHINE_REPAIRED":
            active = self.failures.get(resource)
            if active is None or (
                queued.repair_token is not None and active[2] != queued.repair_token
            ):
                return False, ()
            del self.failures[resource]
            self.failure_history.setdefault(resource, []).append(
                {"start": active[0], "end": self.now}
            )
            self.emit(event.type, resource=resource)
        elif event.type == "WORKER_UNAVAILABLE":
            end = min(self.horizon, self.now + event.duration)
            if end > self.now:
                self.worker_blocks.setdefault(resource, []).append(
                    Window(start=self.now, end=end)
                )
            for row in list(self.running.values()):
                if resource in row.workers:
                    affected.append(row.job)
                    self.interrupt(
                        row,
                        event.policy or self.planning.operations[row.key].interruption,
                    )
            self.emit(event.type, resource=resource, until=end)
        elif event.type == "MATERIAL_UNAVAILABLE":
            end = min(self.horizon, self.now + event.duration)
            self.material_ready[resource] = max(
                end, self.material_ready.get(resource, 0)
            )
            self.emit(event.type, resource=resource, until=end)
        for row in list(self.running.values()):
            if row.job in self.forced_drop:
                self.interrupt(row, "scrap")
        return True, affected

    def interrupt_machine(self, machine, policy):
        affected = []
        for row in list(self.running.values()):
            if row.machine == machine:
                affected.append(row.job)
                self.interrupt(
                    row, policy or self.planning.operations[row.key].interruption
                )
        return affected

    def process(self, *, initial=True):
        reasons = []
        affected = []
        for key, row in list(self.running.items()):
            if row.end == self.now:
                self.completed[key] = self.running.pop(key)
                self.emit("OPERATION_COMPLETED", **row.model_dump(mode="json"))
        while self.queue and self.queue[0].time == self.now:
            item = heappop(self.queue)
            changed, jobs = self.external(item)
            if changed:
                reasons.append(item.event.type)
                affected.extend(jobs)
        for machine, (_, estimate, token, _) in self.failures.items():
            marker = (token, estimate)
            if (
                estimate == self.now < self.horizon
                and marker not in self.expired_estimates
            ):
                self.expired_estimates.add(marker)
                self.emit("REPAIR_ESTIMATE_EXPIRED", resource=machine)
                reasons.append("REPAIR_ESTIMATE_EXPIRED")
        if initial:
            for job in self.arrivals.get(self.now, ()):
                self.emit("JOB_ARRIVAL", job=job.id)
            for job in self.deadlines.get(self.now, ()):
                self.emit("DEADLINE_REACHED", job=job.id)
                if job.shipment:
                    self.emit(
                        "SHIPMENT_DEPARTED",
                        job=job.id,
                        shipment=job.shipment,
                        completed=all(
                            (job.id, op.id) in self.completed for op in job.operations
                        ),
                    )
        if self.now < self.horizon and (
            self.result.status == "PENDING" or (reasons and self.adaptive)
        ):
            self.replan(
                reason=", ".join(dict.fromkeys(reasons)) if reasons else "INITIAL",
                affected=affected,
            )
        if self.pending_plan is not None and self.pending_plan[0] == self.now:
            self.apply_pending()
        self.start_operations()

    def next_milestone(self):
        index = bisect_right(self.milestones, self.now)
        return self.milestones[index] if index < len(self.milestones) else self.horizon

    def start_operations(self):
        planned_now = [
            row
            for row in self.result.schedule
            if row.start == self.now
            and row.key not in self.completed
            and row.key not in self.running
            and row.job not in self.forced_drop
        ]
        if not planned_now:
            return
        problem = Problem(self.snapshot(), self.horizon)
        for row in planned_now:
            prepared = (*self.completed.values(), *self.running.values(), row)
            if not validate_schedule(
                problem, prepared, self.forced_drop, partial=True, allow_past_setup=True
            ):
                self.running[row.key] = row
                self.emit("OPERATION_STARTED", **row.model_dump(mode="json"))

    def advance(self, until=None):
        if self.now >= self.horizon:
            return
        target = (
            self.horizon if until is None else min(self.horizon, max(until, self.now))
        )
        while self.now < target:
            times = [target]
            if self.queue:
                times.append(self.queue[0].time)
            if self.pending_plan:
                times.append(self.pending_plan[0])
            times.extend(row.end for row in self.running.values() if row.end > self.now)
            times.extend(
                row.start for row in self.result.schedule if row.start > self.now
            )
            times.extend(
                estimate
                for _, estimate, _, _ in self.failures.values()
                if estimate > self.now
            )
            times.append(self.next_milestone())
            self.now = min(times)
            self.process()
            if until is None:
                break

    def inject(self, event):
        if self.now >= self.horizon:
            raise ValueError("The simulation has finished.")
        self.enqueue(event.model_copy(update={"time": self.now}))
        self.process(initial=False)

    def state(self):
        problem = Problem(self.snapshot(), self.horizon)
        finished = list(self.completed.values())
        unfulfilled = self.forced_drop.copy()
        if self.now >= self.horizon:
            unfulfilled.update(
                job.id
                for job in self.scenario.jobs
                if any((job.id, op.id) not in self.completed for op in job.operations)
            )
        actual = metrics(problem, finished, unfulfilled)
        overdue_incomplete = [
            job
            for job in self.scenario.jobs
            if job.id not in self.forced_drop
            and job.release <= self.now
            and job.deadline < self.now
            and any((job.id, op.id) not in self.completed for op in job.operations)
        ]
        actual["open_overdue_jobs"] = len(overdue_incomplete)
        actual["open_weighted_tardiness"] = sum(
            job.priority * (self.now - job.deadline) for job in overdue_incomplete
        )
        actual["weighted_tardiness_accrued"] = (
            actual["weighted_tardiness"] + actual["open_weighted_tardiness"]
        )
        actual["open_late_fee_exposure"] = sum(
            job.late_fee_per_minute * (self.now - job.deadline)
            for job in overdue_incomplete
        )
        active_machine_cost = sum(
            (self.now - row.start) * problem.machines[row.machine].cost_per_minute
            for row in self.running.values()
        )
        active_labor_cost = sum(
            worker_cost(problem.workers[worker], row.start, self.now, self.horizon)
            for row in self.running.values()
            for worker in row.workers
        )
        actual["machine_operating_cost"] += active_machine_cost
        actual["labor_cost"] += active_labor_cost
        actual["cost"] += active_machine_cost + active_labor_cost
        actual["economic_loss"] += active_machine_cost + active_labor_cost
        elapsed = max(1, self.now)
        equipment = []
        stations = Counter(
            row.machine for row in self.result.schedule if row.start > self.now
        )
        for machine in self.scenario.machines:
            running = [
                row for row in self.running.values() if row.machine == machine.id
            ]
            active = self.failures.get(machine.id)
            closed = any(
                start <= self.now < end
                for start, end in problem.machine_blocks[machine.id]
            )
            next_job = next(
                (
                    row
                    for row in self.result.schedule
                    if row.machine == machine.id and row.start > self.now
                ),
                None,
            )
            last = max(
                (row for row in finished if row.machine == machine.id),
                default=None,
                key=lambda row: row.end,
            )
            setup = (
                problem.setup(machine.id, last.job, next_job.job)
                if last and next_job
                else 0
            )
            setting_up = bool(
                setup
                and next_job
                and next_job.start - setup <= self.now < next_job.start
            )
            status = (
                ("MAINTENANCE" if active[3] == "MACHINE_MAINTENANCE" else "FAILED")
                if active
                else (
                    "RUNNING"
                    if running
                    else "OFFLINE"
                    if closed
                    else "SETUP"
                    if setting_up
                    else "IDLE"
                )
            )
            busy = sum(
                (min(row.end, self.now) - row.start)
                * problem.mode(row.key, row.machine).load
                for row in [*finished, *running]
                if row.machine == machine.id
            )
            busy += sum(
                (item["stop"] - item["assignment"].start)
                * self.planning.mode(item["assignment"].key, machine.id).load
                for item in self.aborted
                if item["assignment"].machine == machine.id
            )
            equipment.append(
                {
                    **machine.model_dump(mode="json"),
                    "status": status,
                    "running": running,
                    "progress": [
                        (self.now - row.start) / (row.end - row.start)
                        for row in running
                    ],
                    "queue": stations[machine.id],
                    "utilization": busy / (elapsed * machine.capacity),
                    "estimated_repair": active[1]
                    if active and active[1] < self.horizon and active[1] > self.now
                    else None,
                    "history": self.failure_history.get(machine.id, []),
                }
            )
        workforce = []
        for worker in self.scenario.workers:
            intervals = [
                (row.start, min(row.end, self.now))
                for row in [*finished, *self.running.values()]
                if worker.id in row.workers
            ]
            intervals.extend(
                (item["assignment"].start, item["stop"])
                for item in self.aborted
                if worker.id in item["assignment"].workers
            )
            minutes = sum(end - start for start, end in intervals)
            regular_end = (
                worker.regular_end if worker.regular_end is not None else self.horizon
            )
            overtime = sum(
                max(0, end - max(start, regular_end)) for start, end in intervals
            )
            workforce.append(
                {
                    **worker.model_dump(mode="json"),
                    "utilization": minutes / elapsed,
                    "idle_minutes": max(0, self.now - minutes),
                    "overtime_minutes": overtime,
                    "active": any(
                        worker.id in row.workers for row in self.running.values()
                    ),
                }
            )
        actual["machine_utilization"] = sum(
            item["utilization"] * item["capacity"] for item in equipment
        ) / sum(item["capacity"] for item in equipment)
        actual["worker_utilization"] = (
            sum(item["utilization"] for item in workforce) / len(workforce)
            if workforce
            else 0
        )
        actual["estimated_idle_cost"] = round(
            sum(
                self.now * (1 - item["utilization"]) * item["idle_cost_per_minute"]
                for item in equipment
            )
        )
        actual["idle_machine_minutes"] = round(
            sum(self.now * (1 - item["utilization"]) for item in equipment)
        )
        actual["running_machines"] = sum(
            item["status"] == "RUNNING" for item in equipment
        )
        actual["failed_machines"] = sum(
            item["status"] == "FAILED" for item in equipment
        )
        actual["rescheduling_latency_ms"] = max(self.rescheduling_ms, default=0)
        actual["computational_time_ms"] = sum(self.rescheduling_ms)
        actual["wasted_quantity"] = sum(
            self.planning.jobs[job].quantity for job in self.forced_drop
        )
        actual["loss"] = score(
            actual, bounds(problem), self.config, normalization_limits(problem)
        )
        actual["solver_feasibility_rate"] = sum(
            item["feasible"] for item in self.decisions
        ) / max(1, len(self.decisions))
        actual["solver_timeout_rate"] = sum(
            bool(item["profile"] and item["profile"].timed_out)
            for item in self.decisions
        ) / max(1, len(self.decisions))
        actual["decision_delay_minutes"] = sum(
            item.get("decision_delay_minutes", 0) for item in self.decisions
        )
        pending = tuple(
            row
            for row in self.result.schedule
            if row.key not in problem.fixed and row.start >= self.now
        )
        actual["forecast_valid"] = int(
            self.result.objective_value is not None
            and not validate_schedule(
                problem,
                (*problem.fixed.values(), *pending),
                self.result.dropped,
                allow_past_setup=True,
            )
        )
        progress = [{"time": 0, "quantity": 0}]
        completions = sorted(
            (
                max(self.completed[job.id, op.id].end for op in job.operations),
                job.quantity,
            )
            for job in self.scenario.jobs
            if job.id not in self.forced_drop
            and all((job.id, op.id) in self.completed for op in job.operations)
        )
        for time, quantity in completions:
            cumulative = progress[-1]["quantity"] + quantity
            if time == progress[-1]["time"]:
                progress[-1]["quantity"] = cumulative
            else:
                progress.append({"time": time, "quantity": cumulative})
        job_state = []
        scheduled = {row.job for row in self.result.schedule}
        active_jobs = {row.job for row in self.running.values()}
        for job in self.scenario.jobs:
            finished_job = all(
                (job.id, operation.id) in self.completed for operation in job.operations
            )
            if job.id in self.forced_drop:
                status = "DISCARDED"
            elif finished_job:
                status = "COMPLETED"
            elif job.id in active_jobs:
                status = "RUNNING"
            elif self.now >= self.horizon:
                status = "UNFULFILLED"
            elif job.release > self.now:
                status = "WAITING_RELEASE"
            elif job.id in self.result.dropped:
                status = "DEFERRED"
            else:
                status = "SCHEDULED" if job.id in scheduled else "WAITING"
            job_state.append(
                {
                    "job": job.id,
                    "status": status,
                    "quantity": job.quantity,
                    "completed_quantity": job.quantity if status == "COMPLETED" else 0,
                    "wasted_quantity": job.quantity if status == "DISCARDED" else 0,
                    "deadline": job.deadline,
                    "shipment": job.shipment,
                }
            )
        return {
            "initial_plan": self.initial_plan,
            "floor": floor(self, problem),
            "jobs": job_state,
            "progress": progress,
            "time": self.now,
            "horizon": self.horizon,
            "plan": self.result,
            "actual": actual,
            "equipment": equipment,
            "workforce": workforce,
            "completed": finished,
            "running": list(self.running.values()),
            "aborted": self.aborted,
            "events": self.log[-200:],
            "explanation": self.explanation,
            "blocks": {
                machine: intervals[-1:]
                for machine, intervals in self.snapshot().blocked.items()
                if machine in self.failures
            },
            "decisions": self.decisions,
            "execution": self.config.execution,
        }


class Comparison:
    def __init__(self, scenario, baseline, phoenix, *, adaptive=True):
        self.scenario = scenario
        self.configurations = (baseline, phoenix)
        self.adaptive = adaptive
        self.reset()

    def reset(self):
        self.baseline = Factory(
            self.scenario, self.configurations[0], adaptive=self.adaptive
        )
        self.phoenix = Factory(self.scenario, self.configurations[1])
        self.static_baseline = (
            Factory(self.scenario, self.configurations[0], adaptive=False)
            if self.adaptive
            else self.baseline
        )
        self.running = False
        self.speed = 5

    def factories(self):
        return (
            (self.baseline, self.phoenix, self.static_baseline)
            if self.adaptive
            else (self.baseline, self.phoenix)
        )

    def advance(self, minutes=None):
        target = (
            min(self.next_time(factory) for factory in self.factories())
            if minutes is None
            else self.phoenix.now + minutes
        )
        for factory in self.factories():
            factory.advance(target)
        if self.phoenix.now >= self.phoenix.horizon:
            self.running = False

    def next_time(self, factory):
        now = factory.now
        times = [factory.horizon]
        times.extend(item.time for item in factory.queue if item.time > now)
        if factory.pending_plan:
            times.append(factory.pending_plan[0])
        times.extend(row.end for row in factory.running.values() if row.end > now)
        times.extend(row.start for row in factory.result.schedule if row.start > now)
        times.extend(
            estimate
            for _, estimate, _, _ in factory.failures.values()
            if estimate > now
        )
        times.append(factory.next_milestone())
        return min(times)

    def inject(self, event):
        for factory in self.factories():
            factory.inject(event)

    def state(self):
        baseline = self.baseline.state()
        phoenix = self.phoenix.state()
        return {
            "time": self.phoenix.now,
            "horizon": self.phoenix.horizon,
            "running": self.running,
            "speed": self.speed,
            "baseline": baseline,
            "static_baseline": self.static_baseline.state()
            if self.adaptive
            else baseline,
            "phoenix": phoenix,
            "comparison": comparison_indicators(
                self.baseline, self.phoenix, self.scenario, baseline, phoenix
            ),
        }
