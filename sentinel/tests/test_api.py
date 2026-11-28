import pytest
from fastapi.testclient import TestClient

from sentinel.api import app


@pytest.fixture
def client():
    with TestClient(app) as client:
        client.post("/api/control", json={"reset": True, "paused": True})
        yield client


def test_websocket_matches_paused_status_and_excludes_ground_truth(client):
    status = client.get("/api/status").json()
    with client.websocket_connect("/ws") as socket:
        assert socket.receive_json() == status
    assert status["paused"] and status["time"] == 0
    assert len(status["units"]) == 12
    assert not {"wear", "scenario", "failure_time"} & status["units"][0].keys()
    config = client.get("/api/config").json()
    assert len({p["zone"] for p in config["profiles"]}) == 9
    assert {p["id"] for p in config["profiles"]} == {u["id"] for u in status["units"]}


def test_valid_and_invalid_commands(client):
    assert client.post("/api/equipment/MX-02/fault", json={"scenario": None}).json() == {"accepted": True}
    assert client.post("/api/equipment/MX-02/fault", json={"scenario": "invalid"}).status_code == 422
    assert client.post("/api/equipment/MX-02/fault", json={"scenario": "bearing", "delay": 121}).status_code == 422
    assert client.post("/api/equipment/invalid/load", json={"load": .7}).status_code == 404
    assert client.post("/api/equipment/MX-02/load", json={"load": .7}).status_code == 200
    assert client.post("/api/equipment/MX-02/service", json={"action": "inspection"}).status_code == 200
    assert client.post("/api/equipment/MX-02/service", json={"action": "inspection"}).status_code == 409
    assert client.get("/api/equipment/MX-02/history").json()["samples"]
    assert client.get("/api/journal").status_code == 200


def test_manual_forward_runs_the_same_model(client):
    response = client.post("/api/network/forward", json={"z": [0] * 12})
    assert response.status_code == 200 and response.json()["risk"] == 0
    response = client.post("/api/network/forward", json={"z": [8] * 12})
    assert response.status_code == 200 and response.json()["risk"] > 0
    assert client.post("/api/network/forward", json={"z": [0] * 11}).status_code == 422
    assert client.get("/api/comparison?baseline=wrong").status_code == 422
