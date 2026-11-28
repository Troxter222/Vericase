# Relative contributions express engineering hypotheses. Columns use the
# positive half of the directional detectors unless prefixed by a minus.
SIGNATURES = (
    ("overheat", "Перегрев", "electrical", {"temperature+": 2., "temperature_rate+": 1., "thermal+": 1.}),
    ("bearing", "Износ подшипников", "bearing", {"vibration+": 1., "peak+": 1., "spectral+": 3.}),
    ("overload", "Перегрузка привода", "electrical", {"current+": 3., "rpm+": 2., "load+": .5, "thermal+": 1.}),
    ("cooling", "Ослабление охлаждения", "cooling", {"airflow+": 3., "thermal+": 2., "temperature+": 1.}),
    ("imbalance", "Механический дисбаланс", "bearing", {"shaft_energy+": 3., "vibration+": 1., "peak+": 1.}),
    ("sensor", "Ненадёжность датчика", "sensor", {"integrity+": 6., "temperature_rate-": 1., "thermal-": 1.}),
)
