from dataclasses import dataclass

from .normalization import normalize
from .physics import AMBIENT, DT, nominal, thermal_step

FEATURES = (
    ("temperature", "Температура", "°C"), ("temperature_rate", "Темп нагрева", "°C/с"),
    ("vibration", "Вибрация RMS", "мм/с"), ("peak", "Пик вибрации", "мм/с"),
    ("spectral", "Внепорядковая энергия", "(мм/с)²"),
    ("shaft_energy", "Энергия оборотной частоты", "(мм/с)²"),
    ("current", "Остаток тока", "А"), ("rpm", "Отставание оборотов", "об/мин"),
    ("load", "Нагрузка", "доля"), ("airflow", "Снижение обдува", "доля"),
    ("thermal", "Тепловой остаток", "Вт"), ("integrity", "Качество датчиков", "балл"),
)
TEMPORAL = {1, 10}


@dataclass
class FeatureExtractor:
    profile: object
    previous: float | None = None
    rate: float = 0.
    stuck_ticks: int = 0
    reference_temperature: float | None = None

    def extract(self, sample):
        p = self.profile
        temperature = sample["temperature"]
        raw_rate = 0. if self.previous is None else (temperature - self.previous) / DT
        self.stuck_ticks = self.stuck_ticks + 1 if self.previous == temperature else 0
        self.previous = temperature
        self.rate = .62 * self.rate + .38 * raw_rate
        heat, reference_current, reference_rpm = nominal(p, sample["load"]) if sample["running"] else (0., 0., 0.)
        previous_reference = self.reference_temperature
        if previous_reference is None:
            previous_reference = AMBIENT + nominal(p, p.nominal_load)[0] / p.cooling
        self.reference_temperature = thermal_step(previous_reference, heat, p.cooling, p.capacitance)
        reference_rate = (self.reference_temperature - previous_reference) / DT
        base = p.vibration * (.6 + .6 * sample["load"])
        integrity = max(
            4. if sample["vibration"] is None else 0.,
            7. if temperature < -10 or temperature > 170 or abs(raw_rate) > 2.5 else 0.,
            4. if self.stuck_ticks >= 5 and abs(reference_rate) > .03 else 0.,
        )
        pairs = (
            (temperature, self.reference_temperature, 2.6),
            (self.rate, reference_rate, .075),
            (sample["vibration"], .743 * base, .13),
            (sample["peak"], 1.23 * base, .19),
            (sample["spectral"], .001, .025),
            (sample["shaft_energy"], .49 * base ** 2, .065),
            (sample["current"], reference_current, max(.11, .045 * reference_current)),
            (reference_rpm - sample["rpm"], 0., .027 * p.rpm),
            (sample["load"], .76, .15),
            (1 - sample["airflow"], 0., .07),
            (p.capacitance * self.rate - heat + p.cooling * (temperature - AMBIENT), 0., 82.),
            (integrity, 0., 1.),
        )
        return [normalize(*pair) for pair in pairs], [dict(zip(("value", "expected", "tolerance"), pair)) for pair in pairs]
