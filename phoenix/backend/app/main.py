"""SAFIA Phoenix HTTP and WebSocket application."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from app.api.routes import api
from app.core.settings import frontend_path, presentation_path
from app.database.storage import Store
from app.repositories.scenarios import Scenarios
from app.services.jobs import Jobs
from app.services.simulations import Simulations


def create_app(database_url=None, frontend_dir=None):
    @asynccontextmanager
    async def lifespan(application):
        store = Store(database_url)
        store.initialize()
        application.state.store = store
        application.state.scenarios = Scenarios(store)
        application.state.jobs = Jobs(store)
        application.state.simulations = Simulations(store)
        try:
            yield
        finally:
            await application.state.simulations.close()
            await application.state.jobs.close()
            store.engine.dispose()

    application = FastAPI(
        title="SAFIA PHOENIX",
        version="1.0.0",
        lifespan=lifespan,
        description="Production scheduling and deterministic equipment-failure simulation.",
    )
    application.include_router(api)
    deck = presentation_path()
    if deck.is_dir():

        @application.get("/presentation", include_in_schema=False)
        def presentation():
            return RedirectResponse("/presentation/")

        application.mount(
            "/presentation", StaticFiles(directory=deck, html=True), name="presentation"
        )
    web = frontend_path(frontend_dir)
    if web.is_dir():
        application.mount("/", StaticFiles(directory=web, html=True), name="dashboard")
    return application


app = create_app()
