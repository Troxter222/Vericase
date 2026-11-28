"""Reproducible synthetic bakeries. No input represents SAFIA operating data."""

from random import Random

from app.domain.model import (
    ExternalEvent,
    Job,
    Machine,
    Material,
    Mode,
    Need,
    Operation,
    Scenario,
    Window,
    Worker,
)

PRESETS = {
    "normal": "Normal Production",
    "mixer": "Single Mixer Failure",
    "oven": "Critical Oven Failure",
    "multiple": "Multiple Machine Failures",
    "peak": "Peak Production Demand",
    "staff": "Staff Shortage",
    "materials": "Delayed Raw Materials",
    "stress": "Complete Production Stress Test",
    "light": "Light Demand",
    "repeated": "Repeated Failures",
    "long_repair": "Long Repair Duration",
    "repair_extension": "Unexpected Repair Extension",
    "tight": "Tight Deadlines",
    "loose": "Loose Deadlines",
    "high_utilization": "High Machine Utilization",
    "simultaneous": "Multiple Simultaneous Failures",
    "sole_oven": "Only Compatible Oven Unavailable",
    "all_mixers": "All Mixers Unavailable",
    "restricted_capacity": "Restricted Capacity",
}
STAGES = (
    ("preparation", "Подготовка", ("PREP",), 4),
    ("mixing", "Замешивание", ("MX-01", "MX-02"), 9),
    ("forming", "Формирование", ("FORM", "MANUAL"), 6),
    ("baking", "Выпечка", ("OV-01", "OV-02"), 12),
    ("cooling", "Охлаждение", ("COOL",), 8),
    ("decorating", "Декорирование", ("DECOR",), 5),
    ("packing", "Упаковка", ("PACK",), 4),
)


def preset(key="mixer", seed=1, size=None, *, repair_minutes=None):
    if key not in PRESETS:
        raise ValueError("Unknown preset")
    rng = Random(seed)
    count = size if size is not None else (24 if key in {"peak", "stress"} else 8)
    horizon = max(180, count * 12)
    failures = {
        "mixer": [("MACHINE_FAILURE", "MX-01", 10, 32, 25)],
        "oven": [("MACHINE_FAILURE", "OV-01", 23, 42, 32)],
        "multiple": [
            ("MACHINE_FAILURE", "MX-01", 10, 28, 24),
            ("MACHINE_FAILURE", "OV-02", 24, 28, 22),
        ],
        "simultaneous": [
            ("MACHINE_FAILURE", "MX-01", 10, 30, 20),
            ("MACHINE_FAILURE", "OV-02", 10, 40, 25),
        ],
        "repeated": [
            ("MACHINE_FAILURE", "MX-01", 10, 15, 15),
            ("MACHINE_FAILURE", "MX-01", 35, 30, 20),
        ],
        "long_repair": [("MACHINE_FAILURE", "MX-01", 10, 95, 60)],
        "repair_extension": [
            ("MACHINE_FAILURE", "MX-01", 10, 55, 15),
            ("REPAIR_ESTIMATE_UPDATED", "MX-01", 20, None, 35),
        ],
        "sole_oven": [("MACHINE_FAILURE", "OV-01", 0, None, None)],
        "all_mixers": [
            ("MACHINE_FAILURE", "MX-01", 0, None, None),
            ("MACHINE_FAILURE", "MX-02", 0, None, None),
        ],
        "staff": [("WORKER_UNAVAILABLE", "W-01", 7, 34, None)],
        "materials": [("MATERIAL_UNAVAILABLE", "flour", 3, 20, None)],
        "stress": [
            ("MACHINE_FAILURE", "MX-01", 10, 25, 18),
            ("MACHINE_FAILURE", "OV-01", 28, 33, 25),
            ("WORKER_UNAVAILABLE", "W-02", 15, 22, None),
        ],
    }
    names = {
        "MX-01": "Тестомес 01",
        "MX-02": "Тестомес 02",
        "OV-01": "Печь 01",
        "OV-02": "Печь 02",
        "MANUAL": "Ручной пост",
        "PREP": "Подготовительный пост",
        "FORM": "Формовочная станция",
        "COOL": "Камера охлаждения",
        "DECOR": "Пост декорирования",
        "PACK": "Линия упаковки",
    }
    machines = tuple(
        Machine(
            id=machine,
            name=names[machine],
            stage=stage,
            kind="manual" if machine == "MANUAL" else "equipment",
            capacity=3 if machine == "COOL" else 2 if machine.startswith("OV") else 1,
            cost_per_minute=20 if machine.startswith("OV") else 8,
            idle_cost_per_minute=3,
            setup={"cake": {"bread": 3}, "bread": {"cake": 2}}
            if machine.startswith("MX") and count <= 24
            else {},
        )
        for stage, _, ids, _ in STAGES
        for machine in ids
    )
    workers = tuple(
        Worker(
            id=f"W-{i:02}",
            name=f"Оператор {i}",
            skills=skills,
            windows=(Window(start=0, end=horizon),),
            regular_end=horizon * 3 // 4,
            cost_per_minute=9 + i,
            overtime_per_minute=6,
        )
        for i, skills in enumerate(
            ({"dough": 2}, {"dough": 1}, {"oven": 2}, {"finish": 2}, {"finish": 1}), 1
        )
    )
    jobs = []
    for i in range(count):
        product = "cake" if rng.random() < 0.55 else "bread"
        name = "Медовый торт" if product == "cake" else "Сдобная булочка"
        spacing = {
            "peak": 2,
            "stress": 2,
            "light": 10,
            "high_utilization": 1,
            "restricted_capacity": 0,
        }
        release = i * spacing.get(key, 4)
        operations = []
        for index, (stage, label, options, length) in enumerate(STAGES):
            skill = {"mixing": "dough", "baking": "oven", "decorating": "finish"}.get(
                stage
            )
            duration = max(2, length + rng.randint(-2, 2))
            if key == "sole_oven" and stage == "baking":
                options = ("OV-01",)
            if key == "restricted_capacity" and stage == "mixing":
                options = ("MX-01",)
            operations.append(
                Operation(
                    id=stage,
                    name=label,
                    predecessors=(STAGES[index - 1][0],) if index else (),
                    modes=tuple(
                        Mode(
                            machine=resource,
                            duration=duration
                            + ordinal * (4 if resource == "MANUAL" else 2),
                        )
                        for ordinal, resource in enumerate(options)
                    ),
                    workers=(Need(skill=skill),) if skill else (),
                    materials={"flour": 3} if index == 0 else {},
                    interruption="transfer"
                    if stage in {"mixing", "forming"}
                    else "resume",
                    restart_cost=120 if stage == "mixing" else 30,
                )
            )
        jobs.append(
            Job(
                id=f"J-{i + 1:03}",
                product=product,
                name=name,
                quantity=rng.randrange(18, 50),
                release=release,
                deadline=release
                + rng.randrange(42, 78)
                + {"tight": -20, "loose": 35, "restricted_capacity": -12}.get(key, 0),
                priority=rng.randrange(1, 6),
                unit_price=6400,
                unit_cost=2300,
                unit_margin=1800,
                late_fee_per_minute=rng.randrange(100, 350),
                shipment=f"S-{(i // 3) + 1:02}",
                storage="Сухая зона или охлаждение по маршруту",
                operations=tuple(operations),
            )
        )
    return Scenario(
        name=PRESETS[key],
        seed=seed,
        horizon=horizon,
        machines=machines,
        workers=workers,
        materials=(Material(id="flour", quantity=count * 3),),
        jobs=tuple(jobs),
        events=tuple(
            ExternalEvent(
                time=time,
                type=kind,
                resource=resource,
                duration=repair_minutes
                if repair_minutes is not None and kind == "MACHINE_FAILURE"
                else duration,
                estimate=estimate,
            )
            for kind, resource, time, duration, estimate in failures.get(key, ())
        ),
    )
