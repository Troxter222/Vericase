from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class Profile:
    id: str
    name: str
    zone: str
    geometry: str
    x: float
    z: float
    rpm: float
    watts: float
    capacitance: float
    cooling: float
    vibration: float
    limit: float
    nominal_load: float = .68
    voltage: float = 400.
    power_factor: float = .83
    efficiency: float = .86

    def public(self):
        return asdict(self)


FACTORY = (
    Profile("ST-01", "Подача ингредиентов", "Склад ингредиентов", "silo", -9, -6, 900, 820, 850, 8, .28, 92),
    Profile("PM-01", "Насос дозирования", "Подготовка сырья", "pump", -3, -6, 1400, 920, 790, 9, .34, 90),
    Profile("MX-02", "Промышленный тестомес", "Замешивание", "mixer", 3, -6, 1200, 2200, 1060, 11, .42, 94),
    Profile("FM-01", "Формовочный конвейер", "Формирование", "belt", 9, -6, 1050, 1100, 920, 9, .36, 91),
    Profile("OV-01", "Туннельная печь", "Выпечка", "oven", 9, 0, 1300, 1900, 1600, 9, .39, 112),
    Profile("CL-01", "Модуль охлаждения", "Охлаждение", "cooler", 3, 0, 1450, 1500, 1050, 13, .39, 91),
    Profile("DC-01", "Станция декора", "Декорирование", "desk", -3, 0, 1050, 730, 800, 9, .30, 89),
    Profile("PK-01", "Упаковочная машина", "Упаковка", "packer", -9, 0, 1200, 1430, 1040, 10, .36, 91),
    Profile("CP-01", "Компрессор линии", "Упаковка", "compressor", -8, 5.6, 1500, 1250, 950, 10, .37, 94),
    Profile("FN-01", "Вытяжной вентилятор", "Охлаждение", "fan", 0, 5.6, 1450, 650, 720, 10, .31, 89),
    Profile("MT-01", "Электродвигатель", "Отгрузка", "motor", 4.5, 5.6, 1440, 1750, 1030, 10, .40, 92),
    Profile("SH-01", "Отгрузочный конвейер", "Отгрузка", "shipping", 9, 5.6, 1000, 950, 890, 9, .30, 91),
)
PROFILES = {profile.id: profile for profile in FACTORY}
