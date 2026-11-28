from dataclasses import dataclass, field
from math import exp, sqrt

import numpy as np
from scipy.fft import rfft, rfftfreq

from .profiles import Profile

DT = 2.
AMBIENT = 24.
SAMPLE_RATE = 512
SAMPLE_COUNT = 256
WAVE_TIMES = np.arange(SAMPLE_COUNT) / SAMPLE_RATE
FREQ = rfftfreq(SAMPLE_COUNT, 1 / SAMPLE_RATE)
WINDOW = np.hanning(SAMPLE_COUNT)

SCENARIOS = {
    "overheat": "Перегрев двигателя", "bearing": "Деградация подшипников",
    "imbalance": "Механический дисбаланс", "friction": "Повышенное трение",
    "overload": "Перегрузка двигателя", "cooling": "Ухудшение охлаждения",
    "fan": "Неисправность вентилятора", "drive": "Деградация привода",
    "sensor": "Неисправность термодатчика", "noise": "Шум датчиков",
    "multiple": "Несколько неисправностей", "load": "Изменение нагрузки",
    "missing": "Потеря вибродатчика", "supply": "Нестабильное питание",
}
ACTIONS = {
    "bearing": ("Проверка привода и подшипников", 20, 620_000),
    "cooling": ("Диагностика охлаждения", 16, 460_000),
    "electrical": ("Проверка электрической части", 18, 540_000),
    "sensor": ("Проверка датчиков", 12, 300_000),
    "inspection": ("Комплексная диагностика", 28, 850_000),
}
MATCH = {
    "bearing": {"bearing", "imbalance", "drive", "friction", "multiple"},
    "cooling": {"cooling", "fan", "multiple"},
    "electrical": {"overheat", "overload", "supply"},
    "sensor": {"sensor", "noise", "missing"},
}
NON_FAILING = {"load", "noise", "sensor", "missing"}
RATE = {"bearing": .019, "friction": .016, "imbalance": .016, "overload": .018,
        "cooling": .015, "fan": .019, "drive": .017, "overheat": .018,
        "multiple": .020, "supply": .017}


def nominal(profile, load):
    shaft = profile.watts * (.18 + .82 * load)
    electrical = shaft / profile.efficiency
    heat = electrical - shaft + .045 * shaft
    rpm = profile.rpm * (1 - .11 * load)
    return heat, electrical / (sqrt(3) * profile.voltage * profile.power_factor), rpm


def thermal_step(temperature, heat, cooling, capacity, dt=DT):
    equilibrium = AMBIENT + heat / cooling
    return equilibrium + (temperature - equilibrium) * exp(-cooling * dt / capacity)


@dataclass
class Machine:
    profile: Profile
    seed: int
    variation: float = 1.
    wear: float = 0.
    temperature: float = field(init=False)
    load: float = field(init=False)
    scenario: str = ""
    intensity: float = 1.
    start: float = 0.
    failed: bool = False
    maintenance_until: float = 0.
    action: str = ""
    repaired: bool = False
    reactive: bool = False
    rng: np.random.Generator = field(init=False)
    phase: float = 0.

    def __post_init__(self):
        self.rng = np.random.default_rng(self.seed)
        self.load = self.profile.nominal_load
        self.temperature = AMBIENT + nominal(self.profile, self.load)[0] / self.profile.cooling

    def inject(self, scenario, intensity, start):
        self.scenario, self.intensity, self.start = scenario, intensity, start

    def service(self, action, now, reactive=False):
        self.reactive = reactive
        self.action = action
        self.maintenance_until = now + (46 if reactive else ACTIONS[action][1])

    def step(self, now):
        p = self.profile
        if self.maintenance_until and now > self.maintenance_until:
            effective = self.action == "inspection" or self.scenario in MATCH.get(self.action, set())
            if effective:
                self.scenario, self.wear, self.repaired = "", 0., True
            else:
                self.wear *= .9
            self.failed, self.maintenance_until = False, 0.
        running = not (self.failed or self.maintenance_until)
        active = self.scenario if now >= self.start else ""
        elapsed = max(0., now - self.start)
        load = self.load
        if active == "load":
            load = float(np.clip(load + .24 * np.sin(elapsed / 9), .20, 1.))
        if running and active in RATE:
            stress = (.65 + .55 * load) * (1 + max(0, self.temperature - 70) / 140)
            self.wear = min(1., self.wear + DT * RATE[active] * self.intensity * stress)
        d = self.wear if active else 0.
        friction = 1 + d * (.9 if active in {"friction", "bearing", "drive", "multiple"} else .12)
        imbalance = d * (1. if active in {"imbalance", "drive", "fan", "multiple"} else 0.)
        bearing = d * (1. if active in {"bearing", "friction", "multiple"} else 0.)
        resistance = 1 + d * (.35 if active in {"overheat", "overload", "supply"} else .04)
        cooling_eff = 1 - d * (.69 if active in {"cooling", "fan", "multiple"} else .03)
        drive = 1 - d * (.32 if active in {"drive", "overload", "supply", "multiple"} else .04)
        applied_load = load if running else 0.
        h0, i0, rpm0 = nominal(p, applied_load)
        h0, i0, rpm0 = (h0, i0, rpm0) if running else (0., 0., 0.)
        watts = i0 * sqrt(3) * p.voltage * p.power_factor
        extra = watts * (.39 * (friction - 1) + .6 * (resistance - 1) + .48 * (1 - drive))
        heat = h0 + extra * (.9 if active == "overheat" else .65)
        self.temperature = thermal_step(self.temperature, heat, p.cooling * cooling_eff, p.capacitance * self.variation)
        if running and active in RATE and (d >= 1 or self.temperature >= p.limit):
            self.failed, running = True, False

        noise = 1 + (4.5 * self.intensity if active == "noise" else 0)
        rpm_noise, current_noise = self.rng.normal(size=2)
        rpm = rpm0 * drive + rpm_noise * 1.4 * noise if running else 0.
        current = i0 + extra / (sqrt(3) * p.voltage * p.power_factor) + current_noise * .012 * noise if running else 0.
        measured_t = self.temperature + self.rng.normal(0, .035 * noise)
        if active == "sensor":
            measured_t += min(28., elapsed * .85 * self.intensity)
        base = p.vibration * (.6 + .6 * load)
        rotation = max(rpm / 60, 1)
        self.phase = (self.phase + 2 * np.pi * rotation * DT) % (2 * np.pi)
        angle = 2 * np.pi * rotation * WAVE_TIMES + self.phase
        wave = (base * ((1 + 4 * imbalance) * np.sin(angle) + .32 * np.sin(2 * angle + .3))
                + base * bearing * 4.8 * np.sin(3.25 * angle) * (.6 + .4 * np.cos(angle))) if running else np.zeros(SAMPLE_COUNT)
        wave += self.rng.normal(0, .025 * noise, SAMPLE_COUNT)
        power = abs(rfft(wave * WINDOW)) ** 2 * 2 / (SAMPLE_COUNT * np.sum(WINDOW ** 2))
        off_order = float(power[FREQ > 2.55 * rotation].sum())
        fundamental = float(power[np.abs(FREQ - rotation) < 5].sum())
        rms = float(np.sqrt(np.mean(wave ** 2)))
        peak = float(np.max(np.abs(wave)))
        return {
            "temperature": measured_t, "vibration": None if active == "missing" else rms,
            "peak": None if active == "missing" else peak,
            "spectral": None if active == "missing" else off_order,
            "shaft_energy": None if active == "missing" else fundamental,
            "current": current, "rpm": rpm, "load": applied_load,
            "airflow": cooling_eff + self.rng.normal(0, .014 * noise),
            "spectrum": [] if active == "missing" else [[float(f), float(a)] for f, a in zip(FREQ[1:65], power[1:65])],
            "running": running,
        }
