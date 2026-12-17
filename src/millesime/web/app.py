"""Application FastAPI : API JSON (/api, documentée sur /docs) et pages HTML.

Lancement : uvicorn --factory millesime.web.app:create_app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request

from millesime import __version__
from millesime.settings import Settings
from millesime.web.data import DataStore
from millesime.web.routes_api import router as api_router

WEB_DIR = Path(__file__).parent


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(name)s : %(message)s")

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.store = DataStore.load(settings)
        yield

    app = FastAPI(
        title="Millésime",
        version=__version__,
        description=(
            "Juger un millésime avant les critiques : indicateurs viticoles calculés à partir "
            "de la météo de chaque saison (Open-Meteo, réanalyse ERA5), comparés à la normale "
            "1991-2020 de l'appellation.\n\nWeather data by "
            "[Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0)."
        ),
        lifespan=lifespan,
    )

    @app.get("/health", tags=["Supervision"], summary="État de l'application")
    def health(request: Request) -> dict:
        """Utilisé par le HEALTHCHECK Docker et par deploy.sh pour savoir si l'app répond."""
        store: DataStore = request.app.state.store
        return {
            "status": "ok",
            "version": __version__,
            "source": store.status.get("source"),
            "derniere_saison": store.latest_year,
        }

    app.include_router(api_router)
    return app
