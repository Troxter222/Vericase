"""Read built-in scenarios or versioned user scenarios."""

from uuid import uuid4

from app.domain.model import Scenario
from app.services.presets import PRESETS, preset


class Scenarios:
    def __init__(self, store):
        self.store = store

    def list(self):
        return [
            {"id": key, "name": name, "version": 1, "synthetic": True, "preset": True}
            for key, name in PRESETS.items()
        ] + [
            {
                "id": row["id"],
                "name": row["scenario"]["name"],
                "version": row["version"],
                "synthetic": row["scenario"]["synthetic"],
                "preset": False,
            }
            for row in self.store.list("scenario")
        ]

    def get(self, key, version=None):
        if key in PRESETS:
            return preset(key) if version in (None, 1) else None
        row = self.store.get("scenario", key, version)
        return Scenario.model_validate(row["scenario"]) if row else None

    def save(self, data, key=None):
        key = key or uuid4().hex
        if key in PRESETS:
            raise ValueError("Create a copy to edit a built-in scenario.")
        return self.store.append(
            "scenario", key, {"scenario": data.model_dump(mode="json")}
        )
