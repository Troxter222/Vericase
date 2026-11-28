import json
import math

import numpy as np
import pytest
import torch

from sentinel.analytical_network import SANN
from sentinel.model_explainability import describe, export
from sentinel.normalization import normalize
from sentinel.physics import AMBIENT, DT, Machine, nominal, thermal_step
from sentinel.physics_features import FEATURES, FeatureExtractor
from sentinel.profiles import PROFILES
from sentinel.simulation import Fleet, WarningState, compare

MIXER = PROFILES["MX-02"]


def test_analytical_layer_values_and_export(tmp_path):
    model = SANN()
    config = describe(model)
    z = np.linspace(-3, 5, len(FEATURES))
    vector = z
    expected = []
    for name, layer in config["layers"].items():
        raw = np.asarray(layer["weights"]) @ vector + np.asarray(layer["bias"])
        vector = -100 * np.expm1(-raw) if name == "aggregation" else raw.clip(0)
        expected.append((raw, vector))
    result = model.explain(z.tolist())
    np.testing.assert_allclose(result["directional_raw"], expected[0][0], atol=2e-6)
    np.testing.assert_allclose(result["directional"], expected[0][1], atol=2e-6)
    np.testing.assert_allclose(result["signatures_raw"], expected[1][0], atol=2e-6)
    np.testing.assert_allclose(result["signatures"], expected[1][1], atol=2e-6)
    assert result["risk"] == pytest.approx(expected[2][1].item(), abs=2e-5)
    assert result["health"] + result["risk"] == pytest.approx(100)
    export(model, tmp_path)
    assert json.loads((tmp_path / "weights.json").read_text())["version"] == model.version
    restored = torch.load(tmp_path / "model_state.pt", weights_only=True)
    assert all(torch.equal(value, restored[key]) for key, value in model.state_dict().items())


def test_model_deterministic_and_frozen_through_simulation():
    torch.manual_seed(7)
    model = SANN()
    torch.manual_seed(398)
    other = SANN()
    before = {name: value.clone() for name, value in model.state_dict().items()}
    assert all(torch.equal(value, other.state_dict()[name]) for name, value in before.items())
    assert not any(parameter.requires_grad for parameter in model.parameters())
    assert all(not result.requires_grad for result in model(torch.zeros(12, requires_grad=True)))
    fleet = Fleet(model, profiles=[MIXER])
    fleet.inject(MIXER.id, "bearing", 1)
    for _ in range(60):
        fleet.step()
    assert all(torch.equal(value, model.state_dict()[name]) for name, value in before.items())


def test_thermal_integrator_exact_and_stable():
    heat, _, _ = nominal(MIXER, MIXER.nominal_load)
    equilibrium = AMBIENT + heat / MIXER.cooling
    assert thermal_step(equilibrium, heat, MIXER.cooling, MIXER.capacitance) == equilibrium
    one = thermal_step(24, heat, MIXER.cooling, MIXER.capacitance, dt=100)
    split = 24
    for _ in range(50):
        split = thermal_step(split, heat, MIXER.cooling, MIXER.capacitance)
    assert 24 < one < equilibrium
    assert math.isclose(one, split)
    assert thermal_step(24, heat, MIXER.cooling, MIXER.capacitance, dt=1e8) == equilibrium


def test_missing_sensor_is_explicit_and_neutral_in_its_numeric_channels():
    unit = Machine(MIXER, 7)
    unit.inject("missing", 1, 4)
    extractor = FeatureExtractor(MIXER)
    for now in range(0, 12, int(DT)):
        sample = unit.step(now)
        vector, _ = extractor.extract(sample)
    assert sample["vibration"] is None and sample["spectrum"] == []
    assert vector[2:6] == [0, 0, 0, 0]
    assert vector[-1] > 0
    assert normalize(float("nan"), 0, 0) == 0
    assert normalize(1, 0, 0) == 18


def test_vibration_has_rotational_energy_and_degradation_changes_spectrum():
    plant = Machine(MIXER, 82)
    healthy = plant.step(0)
    rate = healthy["rpm"] / 60
    dominant = max(healthy["spectrum"], key=lambda item: item[1])[0]
    assert abs(dominant - rate) <= 2
    plant.inject("bearing", 1, 0)
    for t in range(2, 42, 2):
        degraded = plant.step(t)
    assert degraded["spectral"] > healthy["spectral"] * 15
    assert degraded["vibration"] > healthy["vibration"]


def test_warning_requires_persistence_and_has_hysteresis():
    detector = WarningState()
    assert [detector.update(score) for score in (100, 0, 48, 48, 48)] == [
        "healthy", "healthy", "healthy", "healthy", "warning"]
    assert all(detector.update(34) == "warning" for _ in range(8))
    assert [detector.update(0) for _ in range(5)] == ["warning"] * 4 + ["healthy"]


def test_bearing_alert_precedes_failure_in_replay_and_service_changes_outcome():
    baseline, defended = compare(SANN(), "bearing", "reactive", seed=2026)
    alert = next(x["time"] for x in defended["history"] if x["state"] in {"warning", "critical"})
    failure = next(x["time"] for x in baseline["history"] if x["state"] == "failed")
    assert 20 <= alert < failure
    assert baseline["failures"] == 1 and baseline["unplanned"] > 0 and baseline["planned"] == 0
    assert defended["failures"] == 0 and defended["planned"] > 0 and defended["maintenance_cost"] > 0
    assert all(row["wear"] == 0 for row in defended["history"] if row["time"] < 20)


def test_maintenance_must_match_fault():
    wrong = Fleet(SANN(), profiles=[MIXER])
    right = Fleet(SANN(), profiles=[MIXER])
    for fleet, action in ((wrong, "sensor"), (right, "bearing")):
        fleet.inject(MIXER.id, "bearing", 1)
        for _ in range(10):
            fleet.step()
        fleet.service(MIXER.id, action)
        for _ in range(42):
            fleet.step()
    assert wrong.units[MIXER.id].machine.scenario == "bearing"
    assert right.units[MIXER.id].machine.scenario == ""
    assert wrong.units[MIXER.id].machine.wear > 0
    assert right.units[MIXER.id].machine.wear == 0


def test_load_context_avoids_warning_at_nominal_or_normal_changes():
    fleet = Fleet(SANN(), profiles=[MIXER])
    fleet.inject(MIXER.id, "load", 1)
    for _ in range(60):
        fleet.step()
    assert not any(event["state"] in {"warning", "critical"} for event in fleet.events)


def test_line_buffers_absorb_short_interruptions():
    fleet = Fleet(SANN())
    for _ in range(6):
        fleet.step()
    before = fleet.output
    fleet.service("MX-02", "bearing")
    fleet.step()
    assert fleet.output > before
    for _ in range(9):
        fleet.step()
    assert fleet.output < 16 * DT * fleet.line.feed
    assert all(0 <= size <= fleet.line.capacity for size in fleet.line.buffers.values())
