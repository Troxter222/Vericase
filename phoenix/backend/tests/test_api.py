from time import monotonic, sleep

from fastapi.testclient import TestClient

from app.domain.model import Job, Machine, Mode, Operation, Scenario
from app.main import create_app


def scenario():
    return Scenario(
        name="User bakery",
        horizon=24,
        machines=(Machine(id="M", name="Mixer"),),
        jobs=(
            Job(
                id="A",
                product="A",
                name="A",
                deadline=12,
                operations=(
                    Operation(
                        id="mix", name="Mix", modes=(Mode(machine="M", duration=8),)
                    ),
                ),
            ),
        ),
    ).model_dump(mode="json")


def poll(client, path):
    deadline = monotonic() + 12
    while monotonic() < deadline:
        data = client.get(path).json()
        if data["state"] not in {"queued", "running"}:
            return data
        sleep(0.07)
    raise AssertionError(data)


def test_versioned_scenarios_and_background_optimizer(tmp_path):
    url = "sqlite:///" + str(tmp_path / "scenario.db")
    with TestClient(create_app(url)) as client:
        assert client.get("/api/v1/health").json() == {"status": "ok"}
        x = client.post("/api/v1/scenarios", json={"scenario": scenario()}).json()
        newer = {**x["scenario"], "name": "Version 2"}
        y = client.post(
            "/api/v1/scenarios", json={"id": x["id"], "scenario": newer}
        ).json()
        assert y["version"] == 2
        session = client.post(
            "/api/v1/optimization/runs",
            json={
                "scenario_id": x["id"],
                "scenario_version": 1,
                "configuration": {"objective": "makespan"},
            },
        )
        assert session.status_code == 202
        result = poll(client, "/api/v1/optimization/runs/" + session.json()["id"])
        assert result["state"] == "completed", result
        assert result["result"]["status"] == "OPTIMAL"
        assert result["result"]["objective_value"] == 8
        assert result["input"]["scenario"]["name"] == "User bakery"
    with TestClient(create_app(url)) as client:
        assert (
            client.get("/api/v1/scenarios/" + x["id"] + "?version=1").json()["name"]
            == "User bakery"
        )
        assert client.get("/api/v1/scenarios/" + x["id"]).json()["name"] == "Version 2"


def test_websocket_failure_recovery_and_export(tmp_path):
    with TestClient(create_app("sqlite:///" + str(tmp_path / "live.db"))) as client:
        data = client.post("/api/v1/simulations", json={"scenario": scenario()}).json()
        key = data["id"]
        path = f"/api/v1/simulations/{key}"
        with client.websocket_connect(f"/api/v1/ws/simulations/{key}") as stream:
            assert stream.receive_json()["time"] == 0
            payload = {
                "time": 0,
                "type": "MACHINE_FAILURE",
                "resource": "M",
                "duration": 4,
                "estimate": 2,
                "policy": "resume",
            }
            assert client.post(path + "/events", json=payload).status_code == 200
            after = stream.receive_json()
            assert after["revision"] > data["revision"]
            for side in ("baseline", "phoenix"):
                assert after[side]["equipment"][0]["status"] == "FAILED"
                assert after[side]["aborted"][0]["stop"] == 0
        while data["time"] < 24:
            data = client.post(path + "/step").json()
        assert data["phoenix"]["actual"]["completed_quantity"] == 1
        report = client.get("/api/v1/reports").json()[0]
        assert client.get(
            "/api/v1/reports/" + report["id"] + "?format=csv"
        ).text.startswith("side,")
        assert client.post(
            "/api/v1/economics", json={"report_id": report["id"]}
        ).json()["synthetic"]
        assert (
            client.post("/api/v1/math/queue", json=["C", "B", "A"]).json()["loss"] == 75
        )
        assert (
            client.post("/api/v1/math/queue", json=["A", "B", "C"]).json()["loss"] == 0
        )


def test_background_benchmark_csv_and_cancellation(tmp_path):
    with TestClient(create_app("sqlite:///" + str(tmp_path / "bench.db"))) as client:
        path = "/api/v1/benchmarks"
        response = client.post(
            path, json={"size": 1, "seeds": [2], "algorithms": ["fifo", "cp_sat"]}
        )
        assert response.status_code == 202
        run_path = path + "/" + response.json()["id"]
        completed = poll(client, run_path)
        assert completed["state"] == "completed", completed
        assert completed["result"]["synthetic"]
        assert len(completed["result"]["runs"]) == 3
        assert "algorithm" in client.get(run_path + "?format=csv").text.splitlines()[0]

        in_progress = client.post(
            path,
            json={
                "size": 100,
                "seeds": list(range(30)),
                "algorithms": ["cp_sat"],
                "time_limit": 3,
            },
        ).json()
        ongoing = path + "/" + in_progress["id"]
        assert client.delete(ongoing).json()["state"] == "cancelled"
        assert poll(client, ongoing)["state"] == "cancelled"
