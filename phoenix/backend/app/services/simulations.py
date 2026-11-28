"""Live simulations with serialized clock and event controls."""

import asyncio
from uuid import uuid4

from fastapi.encoders import jsonable_encoder

from app.digital_twin.graph import topology
from app.simulation.engine import Comparison


class Live:
    def __init__(self, key, comparison, store, configuration):
        self.id = key
        self.report_id = uuid4().hex
        self.comparison = comparison
        self.store = store
        self.configuration = configuration
        self.interventions = []
        self.lock = asyncio.Lock()
        self.changed = asyncio.Condition()
        self.revision = 0
        self.task = None
        self.graph = topology(comparison.scenario)
        self.latest = self.serialize()

    def serialize(self):
        return jsonable_encoder(
            {
                "id": self.id,
                "revision": self.revision,
                **self.comparison.state(),
                "synthetic": self.comparison.scenario.synthetic,
                "topology": self.graph,
            }
        )

    async def publish(self):
        self.revision += 1
        self.latest = await asyncio.to_thread(self.serialize)
        await asyncio.to_thread(
            self.store.put,
            "simulation",
            self.id,
            {"configuration": self.configuration, "state": self.latest},
        )
        if self.latest["time"] >= self.latest["horizon"]:
            await self.save_report()
        async with self.changed:
            self.changed.notify_all()

    async def save_report(self):
        payload = {
            "state": self.latest,
            "configuration": {
                **self.configuration,
                "interventions": self.interventions.copy(),
            },
            "events": jsonable_encoder(
                {
                    "baseline": self.comparison.baseline.log,
                    "phoenix": self.comparison.phoenix.log,
                }
            ),
        }
        return await asyncio.to_thread(
            self.store.put, "report", self.report_id, payload
        )

    async def clock(self):
        while True:
            await asyncio.sleep(0.40)
            async with self.lock:
                if not self.comparison.running:
                    return
                await asyncio.to_thread(self.comparison.advance, self.comparison.speed)
                await self.publish()

    async def mutate(self, action, payload=None):
        async with self.lock:
            if action == "start":
                if self.comparison.phoenix.now < self.comparison.phoenix.horizon:
                    self.comparison.running = True
                    if self.task is None or self.task.done():
                        self.task = asyncio.create_task(self.clock())
            elif action == "pause":
                self.comparison.running = False
            elif action == "reset":
                await asyncio.to_thread(self.comparison.reset)
                self.report_id = uuid4().hex
                self.interventions.clear()
            elif action == "step":
                await asyncio.to_thread(self.comparison.advance)
            elif action == "speed":
                self.comparison.speed = payload
            elif action == "event":
                now = self.comparison.phoenix.now
                horizon = self.comparison.phoenix.horizon
                if now >= horizon or payload.time >= horizon:
                    raise ValueError("Event time must be before the end of the shift.")
                if payload.time > now:
                    for factory in self.comparison.factories():
                        factory.enqueue(payload)
                else:
                    await asyncio.to_thread(self.comparison.inject, payload)
                self.interventions.append(
                    {"submitted_at": now, **payload.model_dump(mode="json")}
                )
            await self.publish()
            return self.latest

    async def close(self):
        if self.task:
            self.task.cancel()
            await asyncio.gather(self.task, return_exceptions=True)


class Simulations:
    def __init__(self, store):
        self.store = store
        self.live = {}

    async def create(self, scenario, data):
        key = uuid4().hex
        comparison = await asyncio.to_thread(
            Comparison,
            scenario,
            data.baseline,
            data.phoenix,
            adaptive=data.adaptive_baseline,
        )
        configuration = {
            **data.model_dump(mode="json"),
            "scenario": scenario.model_dump(mode="json"),
        }
        live = Live(key, comparison, self.store, configuration)
        self.live[key] = live
        await live.publish()
        return live

    async def close(self):
        await asyncio.gather(
            *(live.close() for live in self.live.values()), return_exceptions=True
        )
