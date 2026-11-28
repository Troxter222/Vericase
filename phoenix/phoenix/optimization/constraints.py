"""Validate the core planning scenario."""

from phoenix.models.machine import Machine
from phoenix.models.product import Job


def _read_records(data, key, record_type, minimums):
    rows = data.get(key)
    if not isinstance(rows, list):
        raise ValueError(f'Поле «{key}» должно быть массивом.')
    seen = set()
    records = []
    for index, row in enumerate(rows):
        location = f"{key}[{index}]"
        if not isinstance(row, dict):
            raise ValueError(f"{location} должен быть объектом.")
        record_id = row.get("id")
        if not isinstance(record_id, str) or not record_id.strip():
            raise ValueError(f"{location}.id должен быть непустой строкой.")
        if record_id in seen:
            raise ValueError(f"{location}.id повторяется.")
        seen.add(record_id)
        values = {}
        for field, minimum in minimums.items():
            value = row.get(field)
            if type(value) is not int or value < minimum:
                raise ValueError(f"{location}.{field} должен быть целым числом ≥ {minimum}.")
            values[field] = value
        records.append(record_type(record_id, **values))
    return records

def read_scenario(data):
    if not isinstance(data, dict):
        raise ValueError("Ожидается JSON-объект сценария.")
    machines = _read_records(data, "machines", Machine, {"available_at": 0})
    if not machines:
        raise ValueError("Укажите хотя бы одну машину.")
    jobs = _read_records(data, "jobs", Job, {"duration": 1, "deadline": 0, "priority": 0})
    return jobs, machines
