import asyncio
import contextlib
import json
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from secrets import choice
from uuid import uuid4

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, FiniteFloat

from .analytical_network import SANN
from .model_explainability import describe
from .physics import ACTIONS, AMBIENT, NON_FAILING, SCENARIOS, nominal
from .physics_features import FEATURES
from .profiles import FACTORY
from .simulation import Fleet, compare

ROOT = Path(__file__).resolve().parents[2]
MODEL = SANN()
fleet = Fleet(MODEL)
session_id = str(uuid4())
paused = False
speed = 1
database = None


async def simulate():
    while True:
        await asyncio.sleep(.65)
        if paused:
            continue
        for _ in range(speed):
            for event in fleet.step():
                database.execute("INSERT INTO events VALUES (?, ?, ?)", (session_id, event["time"], json.dumps(event, ensure_ascii=False)))
        database.commit()


@asynccontextmanager
async def lifespan(_app):
    global database
    database = sqlite3.connect(ROOT / "sentinel.sqlite3")
    database.execute("CREATE TABLE IF NOT EXISTS events (run TEXT, sim_time REAL, event TEXT)")
    task = asyncio.create_task(simulate())
    try:
        yield
    finally:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
        database.close()


app = FastAPI(title="SAFIA SENTINEL", version=MODEL.version, lifespan=lifespan, docs_url=None, redoc_url=None)


def snapshot():
    return {**fleet.snapshot(), "paused": paused, "speed": speed, "run": session_id}


def machine(identifier):
    if identifier not in fleet.units:
        raise HTTPException(404, "Неизвестное устройство")
    return fleet.units[identifier]


class Fault(BaseModel):
    scenario: str | None = None
    intensity: float = Field(default=1, ge=.2, le=2.5)
    delay: float = Field(default=0, ge=0, le=120)


class Control(BaseModel):
    paused: bool | None = None
    speed: int | None = Field(default=None, ge=1, le=5)
    reset: bool = False


class Load(BaseModel):
    load: float = Field(ge=.2, le=1.)


class Service(BaseModel):
    action: str


class Inputs(BaseModel):
    z: list[FiniteFloat] = Field(min_length=len(FEATURES), max_length=len(FEATURES))


@app.get("/api/config")
def config():
    profiles = []
    for profile in FACTORY:
        load_limits = (.2, 1.)
        points = [nominal(profile, load) for load in load_limits]
        profiles.append({
            **profile.public(),
            "operating_range": {
                "load": load_limits,
                "temperature": [AMBIENT + point[0] / profile.cooling for point in points],
                "current": [point[1] for point in points],
                "shaft_frequency_hz": sorted(point[2] / 60 for point in points),
            },
            "characteristic_orders": [1, 2, 3.25],
            "supported_scenarios": tuple(SCENARIOS),
        })
    return {"profiles": profiles, "scenarios": SCENARIOS, "actions": ACTIONS, "network": describe(MODEL)}


@app.get("/api/status")
async def status():
    return snapshot()


@app.get("/api/equipment/{identifier}/history")
async def history(identifier: str):
    return {"run": session_id, "samples": list(machine(identifier).history)}


@app.get("/api/journal")
async def journal():
    return [{"run": row[0], **json.loads(row[1])} for row in database.execute(
        "SELECT run, event FROM events ORDER BY rowid DESC LIMIT 200")]


@app.post("/api/equipment/{identifier}/fault")
async def fault(identifier: str, data: Fault):
    unit = machine(identifier)
    if data.scenario is not None and data.scenario not in SCENARIOS:
        raise HTTPException(422, "Неизвестный сценарий")
    if unit.machine.failed or unit.machine.maintenance_until:
        raise HTTPException(409, "Дождитесь завершения обслуживания")
    scenario = data.scenario if data.scenario is not None else choice(tuple(SCENARIOS.keys() - NON_FAILING))
    fleet.inject(identifier, scenario, data.intensity, data.delay)
    return {"accepted": True}


@app.post("/api/equipment/{identifier}/load")
async def load(identifier: str, data: Load):
    machine(identifier).machine.load = data.load
    return {"accepted": True}


@app.post("/api/equipment/{identifier}/service")
async def service(identifier: str, data: Service):
    machine(identifier)
    if data.action not in ACTIONS:
        raise HTTPException(422, "Неизвестное действие")
    if not fleet.service(identifier, data.action):
        raise HTTPException(409, "Обслуживание уже запущено")
    return {"accepted": True, "duration": ACTIONS[data.action][1], "cost": ACTIONS[data.action][2]}


@app.post("/api/control")
async def control(data: Control):
    global fleet, paused, speed, session_id
    if data.reset:
        fleet = Fleet(MODEL)
        session_id = str(uuid4())
        paused, speed = False, 1
    if data.paused is not None:
        paused = data.paused
    if data.speed is not None:
        speed = data.speed
    return snapshot()


@app.post("/api/network/forward")
def forward(data: Inputs):
    return MODEL.explain([max(-18, min(18, value)) for value in data.z])


@app.get("/api/experiments")
def experiments():
    path = ROOT / "results" / "experiments.json"
    if not path.is_file():
        raise HTTPException(404, "Сначала выполните эксперимент")
    return FileResponse(path)


@app.get("/api/comparison")
def comparison(scenario: str = "bearing", baseline: str = "reactive", identifier: str = "MX-02"):
    if scenario not in SCENARIOS or baseline not in {"reactive", "threshold"} or identifier not in fleet.units:
        raise HTTPException(422, "Недопустимый сценарий сравнения")
    return compare(MODEL, scenario, baseline, identifier=identifier)


@app.websocket("/ws")
async def ws(socket: WebSocket):
    await socket.accept()
    try:
        while True:
            await socket.send_json(snapshot())
            await asyncio.sleep(.66)
    except (WebSocketDisconnect, RuntimeError):
        return


DIST = ROOT / "frontend" / "dist"
if DIST.is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/docs", include_in_schema=False)
    def local_docs():
        return get_swagger_ui_html(openapi_url="/openapi.json", title="SENTINEL API",
                                   swagger_js_url="/vendor/swagger-ui-bundle.js",
                                   swagger_css_url="/vendor/swagger-ui.css",
                                   swagger_favicon_url="/sentinel.svg",
                                   swagger_ui_parameters={"validatorUrl": None})

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Маршрут API не найден")
        target = (DIST / path).resolve()
        return FileResponse(target if target.is_relative_to(DIST) and target.is_file() else DIST / "index.html")
