"""Bounded background processes for optimization and benchmark requests."""

import asyncio
import multiprocessing
from uuid import uuid4

from app.analytics.benchmark import benchmark
from app.domain.model import Config, Scenario, Snapshot
from app.optimization.base import solve


def execute(connection, kind, payload):
    try:
        if kind == "optimization":
            scenario = Scenario.model_validate(payload["scenario"])
            config = Config.model_validate(payload["configuration"])
            result = solve(
                Snapshot(
                    scenario=scenario.model_copy(
                        update={"events": (), "random_failures": None}
                    )
                ),
                config,
            ).model_dump(mode="json")
        else:
            result = benchmark(
                payload, on_record=lambda row: connection.send(("progress", row))
            )
        connection.send(("completed", result))
    except Exception as error:
        connection.send(("failed", f"{type(error).__name__}: {error}"))
    finally:
        connection.close()


class Jobs:
    def __init__(self, store):
        self.store = store
        self.limit = asyncio.Semaphore(2)
        self.tasks = {}
        self.context = multiprocessing.get_context("spawn")
        for kind in ("optimization", "benchmark"):
            for row in store.list(kind):
                if row["state"] in {"queued", "running"}:
                    store.put(
                        kind,
                        row["id"],
                        {
                            "state": "failed",
                            "input": row["input"],
                            **(
                                {"partial_runs": row["partial_runs"]}
                                if "partial_runs" in row
                                else {}
                            ),
                            "error": "The server restarted during this run.",
                        },
                    )

    def submit(self, kind, payload):
        key = uuid4().hex
        row = self.store.put(kind, key, {"state": "queued", "input": payload})
        self.tasks[key] = asyncio.create_task(self.run(kind, key, payload))
        self.tasks[key].add_done_callback(lambda _: self.tasks.pop(key, None))
        return row

    async def run(self, kind, key, payload):
        try:
            async with self.limit:
                receiver, sender = self.context.Pipe(duplex=False)
                process = self.context.Process(
                    target=execute, args=(sender, kind, payload), daemon=True
                )
                try:
                    process.start()
                    sender.close()
                    self.store.put(kind, key, {"state": "running", "input": payload})
                    partial = []
                    while True:
                        if receiver.poll():
                            status, result = await asyncio.to_thread(receiver.recv)
                            if status != "progress":
                                break
                            partial.append(result)
                            self.store.put(
                                kind,
                                key,
                                {
                                    "state": "running",
                                    "input": payload,
                                    "partial_runs": partial,
                                },
                            )
                        elif not process.is_alive():
                            status, result = (
                                "failed",
                                "Solver process exited before returning a result.",
                            )
                            break
                        else:
                            await asyncio.sleep(0.08)
                    self.store.put(
                        kind,
                        key,
                        {
                            "state": status,
                            "input": payload,
                            **({"partial_runs": partial} if partial else {}),
                            "result" if status == "completed" else "error": result,
                        },
                    )
                finally:
                    if process.pid is not None:
                        if process.is_alive():
                            process.terminate()
                        await asyncio.to_thread(process.join)
                    receiver.close()
                    sender.close()
        except asyncio.CancelledError:
            row = self.store.get(kind, key)
            self.store.put(
                kind,
                key,
                {
                    "state": "cancelled",
                    "input": payload,
                    **(
                        {"partial_runs": row["partial_runs"]}
                        if row and "partial_runs" in row
                        else {}
                    ),
                },
            )
            raise
        except Exception as error:
            self.store.put(
                kind,
                key,
                {
                    "state": "failed",
                    "input": payload,
                    "error": f"{type(error).__name__}: {error}",
                },
            )

    def cancel(self, kind, key):
        row = self.store.get(kind, key)
        if row is None:
            return None
        if key in self.tasks:
            self.tasks[key].cancel()
            return self.store.put(
                kind,
                key,
                {
                    **{
                        field: value
                        for field, value in row.items()
                        if field not in {"id", "version"}
                    },
                    "state": "cancelled",
                },
            )
        return row

    async def close(self):
        tasks = list(self.tasks.values())
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
