"""API JSON, documentée automatiquement par FastAPI sur /docs."""

from __future__ import annotations

import io
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from millesime.web.data import DataStore, NotFoundError

router = APIRouter(prefix="/api", tags=["API"])


def _store(request: Request) -> DataStore:
    return request.app.state.store


def _not_found(exc: NotFoundError) -> HTTPException:
    return HTTPException(status_code=404, detail=str(exc.args[0]))


@router.get("/statut", summary="Fraîcheur et provenance des données")
def statut(request: Request) -> dict:
    """Source des données (API Open-Meteo ou copie de secours), date de mise à jour."""
    return _store(request).status


@router.get("/appellations", summary="Liste des appellations suivies")
def appellations(request: Request) -> list[dict]:
    store = _store(request)
    return [store.appellation_meta(app_id) for app_id in store.appellation_ids()]


@router.get("/millesimes/{annee}", summary="Classement des appellations pour un millésime")
def millesime(request: Request, annee: int) -> dict:
    """Score, verdict et millésime voisin de chaque appellation, du meilleur au moins bon."""
    store = _store(request)
    try:
        return {"resume": store.summary(annee), "classement": store.ranking(annee)}
    except NotFoundError as exc:
        raise _not_found(exc) from exc


@router.get("/appellations/{app_id}", summary="Historique d'une appellation")
def appellation(request: Request, app_id: str) -> dict:
    """Métadonnées et écart de chaleur à la normale de chaque saison depuis 1950."""
    store = _store(request)
    try:
        return {"appellation": store.appellation_meta(app_id), "saisons": store.stripes(app_id)}
    except NotFoundError as exc:
        raise _not_found(exc) from exc


@router.get("/appellations/{app_id}/saisons/{annee}", summary="Fiche d'une saison")
def saison(request: Request, app_id: str, annee: int) -> dict:
    """Indicateurs comparés à la normale, détail du score et 3 millésimes voisins."""
    store = _store(request)
    try:
        return store.season(app_id, annee)
    except NotFoundError as exc:
        raise _not_found(exc) from exc


@router.get("/appellations/{app_id}/chaleur", summary="Chaleur cumulée au fil de la saison")
def chaleur(
    request: Request,
    app_id: str,
    annees: Annotated[list[int] | None, Query(description="Saisons à tracer")] = None,
) -> dict:
    store = _store(request)
    try:
        return store.heat_curves(app_id, annees or [store.latest_year])
    except NotFoundError as exc:
        raise _not_found(exc) from exc


@router.get("/appellations/{app_id}/cernes", summary="Écart de température, jour par jour")
def cernes(request: Request, app_id: str) -> dict:
    """183 écarts à la normale par saison, en dixièmes de degré (moyenne glissante sur 15 jours)."""
    store = _store(request)
    try:
        return store.rings(app_id)
    except NotFoundError as exc:
        raise _not_found(exc) from exc


@router.get("/vendanges", summary="Dates de vendange à Beaune depuis 1354")
def vendanges(request: Request) -> dict:
    """Premier jour des vendanges (jour de l'année), modèle et estimations après 2018.

    Source : Labbé et al. (2019), Climate of the Past, CC BY 4.0.
    """
    harvests = _store(request).harvests
    if harvests is None:
        raise HTTPException(status_code=404, detail="Dates de vendange indisponibles")
    return harvests


@router.get("/indicateurs.csv", summary="Télécharger tous les indicateurs (CSV)")
def indicateurs_csv(request: Request) -> StreamingResponse:
    buffer = io.StringIO()
    _store(request).indicators.to_csv(buffer, index=False)
    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="millesime-indicateurs.csv"'},
    )
