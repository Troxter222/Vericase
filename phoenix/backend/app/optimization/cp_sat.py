"""CP-SAT model for a flexible job shop with shared resources."""

from collections import defaultdict
from math import ulp
from time import monotonic

from ortools.sat.python import cp_model

from app.domain.model import Assignment, Incumbent, SolverProfile
from app.optimization.objective import (
    COMPONENTS,
    LEXICOGRAPHIC,
    bounds,
    drop_penalty,
    normalization_limits,
    normalization_step,
    overtime_minutes,
    stability,
    worker_cost,
)


class Incumbents(cp_model.CpSolverSolutionCallback):
    def __init__(self, trace):
        super().__init__()
        self.trace = trace

    def on_solution_callback(self):
        if len(self.trace) < 200:
            self.trace.append(
                Incumbent(
                    time_s=self.wall_time,
                    value=self.objective_value,
                    bound=self.best_objective_bound,
                )
            )


def optimize(problem, config, trace, deadline, hint=()):
    started = monotonic()
    model = cp_model.CpModel()
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = config.time_limit
    if config.deterministic_time is not None:
        solver.parameters.max_deterministic_time = config.deterministic_time
    solver.parameters.random_seed = config.seed
    solver.parameters.num_workers = config.threads
    solver.parameters.relative_gap_limit = config.gap
    needs_cost = config.objective == "economic" or (
        config.objective == "weighted" and config.weights.cost > 0
    )
    needs_overtime = config.objective == "overtime"
    needs_stability = config.objective == "stability" or (
        config.objective in {"economic", "weighted"} and config.weights.stability > 0
    )
    needs_delay = config.objective in {"tardiness", "economic"} or (
        config.objective == "weighted" and config.weights.delay > 0
    )
    horizon = problem.horizon
    kept = {}
    for job in problem.jobs:
        kept[job] = model.new_bool_var(f"keep:{job}")
        if job in problem.snapshot.forced_drop:
            model.add(kept[job] == 0)
        elif not config.allow_drop or all(
            (job, operation.id) in problem.fixed
            for operation in problem.jobs[job].operations
        ):
            model.add(kept[job] == 1)

    starts, ends, assignments, crews = {}, {}, {}, {}
    machine_usage = defaultdict(list)
    worker_usage = defaultdict(list)
    sequences = defaultdict(list)
    parts = defaultdict(list)
    parts["cost"].append(problem.snapshot.sunk_cost)
    parts["waste"].append(problem.snapshot.waste)
    for key, operation in problem.operations.items():
        name = "/".join(key)
        fixed = problem.fixed.get(key)
        if fixed is not None:
            starts[key], ends[key] = fixed.start, fixed.end
            if fixed.end > horizon:
                model.add_bool_or([])
            mode = problem.mode(key, fixed.machine)
            interval = model.new_fixed_size_interval_var(
                fixed.start, mode.duration, name
            )
            machine_usage[fixed.machine].append((interval, mode.load))
            sequences[fixed.machine].append((key, model.new_constant(1)))
            for worker in fixed.workers:
                worker_usage[worker].append(interval)
                if needs_overtime:
                    parts["overtime"].append(
                        overtime_minutes(
                            problem.workers[worker], fixed.start, fixed.end, horizon
                        )
                    )
                if needs_cost:
                    parts["cost"].append(
                        worker_cost(
                            problem.workers[worker], fixed.start, fixed.end, horizon
                        )
                    )
            if needs_cost:
                parts["cost"].append(
                    mode.duration * problem.machines[fixed.machine].cost_per_minute
                )
            if needs_stability:
                parts["stability"].append(stability(problem, fixed))
            continue

        start = starts[key] = model.new_int_var(0, horizon, f"start:{name}")
        end = ends[key] = model.new_int_var(0, horizon, f"end:{name}")
        active = kept[key[0]]
        model.add(start >= problem.earliest(key)).only_enforce_if(active)
        model.add(start == 0).only_enforce_if(~active)
        model.add(end == 0).only_enforce_if(~active)
        alternatives = assignments[key] = {}
        for mode in problem.modes(key):
            selected = alternatives[mode.machine] = model.new_bool_var(
                f"{name}:{mode.machine}"
            )
            interval = model.new_optional_interval_var(
                start, mode.duration, end, selected, f"run:{name}:{mode.machine}"
            )
            machine_usage[mode.machine].append((interval, mode.load))
            sequences[mode.machine].append((key, selected))
            if needs_cost:
                parts["cost"].append(
                    mode.duration
                    * problem.machines[mode.machine].cost_per_minute
                    * selected
                )
        model.add(sum(alternatives.values()) == active)
        slots = crews[key] = []
        used = defaultdict(list)
        duration = model.new_int_var(0, horizon, f"duration:{name}")
        model.add(duration == end - start)
        for index, need in enumerate(problem.slots(key)):
            options = {}
            slots.append(options)
            for worker_id in problem.eligible(need):
                worker = problem.workers[worker_id]
                selected = options[worker_id] = model.new_bool_var(
                    f"{name}:slot{index}:{worker_id}"
                )
                used[worker_id].append(selected)
                interval = model.new_optional_interval_var(
                    start, duration, end, selected, f"worker:{name}:{worker_id}"
                )
                worker_usage[worker_id].append(interval)
                if not (needs_cost or needs_overtime):
                    continue
                regular_end = (
                    worker.regular_end if worker.regular_end is not None else horizon
                )
                overtime_start = model.new_int_var(
                    0, max(horizon, regular_end), f"ot_start:{selected.name}"
                )
                model.add_max_equality(overtime_start, [start, regular_end])
                overtime = model.new_int_var(0, horizon, f"ot:{selected.name}")
                model.add_max_equality(overtime, [0, end - overtime_start])
                if needs_cost:
                    labor = model.new_int_var(
                        0,
                        horizon * (worker.cost_per_minute + worker.overtime_per_minute),
                        f"labor:{selected.name}",
                    )
                    model.add(
                        labor
                        == duration * worker.cost_per_minute
                        + overtime * worker.overtime_per_minute
                    ).only_enforce_if(selected)
                    model.add(labor == 0).only_enforce_if(~selected)
                    parts["cost"].append(labor)
                if needs_overtime:
                    charged_ot = model.new_int_var(
                        0, horizon, f"charged_ot:{selected.name}"
                    )
                    model.add(charged_ot == overtime).only_enforce_if(selected)
                    model.add(charged_ot == 0).only_enforce_if(~selected)
                    parts["overtime"].append(charged_ot)
            model.add(sum(options.values()) == active)
        for options in used.values():
            model.add_at_most_one(options)
        old = problem.reference.get(key)
        if old is not None and needs_stability:
            shift = model.new_int_var(0, max(horizon, old.start), f"shift:{name}")
            model.add_abs_equality(shift, start - old.start)
            penalty = model.new_int_var(
                0, max(horizon, old.start) + horizon, f"stability:{name}"
            )
            model.add(
                penalty == shift + horizon * (active - alternatives.get(old.machine, 0))
            ).only_enforce_if(active)
            model.add(penalty == 0).only_enforce_if(~active)
            parts["stability"].append(penalty)

    for key, operation in problem.operations.items():
        if key in problem.fixed:
            continue
        for predecessor in operation.predecessors:
            prev = ends[key[0], predecessor]
            model.add(starts[key] >= prev).only_enforce_if(kept[key[0]])
            if predecessor in operation.max_wait:
                model.add(
                    starts[key] <= prev + operation.max_wait[predecessor]
                ).only_enforce_if(kept[key[0]])

    for machine, items in machine_usage.items():
        resource = problem.machines[machine]
        if resource.setup:
            items.extend(
                changeovers(
                    model,
                    problem,
                    machine,
                    sequences[machine],
                    starts,
                    ends,
                    parts["changeovers"],
                )
            )
        items.extend(
            (
                model.new_fixed_size_interval_var(
                    start, end - start, f"closed:{machine}:{start}"
                ),
                resource.capacity,
            )
            for start, end in problem.machine_blocks[machine]
        )
        intervals, demands = zip(*items)
        if resource.capacity == 1:
            model.add_no_overlap(intervals)
        else:
            model.add_cumulative(intervals, demands, resource.capacity)
    for worker, intervals in worker_usage.items():
        intervals.extend(
            model.new_fixed_size_interval_var(
                start, end - start, f"closed:{worker}:{start}"
            )
            for start, end in problem.worker_blocks[worker]
        )
        model.add_no_overlap(intervals)
    for item, material in problem.materials.items():
        model.add(
            sum(
                operation.materials.get(item, 0)
                * (1 if key in problem.fixed else kept[key[0]])
                for key, operation in problem.operations.items()
            )
            <= material.quantity - problem.snapshot.consumed_material.get(item, 0)
        )

    for job in problem.jobs.values():
        if needs_delay or config.objective in {"on_time_volume", "on_time_jobs"}:
            complete = model.new_int_var(0, horizon, f"complete:{job.id}")
            model.add_max_equality(
                complete, [ends[job.id, operation.id] for operation in job.operations]
            )
        if needs_delay:
            late = model.new_int_var(0, horizon, f"late:{job.id}")
            model.add_max_equality(late, [0, complete - job.deadline])
            charged_late = model.new_int_var(0, horizon, f"charged_late:{job.id}")
            model.add(charged_late == late).only_enforce_if(kept[job.id])
            model.add(charged_late == 0).only_enforce_if(~kept[job.id])
            parts["delay"].append(charged_late * job.priority)
            parts["late_fees"].append(charged_late * job.late_fee_per_minute)
        parts["unfulfilled"].append((1 - kept[job.id]) * job.quantity * job.unit_margin)
        if config.objective in {"on_time_volume", "on_time_jobs"}:
            on_time = model.new_bool_var(f"on_time:{job.id}")
            model.add_implication(on_time, kept[job.id])
            model.add(complete <= job.deadline).only_enforce_if(on_time)
            model.add(complete > job.deadline).only_enforce_if([kept[job.id], ~on_time])
            parts["on_time_penalty"].append(
                (1 - on_time)
                * (job.quantity if config.objective == "on_time_volume" else 1)
            )
    makespan = model.new_int_var(0, horizon, "makespan")
    model.add_max_equality(makespan, list(ends.values()))
    parts["makespan"].append(makespan)

    expression = objective(model, problem, config, parts, kept)
    if hint:
        values = {row.key: row for row in hint}
        selected_jobs = {row.job for row in hint if row.key not in problem.fixed}
        for job, active in kept.items():
            retained = job in selected_jobs or all(
                (job, op.id) in problem.fixed for op in problem.jobs[job].operations
            )
            model.add_hint(
                active, int(retained and job not in problem.snapshot.forced_drop)
            )
        for key, alternatives in assignments.items():
            row = values.get(key)
            model.add_hint(starts[key], row.start if row else 0)
            model.add_hint(ends[key], row.end if row else 0)
            for machine, selected in alternatives.items():
                model.add_hint(
                    selected, int(row is not None and row.machine == machine)
                )
            for index, options in enumerate(crews[key]):
                for worker, selected in options.items():
                    model.add_hint(
                        selected, int(row is not None and row.slots[index] == worker)
                    )
    profile = SolverProfile(
        time_limit_s=config.time_limit,
        build_ms=(monotonic() - started) * 1000,
        variables=len(model.proto.variables),
        constraints=len(model.proto.constraints),
    )
    remaining = deadline - monotonic()
    if remaining <= 0:
        return (
            "UNKNOWN",
            (),
            (),
            None,
            ("Total optimization budget exhausted building the model.",),
            profile.model_copy(update={"solver_status": "UNKNOWN", "timed_out": True}),
        )
    solver.parameters.max_time_in_seconds = remaining
    status = solver.solve(model, Incumbents(trace))
    name = solver.status_name(status)
    profile = profile.model_copy(
        update={
            "solver_ms": solver.wall_time * 1000,
            "branches": solver.num_branches,
            "conflicts": solver.num_conflicts,
            "solver_status": name,
            "timed_out": status in (cp_model.UNKNOWN, cp_model.FEASIBLE),
        }
    )
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        diagnostic = {
            "INFEASIBLE": "No schedule satisfies the horizon, route, resource and inventory constraints.",
            "UNKNOWN": "The time limit expired before a feasible schedule was found.",
            "MODEL_INVALID": model.validate()
            or "The solver rejected the integer model.",
        }.get(name, name)
        return name, (), (), None, (diagnostic,), profile
    rows = list(problem.fixed.values())
    for key, options in assignments.items():
        if solver.value(kept[key[0]]):
            machine = next(
                machine
                for machine, selected in options.items()
                if solver.value(selected)
            )
            slots = tuple(
                next(
                    worker
                    for worker, selected in options.items()
                    if solver.value(selected)
                )
                for options in crews[key]
            )
            rows.append(
                Assignment(
                    job=key[0],
                    operation=key[1],
                    machine=machine,
                    start=solver.value(starts[key]),
                    end=solver.value(ends[key]),
                    workers=slots,
                    slots=slots,
                )
            )
    value = int(solver.value(expression))
    bound = solver.best_objective_bound
    if status == cp_model.OPTIMAL and config.gap == 0:
        bound = float(value)
    else:
        if abs(bound) >= 2**53:
            bound -= ulp(bound)
        if status == cp_model.OPTIMAL and value > int(bound + 1e-7):
            name = "FEASIBLE"
    profile = profile.model_copy(
        update={"solver_objective": value, "incumbent_source": "solver"}
    )
    return (
        name,
        rows,
        [job for job in kept if not solver.value(kept[job])],
        bound,
        (),
        profile,
    )


def changeovers(model, problem, machine, visits, starts, ends, change_count):
    empty = model.new_bool_var(f"empty:{machine}")
    arcs = [(0, 0, empty)]
    intervals = []
    for i, (left, present) in enumerate(visits, 1):
        arcs.extend(
            [
                (i, i, ~present),
                (0, i, model.new_bool_var(f"first:{machine}:{i}")),
                (i, 0, model.new_bool_var(f"last:{machine}:{i}")),
            ]
        )
        model.add_implication(empty, ~present)
        for j, (right, _) in enumerate(visits, 1):
            if i == j:
                continue
            arc = model.new_bool_var(f"after:{machine}:{i}:{j}")
            arcs.append((i, j, arc))
            duration = problem.setup(machine, left[0], right[0])
            if duration:
                change_count.append(arc)
            model.add(ends[left] + duration <= starts[right]).only_enforce_if(arc)
            if duration:
                if right not in problem.fixed:
                    model.add(
                        starts[right] - duration >= problem.snapshot.now
                    ).only_enforce_if(arc)
                interval = model.new_optional_fixed_size_interval_var(
                    starts[right] - duration, duration, arc, f"setup:{machine}:{i}:{j}"
                )
                intervals.append((interval, 1))
    model.add_circuit(arcs)
    return intervals


def objective(model, problem, config, parts, kept):
    limits = bounds(problem)
    dropped = sum(1 - active for active in kept.values())
    if config.objective in LEXICOGRAPHIC:
        term = sum(parts[LEXICOGRAPHIC[config.objective]])
        expression = term + drop_penalty(limits, config) * dropped
    elif config.objective in {"on_time_volume", "on_time_jobs"}:
        expression = (
            sum(parts["on_time_penalty"]) * limits["on_time_tiebreak"] + dropped
        )
    elif config.objective == "economic":
        expression = sum(
            sum(parts[key]) for key in ("late_fees", "cost", "waste", "unfulfilled")
        ) + config.weights.stability * sum(parts["stability"])
    else:
        units = normalization_limits(problem)
        terms = []
        for key in COMPONENTS:
            weight = getattr(config.weights, key)
            if weight:
                limit = limits[key]
                step = normalization_step(units[key])
                scaled = model.new_int_var(0, limit // step, f"scaled:{key}")
                total = model.new_int_var(0, limit, f"total:{key}")
                model.add(total == sum(parts[key]))
                model.add_division_equality(scaled, total, step)
                terms.append(scaled * weight)
        expression = sum(terms)
    model.minimize(expression)
    return expression
