"""Versioned REST and WebSocket endpoints."""

import asyncio
import csv
import io

from fastapi import (
    APIRouter,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
)
from fastapi.responses import Response

from app.analytics.data_quality import report as data_quality_report
from app.analytics.diagnostics import deadline_analysis
from app.core.settings import results_path
from app.digital_twin.graph import topology
from app.domain.model import ExternalEvent, Id, Job, Machine, Scenario, Worker
from app.economics.impact import sensitivity
from app.schemas.requests import (
    BenchmarkRequest,
    DataImport,
    ImpactRequest,
    RunRequest,
    ScenarioInput,
    SimulationRequest,
    Speed,
)

api = APIRouter(prefix="/api/v1")


def found(value):
    if value is None:
        raise HTTPException(404, "Record not found")
    return value


def choose(request, data):
    if data.scenario is not None:
        return data.scenario
    return found(
        request.app.state.scenarios.get(data.scenario_id, data.scenario_version)
    )


def export_rows(rows, filename):
    rows = list(rows)
    keys = list(dict.fromkeys(key for row in rows for key in row))
    content = io.StringIO()
    writer = csv.DictWriter(content, fieldnames=keys)
    if keys:
        writer.writeheader()
        writer.writerows(rows)
    return Response(
        content.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@api.get("/health")
def health():
    return {"status": "ok"}


@api.get("/scenarios")
def scenarios(request: Request):
    return request.app.state.scenarios.list()


@api.post("/scenarios", status_code=201)
def save_scenario(request: Request, data: ScenarioInput):
    try:
        return request.app.state.scenarios.save(data.scenario, data.id)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@api.post("/scenarios/import")
def check_scenario_import(data: DataImport):
    return data_quality_report(data.source, data.format)


@api.post("/scenarios/validate")
def validate_scenario(data: Scenario):
    return data


@api.get("/scenarios/{key}")
def scenario(request: Request, key: Id, version: int | None = Query(None, ge=1)):
    return found(request.app.state.scenarios.get(key, version))


@api.get("/scenarios/{key}/diagnostics")
def scenario_diagnostics(
    request: Request, key: Id, version: int | None = Query(None, ge=1)
):
    return deadline_analysis(
        scenario(request, key, version), worker_counterfactual=True
    )


@api.get("/simulations/{key}/diagnostics")
def simulation_diagnostics(request: Request, key: Id):
    stored = found(request.app.state.store.get("simulation", key))
    data = Scenario.model_validate(stored["configuration"]["scenario"])
    observed = stored["state"]["phoenix"]["completed"]
    from app.domain.model import Assignment

    return deadline_analysis(
        data, realized=tuple(Assignment.model_validate(row) for row in observed)
    )


@api.get("/scenarios/{key}/topology")
def scenario_graph(request: Request, key: Id, version: int | None = Query(None, ge=1)):
    return topology(scenario(request, key, version))


@api.get("/products")
def products(request: Request):
    return request.app.state.store.list("product")


@api.post("/products", status_code=201)
def save_product(request: Request, data: Job):
    return request.app.state.store.put(
        "product", data.id, {"record": data.model_dump(mode="json")}
    )


@api.get("/machines")
def machines(request: Request):
    return request.app.state.store.list("machine")


@api.post("/machines", status_code=201)
def save_machine(request: Request, data: Machine):
    return request.app.state.store.put(
        "machine", data.id, {"record": data.model_dump(mode="json")}
    )


@api.get("/workers")
def workers(request: Request):
    return request.app.state.store.list("worker")


@api.post("/workers", status_code=201)
def save_worker(request: Request, data: Worker):
    return request.app.state.store.put(
        "worker", data.id, {"record": data.model_dump(mode="json")}
    )


@api.post("/optimization/runs", status_code=202)
async def start_run(request: Request, data: RunRequest):
    chosen = choose(request, data)
    return request.app.state.jobs.submit(
        "optimization",
        {
            **data.model_dump(mode="json"),
            "scenario": chosen.model_dump(mode="json"),
        },
    )


@api.get("/optimization/runs")
def runs(request: Request):
    return request.app.state.store.list("optimization")


@api.get("/optimization/runs/{key}")
def run(request: Request, key: Id):
    return found(request.app.state.store.get("optimization", key))


@api.delete("/optimization/runs/{key}")
async def cancel_optimization(request: Request, key: Id):
    return found(request.app.state.jobs.cancel("optimization", key))


@api.post("/benchmarks", status_code=202)
async def start_benchmark(request: Request, data: BenchmarkRequest):
    return request.app.state.jobs.submit("benchmark", data.model_dump(mode="json"))


@api.get("/benchmarks")
def benchmarks(request: Request):
    return request.app.state.store.list("benchmark")


@api.get("/benchmarks/{key}")
def benchmark(request: Request, key: Id, format: str = "json"):
    row = found(request.app.state.store.get("benchmark", key))
    if format == "csv":
        return export_rows(found(row.get("result"))["runs"], f"benchmark-{key}.csv")
    return row


@api.delete("/benchmarks/{key}")
async def cancel_benchmark(request: Request, key: Id):
    return found(request.app.state.jobs.cancel("benchmark", key))


@api.post("/simulations", status_code=201)
async def create_simulation(request: Request, data: SimulationRequest):
    live = await request.app.state.simulations.create(choose(request, data), data)
    return live.latest


@api.get("/simulations/{key}/state")
def simulation_state(request: Request, key: Id):
    live = request.app.state.simulations.live.get(key)
    if live:
        return live.latest
    return {
        **found(request.app.state.store.get("simulation", key))["state"],
        "running": False,
    }


@api.get("/simulations/{key}/schedule")
def simulation_schedule(request: Request, key: Id):
    data = simulation_state(request, key)
    return {side: data[side]["plan"] for side in ("baseline", "phoenix")}


@api.get("/simulations/{key}/metrics")
def simulation_metrics(request: Request, key: Id):
    data = simulation_state(request, key)
    return {side: data[side]["actual"] for side in ("baseline", "phoenix")}


async def mutate(request, key, action, payload=None):
    live = found(request.app.state.simulations.live.get(key))
    return await live.mutate(action, payload)


@api.post("/simulations/{key}/start")
async def start_simulation(request: Request, key: Id):
    return await mutate(request, key, "start")


@api.post("/simulations/{key}/pause")
async def pause_simulation(request: Request, key: Id):
    return await mutate(request, key, "pause")


@api.post("/simulations/{key}/reset")
async def reset_simulation(request: Request, key: Id):
    return await mutate(request, key, "reset")


@api.post("/simulations/{key}/step")
async def step_simulation(request: Request, key: Id):
    return await mutate(request, key, "step")


@api.post("/simulations/{key}/speed")
async def speed_simulation(request: Request, key: Id, speed: Speed):
    return await mutate(request, key, "speed", speed.minutes)


@api.post("/simulations/{key}/events")
async def event_simulation(request: Request, key: Id, event: ExternalEvent):
    live = found(request.app.state.simulations.live.get(key))
    scenario = live.comparison.scenario
    items = {
        "WORKER_UNAVAILABLE": scenario.workers,
        "MATERIAL_UNAVAILABLE": scenario.materials,
    }.get(event.type, scenario.machines)
    if event.resource not in {item.id for item in items}:
        raise HTTPException(422, "Unknown resource")
    try:
        return await live.mutate("event", event)
    except ValueError as error:
        raise HTTPException(409, str(error)) from error


@api.websocket("/ws/simulations/{key}")
async def live_updates(socket: WebSocket, key: str):
    live = socket.app.state.simulations.live.get(key)
    if live is None:
        await socket.close(code=4404)
        return
    await socket.accept()

    async def send_updates():
        last = -1
        while True:
            async with live.changed:
                await live.changed.wait_for(lambda: live.latest["revision"] > last)
                latest = live.latest
                last = latest["revision"]
            await socket.send_json(latest)

    async def read_until_close():
        while True:
            await socket.receive_text()

    workers = [
        asyncio.create_task(send_updates()),
        asyncio.create_task(read_until_close()),
    ]
    try:
        await asyncio.wait(workers, return_when=asyncio.FIRST_COMPLETED)
    except (WebSocketDisconnect, RuntimeError, OSError):
        pass
    finally:
        for worker in workers:
            worker.cancel()
        await asyncio.gather(*workers, return_exceptions=True)


@api.post("/simulations/{key}/report", status_code=201)
async def create_report(request: Request, key: Id):
    live = found(request.app.state.simulations.live.get(key))
    async with live.lock:
        return await live.save_report()


@api.get("/research/scaling")
def research_scaling():
    source = results_path() / "scaling_results.csv"
    if not source.is_file():
        raise HTTPException(
            404, "Run the V0.4 scientific study to generate the scaling results."
        )
    numbers = {
        "scenario_size",
        "model_build_ms",
        "solver_ms",
        "validation_ms",
        "request_ms",
        "peak_process_rss_mib",
        "variables",
        "constraints",
        "gap",
        "plan_rate",
        "solver_feasibility_rate",
    }
    with source.open(encoding="utf-8", newline="") as stream:
        return [
            {
                **{key: row.get(key) for key in ("algorithm", "variant", "status")},
                **{key: float(row[key]) if row.get(key) else None for key in numbers},
            }
            for row in csv.DictReader(stream)
        ]


@api.get("/reports")
def reports(request: Request):
    return request.app.state.store.list("report")


@api.get("/reports/{key}")
def report(request: Request, key: Id, format: str = "json"):
    data = found(request.app.state.store.get("report", key))
    if format == "csv":
        rows = [
            {"side": side, **data["state"][side]["actual"]}
            for side in ("baseline", "phoenix")
        ]
        return export_rows(rows, f"report-{key}.csv")
    return data


@api.post("/economics")
def economics(request: Request, data: ImpactRequest):
    state = report(request, data.report_id)["state"]
    return {
        "synthetic": state["synthetic"],
        "assumptions": data.assumptions,
        **sensitivity(
            state["baseline"]["actual"]["economic_loss"],
            state["phoenix"]["actual"]["economic_loss"],
            data.assumptions,
            state["baseline"]["actual"].get("idle_machine_minutes", 0)
            - state["phoenix"]["actual"].get("idle_machine_minutes", 0),
            state["baseline"]["actual"].get("unfulfilled", 0)
            - state["phoenix"]["actual"].get("unfulfilled", 0),
        ),
    }


@api.post("/math/queue")
def math_queue(order: tuple[str, str, str]):
    jobs = {"A": (20, 30, 5), "B": (15, 40, 2), "C": (10, 45, 1)}
    if set(order) != jobs.keys():
        raise HTTPException(422, "Provide A, B and C exactly once")
    elapsed = 0
    rows = []
    for item in order:
        duration, deadline, priority = jobs[item]
        end = elapsed + duration
        rows.append(
            {
                "job": item,
                "start": elapsed,
                "end": end,
                "deadline": deadline,
                "loss": priority * max(0, end - deadline),
            }
        )
        elapsed = end
    return {"rows": rows, "loss": sum(row["loss"] for row in rows)}
