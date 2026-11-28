from collections import deque
from dataclasses import dataclass

from .fault_signatures import SIGNATURES
from .physics import ACTIONS, DT, Machine, nominal
from .physics_features import FEATURES, FeatureExtractor
from .profiles import FACTORY

LEVELS = ("healthy", "observation", "warning", "critical")
ENTER = (0, 20, 39, 70)
EXIT = (0, 13, 29, 58)


@dataclass
class WarningState:
    level: int = 0
    pending: int = 0
    count: int = 0

    def update(self, risk):
        desired = max(i for i, threshold in enumerate(ENTER) if risk >= threshold)
        if desired < self.level and risk >= EXIT[self.level]:
            desired = self.level
        if desired == self.level:
            self.count = 0
        else:
            self.count = self.count + 1 if self.pending == desired else 1
            self.pending = desired
            if self.count >= (3 if desired > self.level else 5):
                self.level, self.count = desired, 0
        return LEVELS[self.level]


def fixed_threshold(sample, profile):
    vibration_alarm = sample["vibration"] is not None and sample["vibration"] > .93
    return 60. if (sample["temperature"] > profile.limit - 15 or vibration_alarm
                    or sample["current"] > 1.28 * nominal(profile, 1.)[1]) else 0.


class MonitoredMachine:
    def __init__(self, model, profile, seed):
        self.model = model
        self.machine = Machine(profile, seed)
        self.extractor = FeatureExtractor(profile)
        self.warning = WarningState()
        self.state = "healthy"
        self.first_alert = None
        self.history = deque(maxlen=360)
        self.data = {}

    def step(self, now):
        m = self.machine
        sample = m.step(now)
        z, features = self.extractor.extract(sample)
        explanation = self.model.explain(z)
        diagnosis = None
        if sample["running"]:
            idx = max(range(len(SIGNATURES)), key=explanation["signatures"].__getitem__)
            if explanation["signatures"][idx] > 0:
                key, name, action, _ = SIGNATURES[idx]
                diagnosis = {"key": key, "name": name, "action": action, "recommendation": ACTIONS[action][0]}
            state = self.warning.update(explanation["risk"])
        else:
            self.warning = WarningState()
            state = "maintenance" if m.maintenance_until else "failed"
        self.history.append({"time": now, "risk": explanation["risk"] if sample["running"] else None,
                             "health": explanation["health"] if sample["running"] else None,
                             **{key: sample[key] for key in ("temperature", "vibration", "current", "rpm", "load")}})
        self.data = {"id": m.profile.id, "state": state, "telemetry": sample,
                     "analysis": explanation if sample["running"] else None, "features": features,
                     "diagnosis": diagnosis, "alert_time": self.first_alert,
                     "deviations": [label for (_, label, _), value in zip(FEATURES, z) if abs(value) >= 1.3]}
        event = None
        if state != self.state:
            if state in {"warning", "critical"} and self.first_alert is None:
                self.first_alert = now
                self.data["alert_time"] = now
            event = {"time": now, "id": m.profile.id, "state": state, "diagnosis": diagnosis,
                     "risk": explanation["risk"] if sample["running"] else None,
                     "deviations": self.data["deviations"],
                     "action": m.action if state == "maintenance" else None}
        self.state = state
        return event


class ProductionLine:
    """Deterministic fluid batches move through finite inter-stage buffers."""

    feed = .42
    capacity = 3.

    def __init__(self, profiles):
        self.zones = {}
        for profile in profiles:
            self.zones.setdefault(profile.zone, []).append(profile.id)
        self.buffers = {zone: self.feed * DT for zone in list(self.zones)[:-1]}
        self.flows = dict.fromkeys(self.zones, self.feed)

    def step(self, units):
        zones = list(self.zones)
        available = {
            zone: self.feed * DT * min(1.15, *(units[key].data["telemetry"]["load"] /
                                                      units[key].machine.profile.nominal_load for key in self.zones[zone]))
            for zone in zones
        }
        product = 0.
        for i in reversed(range(len(zones))):
            zone = zones[i]
            previous = zones[i - 1] if i else None
            inflow = self.buffers[previous] if previous else self.feed * DT
            remaining = self.capacity - self.buffers[zone] if zone in self.buffers else self.feed * DT
            moves = max(0., min(inflow, remaining, available[zone]))
            self.flows[zone] = moves / DT
            if previous:
                self.buffers[previous] -= moves
            if zone in self.buffers:
                self.buffers[zone] += moves
            else:
                product = moves
        return product


class Fleet:
    def __init__(self, model, seed=2026, profiles=FACTORY):
        self.time = 0.
        self.units = {p.id: MonitoredMachine(model, p, seed + i) for i, p in enumerate(profiles)}
        self.line = ProductionLine(profiles)
        self.output = 0.
        self.events = deque(maxlen=200)
        self.planned_cost = 0
        self.planned_seconds = 0.
        self.unplanned_seconds = 0.
        self.failures = 0
        self.step(count_time=False)

    def step(self, count_time=True):
        if count_time:
            self.time += DT
        transitions = []
        for unit in self.units.values():
            event = unit.step(self.time)
            if event:
                self.events.appendleft(event)
                transitions.append(event)
                self.failures += event["state"] == "failed"
        if count_time:
            self.output += self.line.step(self.units)
            self.planned_seconds += DT * sum(unit.state == "maintenance" and not unit.machine.reactive for unit in self.units.values())
            self.unplanned_seconds += DT * sum(unit.state == "failed" or (unit.state == "maintenance" and unit.machine.reactive) for unit in self.units.values())
        return transitions

    def inject(self, identifier, scenario, intensity, delay=0):
        unit = self.units[identifier]
        unit.first_alert = None
        unit.machine.inject(scenario, intensity, self.time + delay)

    def service(self, identifier, action, reactive=False):
        unit = self.units[identifier]
        if unit.machine.maintenance_until:
            return False
        unit.machine.service(action, self.time, reactive)
        if not reactive:
            self.planned_cost += ACTIONS[action][2]
        return True

    def snapshot(self):
        return {"time": self.time, "units": [unit.data for unit in self.units.values()], "output": self.output,
                "events": list(self.events)[:28], "queues": self.line.buffers.copy(), "flows": self.line.flows.copy(), "planned_seconds": self.planned_seconds,
                "unplanned_seconds": self.unplanned_seconds, "failures": self.failures}


def compare(model, scenario, policy, seed=2026, identifier="MX-02", intensity=1.):
    sides = [Fleet(model, seed), Fleet(model, seed)]
    for fleet in sides:
        fleet.inject(identifier, scenario, intensity, 20.)
    scheduled = [None, None]
    threshold_warning = WarningState()
    consumed = [False, False]
    actions = [[], []]
    trace = [[], []]
    for _ in range(95):
        for idx, fleet in enumerate(sides):
            unit = fleet.units[identifier]
            fleet.step()
            if unit.state == "failed" and not unit.machine.maintenance_until:
                if not scheduled[idx] or not scheduled[idx][2]:
                    scheduled[idx] = (fleet.time + 12, "inspection", True)
            left_state = "healthy"
            if not idx and policy == "threshold" and unit.data["telemetry"]["running"]:
                left_state = threshold_warning.update(fixed_threshold(unit.data["telemetry"], unit.machine.profile))
            state = unit.state if idx or not unit.data["telemetry"]["running"] else left_state
            signal = state in {"warning", "critical"}
            if signal and not consumed[idx] and not scheduled[idx] and unit.data["telemetry"]["running"]:
                action = unit.data["diagnosis"]["action"] if idx and unit.data["diagnosis"] else "inspection"
                scheduled[idx] = (fleet.time + 6, action, False)
                consumed[idx] = True
            if scheduled[idx] and fleet.time >= scheduled[idx][0]:
                _, action, reactive = scheduled[idx]
                if fleet.service(identifier, action, reactive):
                    actions[idx].append({"time": fleet.time, "kind": "reactive" if reactive else "planned", "action": action})
                scheduled[idx] = None
            trace[idx].append({"time": fleet.time, "wear": unit.machine.wear, "state": state,
                               "output": fleet.output, "units": {key: {"state": state if key == identifier else (
                               value.state if idx or not value.data["telemetry"]["running"] else "healthy"),
                               "rpm": value.data["telemetry"]["rpm"],
                               "flow": fleet.line.flows[value.machine.profile.zone],
                               "queue": fleet.line.buffers.get(value.machine.profile.zone)} for key, value in fleet.units.items()}})
    result = []
    for fleet, history, work in zip(sides, trace, actions):
        lost = max(0., fleet.time * fleet.line.feed - fleet.output)
        result.append({"history": history, "actions": work, "output": fleet.output, "lost": lost,
                       "planned": fleet.planned_seconds, "unplanned": fleet.unplanned_seconds,
                       "failures": fleet.failures, "maintenance_cost": fleet.planned_cost,
                       "cost": round(fleet.planned_cost + fleet.failures * 4_800_000 + lost * 25_000)})
    return result
