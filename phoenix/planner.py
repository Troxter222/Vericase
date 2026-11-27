"""Exact recovery planning for a small batch-production work center."""

from functools import lru_cache

METRICS = ("delay", "cost", "waste", "unfulfilled")
MAX_JOBS = 7
MAX_MACHINES = 3

DEMO = {
    "shift_start": "10:20",
    "horizon": 135,
    "regular_end": 95,
    "incident": {"machine": "MX-01", "repair": 100},
    "weights": {"delay": 250, "cost": 1, "waste": 1, "unfulfilled": 2500},
    "machines": [
        {"id": "MX-01", "name": "Тестомес №1", "overtime": 900},
        {"id": "MX-02", "name": "Тестомес №2", "overtime": 550},
        {"id": "MX-03", "name": "Тестомес №3", "overtime": 650},
    ],
    "jobs": [
        {"id": "P-101", "name": "Торт A", "duration": 20, "due": 30, "priority": 5, "quantity": 24, "scrap": 18000, "expires": 95, "machine": "MX-01", "transfer": 4200},
        {"id": "P-102", "name": "Круассан B", "duration": 15, "due": 40, "priority": 2, "quantity": 48, "scrap": 13000, "expires": 105, "machine": "MX-01", "transfer": 3100},
        {"id": "P-103", "name": "Печенье C", "duration": 10, "due": 45, "priority": 1, "quantity": 36, "scrap": 8000, "expires": 0, "machine": "MX-02", "transfer": 2300},
        {"id": "P-104", "name": "Бриошь", "duration": 30, "due": 55, "priority": 3, "quantity": 32, "scrap": 14000, "expires": 90, "machine": "MX-02", "transfer": 3800},
        {"id": "P-105", "name": "Фокачча", "duration": 25, "due": 70, "priority": 2, "quantity": 20, "scrap": 8500, "expires": 0, "machine": "MX-03", "transfer": 2700},
        {"id": "P-106", "name": "Тарт", "duration": 25, "due": 85, "priority": 4, "quantity": 18, "scrap": 11000, "expires": 120, "machine": "MX-03", "transfer": 3600},
    ],
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(data, key, low, high):
    value = data.get(key)
    require(type(value) is int and low <= value <= high,
            f'Поле «{key}» должно быть целым числом от {low} до {high}.')
    return value


def label(data, key, limit):
    value = data.get(key)
    require(isinstance(value, str) and 0 < len(value.strip()) <= limit,
            f'Заполните поле «{key}» (до {limit} символов).')
    return value.strip()


def validate(data):
    require(isinstance(data, dict), "Ожидается объект сценария.")
    shift_start = label(data, "shift_start", 5)
    parts = shift_start.split(":")
    require(len(parts) == 2 and all(len(p) == 2 and p.isascii() and p.isdigit() for p in parts)
            and int(parts[0]) < 24 and int(parts[1]) < 60, "Укажите время в формате ЧЧ:ММ.")
    horizon = integer(data, "horizon", 15, 1440)
    regular_end = integer(data, "regular_end", 0, horizon)
    machines = data.get("machines")
    require(isinstance(machines, list) and 1 <= len(machines) <= MAX_MACHINES,
            f"Укажите от 1 до {MAX_MACHINES} машин.")
    clean_machines = {}
    for machine in machines:
        require(isinstance(machine, dict), "Неверные параметры оборудования.")
        mid = label(machine, "id", 18)
        require(mid not in clean_machines, "Коды машин должны быть уникальными.")
        clean_machines[mid] = {"id": mid, "name": label(machine, "name", 45),
                               "overtime": integer(machine, "overtime", 0, 100_000)}
    incident = data.get("incident")
    weights = data.get("weights")
    require(isinstance(incident, dict) and isinstance(weights, dict),
            "Укажите поломку и коэффициенты.")
    broken = label(incident, "machine", 18)
    require(broken in clean_machines, "Выберите машину из списка.")
    repair = integer(incident, "repair", 0, 10_080)
    clean_weights = {metric: integer(weights, metric, 0, 100_000) for metric in METRICS}
    require(any(clean_weights.values()), "Хотя бы один коэффициент должен быть больше нуля.")
    jobs = data.get("jobs")
    require(isinstance(jobs, list) and 1 <= len(jobs) <= MAX_JOBS,
            f"Укажите от 1 до {MAX_JOBS} партий.")
    clean_jobs = {}
    for job in jobs:
        require(isinstance(job, dict), "Неверные параметры партии.")
        jid = label(job, "id", 18)
        mid = label(job, "machine", 18)
        require(jid not in clean_jobs, "Коды партий должны быть уникальными.")
        require(mid in clean_machines, "Линия партии должна быть в списке оборудования.")
        clean_jobs[jid] = {
            "id": jid, "name": label(job, "name", 45), "machine": mid,
            "duration": integer(job, "duration", 1, 1440),
            "due": integer(job, "due", 0, 1440),
            "priority": integer(job, "priority", 1, 100),
            "quantity": integer(job, "quantity", 1, 100_000),
            "scrap": integer(job, "scrap", 0, 10_000_000),
            "expires": integer(job, "expires", 0, 1440),
            "transfer": integer(job, "transfer", 0, 10_000_000),
        }
    return {
        "shift_start": shift_start, "horizon": horizon, "regular_end": regular_end,
        "incident": {"machine": broken, "repair": repair}, "weights": clean_weights,
        "machines": list(clean_machines.values()), "jobs": list(clean_jobs.values()),
    }


def plan(data, *, include_optimized=True):
    scenario = validate(data)
    jobs, machines, weights = (scenario[key] for key in ("jobs", "machines", "weights"))
    horizon, regular_end = scenario["horizon"], scenario["regular_end"]
    incident = scenario["incident"]
    available = [incident["repair"] if m["id"] == incident["machine"] else 0 for m in machines]
    full_mask = (1 << len(jobs)) - 1

    def outcome(job, machine, start, end):
        discarded = end is None or (job["expires"] and end > job["expires"])
        delay = max(0, (horizon if end is None else end) - job["due"])
        cost = 0
        if machine is not None:
            overtime = max(0, end - max(start, regular_end))
            cost = overtime * machine["overtime"]
            if job["machine"] != machine["id"]:
                cost += job["transfer"]
        values = (job["priority"] * delay, cost,
                  job["scrap"] if discarded else 0, job["quantity"] if discarded else 0)
        return {
            "job": job["id"], "machine": machine["id"] if machine else None,
            "start": start, "end": end, "delay": delay,
            "status": "unfulfilled" if discarded else "late" if delay else "on_time",
            "metrics": dict(zip(METRICS, values)),
            "score": sum(value * weights[key] for key, value in zip(METRICS, values)),
        }

    dropped = [outcome(job, None, None, None) for job in jobs]

    @lru_cache(maxsize=None)
    def run(job_index, machine_index, start):
        job = jobs[job_index]
        end = start + job["duration"]
        return outcome(job, machines[machine_index], start, end) if end <= horizon else None

    def rank(row):
        metrics = row["metrics"]
        return (row["score"], metrics["unfulfilled"], metrics["waste"], metrics["delay"], metrics["cost"])

    def add(left, right):
        return tuple(a + b for a, b in zip(left, right))

    @lru_cache(maxsize=None)
    def drop_remaining(mask):
        total = (0, 0, 0, 0, 0)
        for index, row in enumerate(dropped):
            if mask & (1 << index):
                total = add(total, rank(row))
        return total

    @lru_cache(maxsize=None)
    def search(mask, machine_index, time):
        if not mask or machine_index == len(machines):
            return drop_remaining(mask), ()
        best, route = search(mask, machine_index + 1,
                             available[machine_index + 1] if machine_index + 1 < len(machines) else 0)
        for job_index in range(len(jobs)):
            bit = 1 << job_index
            if not mask & bit:
                continue
            row = run(job_index, machine_index, time)
            if row is None:
                continue
            rest, tail = search(mask ^ bit, machine_index, row["end"])
            candidate = add(rank(row), rest)
            if candidate < best:
                best, route = candidate, ((job_index, machine_index, time),) + tail
        return best, route

    machine_index = {machine["id"]: index for index, machine in enumerate(machines)}
    baseline = dropped.copy()
    clocks = available.copy()
    for index, job in enumerate(jobs):
        line = machine_index[job["machine"]]
        row = run(index, line, clocks[line])
        if row is None:
            clocks[line] = horizon
        else:
            baseline[index] = row
            clocks[line] = row["end"]

    def summarize(rows):
        return {"rows": rows,
                "metrics": {key: sum(row["metrics"][key] for row in rows) for key in METRICS},
                "score": sum(row["score"] for row in rows),
                "on_time": sum(row["status"] == "on_time" for row in rows)}

    result = {"scenario": scenario, "baseline": summarize(baseline)}
    if include_optimized:
        optimized = dropped.copy()
        _, route = search(full_mask, 0, available[0])
        for job_index, line, time in route:
            optimized[job_index] = run(job_index, line, time)
        result["optimized"] = summarize(optimized)
    return result
