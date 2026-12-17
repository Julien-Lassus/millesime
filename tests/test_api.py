import os

import pytest
from fastapi.testclient import TestClient

from millesime.etl.pipeline import run
from millesime.web.app import create_app
from tests.conftest import make_season, write_raw_json


@pytest.fixture
def client(settings):
    for app_id in ["test-nord", "test-sud"]:
        for year in range(1991, 2027):
            # 2026 très chaude, sinon une légère variabilité d'une année à l'autre
            tmean = 24.0 if year == 2026 else 18 + (year % 5) * 0.5
            write_raw_json(settings.raw_dir, make_season(app_id, year, tmean=tmean))
    run(settings)
    with TestClient(create_app(settings)) as c:
        yield c


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert r.json()["derniere_saison"] == 2026


def test_documentation_openapi(client):
    assert client.get("/docs").status_code == 200
    assert "/api/millesimes/{annee}" in client.get("/openapi.json").json()["paths"]


def test_classement_millesime(client):
    body = client.get("/api/millesimes/2026").json()
    assert len(body["classement"]) == 2
    scores = [row["score"] for row in body["classement"]]
    assert scores == sorted(scores, reverse=True)
    assert body["resume"]["n_records_chaleur"] == 2  # 2026 est la plus chaude partout


def test_fiche_saison(client):
    body = client.get("/api/appellations/test-sud/saisons/2026").json()
    assert body["appellation"]["nom"] == "Test Sud"
    assert len(body["indicateurs"]) == 7
    assert len(body["voisins"]) == 3
    assert 2026 not in [v["annee"] for v in body["voisins"]]


def test_historique_et_courbes(client):
    hist = client.get("/api/appellations/test-nord").json()
    assert [s["annee"] for s in hist["saisons"]] == list(range(1991, 2027))
    curves = client.get("/api/appellations/test-nord/chaleur?annees=2026&annees=2003").json()
    assert set(curves["courbes"]) == {"2026", "2003"}
    assert curves["normale"]["n_saisons"] == 30


def test_erreurs_404(client):
    assert client.get("/api/appellations/inconnue").status_code == 404
    assert client.get("/api/appellations/test-sud/saisons/1800").status_code == 404
    assert client.get("/api/millesimes/1800").status_code == 404


def test_export_csv(client):
    r = client.get("/api/indicateurs.csv")
    assert r.status_code == 200
    assert r.text.startswith("appellation,annee")


def test_demarrage_sans_donnees_transformees(settings):
    """Premier lancement : pas de data/processed, l'app relance le pipeline seule."""
    for year in range(2020, 2027):
        write_raw_json(settings.raw_dir, make_season("test-nord", year))
    with TestClient(create_app(settings)) as c:
        assert c.get("/health").json()["status"] == "ok"


def test_rechargement_apres_mise_a_jour_en_arriere_plan(settings):
    """Démarrage sur la copie (statut « en cours »), puis la mise à jour aboutit."""
    for year in range(2015, 2026):
        write_raw_json(settings.raw_dir, make_season("test-nord", year))
    run(settings, fetch_status="pending")
    with TestClient(create_app(settings)) as c:
        assert c.get("/health").json()["source"] == "mise_a_jour_en_cours"
        assert "en cours de mise à jour" in c.get("/").text

        # La mise à jour en arrière-plan ajoute la saison 2026 et réécrit les fichiers
        write_raw_json(settings.raw_dir, make_season("test-nord", 2026, tmean=23))
        status = run(settings, fetch_status="ok")
        assert status["derniere_saison"] == 2026

        os.utime(settings.status_file, (1, 1))  # garantit un mtime différent en test rapide
        health = c.get("/health").json()
        assert health["source"] == "api"
        assert health["derniere_saison"] == 2026
