"""Application FastAPI : API JSON (/api, documentée sur /docs) et pages HTML.

Lancement : uvicorn --factory millesime.web.app:create_app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exception_handlers import http_exception_handler
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from millesime import __version__
from millesime.settings import Settings
from millesime.web.data import DataStore
from millesime.web.routes_api import router as api_router
from millesime.web.routes_pages import router as pages_router
from millesime.web.routes_pages import templates

WEB_DIR = Path(__file__).parent
logger = logging.getLogger("millesime.web")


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

    @app.exception_handler(StarletteHTTPException)
    async def not_found(request: Request, exc: StarletteHTTPException):
        # 404 lisible pour les pages, JSON pour l'API
        if exc.status_code != 404 or request.url.path.startswith(("/api", "/docs", "/static")):
            return await http_exception_handler(request, exc)
        store: DataStore = request.app.state.store
        message = exc.detail if exc.detail != "Not Found" else "Vérifiez l'adresse de la page."
        ctx = {
            "request": request,
            "statut": store.status,
            "latest_year": store.latest_year,
            "message": message,
        }
        return templates.TemplateResponse(request, "404.html", ctx, status_code=404)

    @app.middleware("http")
    async def reload_data(request: Request, call_next):
        # La mise à jour depuis l'API tourne en arrière-plan après le démarrage :
        # dès qu'elle a écrit de nouvelles données, on les recharge (lecture d'un mtime).
        store: DataStore = app.state.store
        if store.is_stale(settings):
            try:
                app.state.store = DataStore.load(settings)
                logger.info(
                    "Données rechargées (source : %s)", app.state.store.status.get("source")
                )
            except Exception:  # données en cours d'écriture : on garde les précédentes
                logger.exception(
                    "Rechargement des données impossible, anciennes données conservées"
                )
        return await call_next(request)

    @app.middleware("http")
    async def cache_static(request: Request, call_next):
        # Bibliothèques versionnées dans leur nom : cache long ; CSS/JS du site : un jour
        # (leur URL change avec leur contenu : ?v=<empreinte>).
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/static/vendor/"):
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        elif path.startswith("/static/"):
            response.headers["Cache-Control"] = "public, max-age=86400"
        return response

    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.mount("/static", StaticFiles(directory=WEB_DIR / "static"), name="static")
    app.include_router(api_router)
    app.include_router(pages_router)
    return app
