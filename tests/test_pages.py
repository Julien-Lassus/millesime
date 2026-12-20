import pytest
from fastapi.testclient import TestClient

from millesime.etl.pipeline import run
from millesime.web.app import create_app
from millesime.web.routes_pages import (
    day_class,
    fr_date,
    fr_num,
    fr_signed,
    hero_sentences,
    stripe_class,
)
from tests.conftest import make_season, write_raw_json


@pytest.fixture
def client(settings):
    for app_id in ["test-nord", "test-sud"]:
        for year in range(1991, 2027):
            tmean = 24.0 if year == 2026 else 18 + (year % 5) * 0.5
            write_raw_json(settings.raw_dir, make_season(app_id, year, tmean=tmean))
    run(settings)
    with TestClient(create_app(settings)) as c:
        yield c


def test_accueil(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "la plus chaude depuis 1991 dans les 2 appellations" in r.text
    assert 'id="data-tapisserie"' in r.text
    assert 'id="carte-vignoble"' in r.text  # carte 3D
    assert "/static/vendor/maplibre-gl-5.24.1.js" in r.text  # servie localement, pas de CDN
    assert "Weather data by Open-Meteo.com" in r.text  # attribution CC BY obligatoire


def test_donnees_de_la_carte(client):
    """La carte anime chaque appellation de saison en saison : coordonnées, Huglin, écart, score."""
    store = client.app.state.store
    tap = store.tapestry()
    row = tap["appellations"][0]
    assert {"id", "nom", "lat", "lon", "z", "huglin", "score"} <= set(row)
    assert len(row["score"]) == len(tap["annees"]) == len(row["huglin"])
    # Rosaces : six mois par saison, écart en °C à la normale du mois
    assert len(row["mois"]) == len(tap["annees"]) and len(row["mois"][-1]) == 6
    # Nord → sud : la première appellation est la plus septentrionale
    assert tap["appellations"][0]["lat"] >= tap["appellations"][-1]["lat"]


def test_ressources_de_la_carte_servies(client):
    for path in (
        "/static/js/carte.js",
        "/static/vendor/maplibre-gl-5.24.1.js",
        "/static/vendor/maplibre-gl-5.24.1.css",
        "/static/vendor/france-metropole.json",
    ):
        assert client.get(path).status_code == 200, path


def test_fiche_appellation_et_choix_du_millesime(client):
    r = client.get("/appellation/test-sud?annee=2010")
    assert r.status_code == 200
    assert '<h1 class="fiche-title">Test Sud</h1>' in r.text
    assert '<option value="2010" selected>' in r.text
    # Une année inconnue retombe sur le dernier millésime au lieu d'une erreur
    assert '<option value="2026" selected>' in client.get("/appellation/test-sud?annee=1800").text


def test_calendrier_jour_par_jour(client):
    mois = client.app.state.store.calendar("test-sud", 2026)
    assert [m["mois"] for m in mois] == [4, 5, 6, 7, 8, 9]
    assert sum(len(m["jours"]) for m in mois) == 183
    assert not mois[0]["jours"][0]["canicule"]  # tmax constant à 25 °C dans les données
    assert "La saison 2026 jour par jour" in client.get("/appellation/test-sud").text


def test_classes_des_jours():
    assert day_class(0.4) == "d0"
    assert day_class(4) == "d2"
    assert day_class(-20) == "dm4"


def test_page_cave_et_bouton_d_ajout(client):
    r = client.get("/cave")
    assert r.status_code == 200
    assert "Ma cave en primeur" in r.text
    assert '<option value="test-nord">' in r.text
    assert "data-cave-add" in client.get("/appellation/test-sud").text
    assert client.get("/static/js/cave.js").status_code == 200


def test_page_methode(client):
    assert "Comment Millésime juge une saison" in client.get("/methode").text


def test_404_html_pour_les_pages(client):
    r = client.get("/appellation/inconnue")
    assert r.status_code == 404
    assert "text/html" in r.headers["content-type"]
    assert "Appellation inconnue" in r.text


def test_bandeau_copie_de_secours(settings):
    for year in range(2020, 2027):
        write_raw_json(settings.raw_dir, make_season("test-nord", year))
    run(settings, fetch_status="failed")
    with TestClient(create_app(settings)) as c:
        assert "copie de secours du dépôt" in c.get("/").text


def test_formats_francais():
    assert fr_num(2736.4) == "2 736"
    assert fr_num(15.55, 1) == "15,6"
    assert fr_num(-396) == "−396"
    assert fr_signed(12) == "+12" and fr_signed(-6) == "−6" and fr_signed(0) == "0"
    assert fr_date("2026-09-01") == "1er septembre 2026"
    assert fr_date("2026-12-17") == "17 décembre 2026"


def test_classes_de_couleur_divergentes():
    assert stripe_class(0.1) == "d0"
    assert stripe_class(1.3) == "d2"
    assert stripe_class(-9) == "dm4"
    assert stripe_class(None) == "d-na"


def test_phrases_du_titre():
    resume = {
        "n_appellations": 21,
        "n_records_chaleur": 18,
        "annee": 2026,
        "annee_min": 1950,
        "complete": True,
        "score_moyen": 48,
        "analogue_principal": 2003,
        "n_analogue_principal": 9,
    }
    first, second = hero_sentences(resume)
    assert first == "La saison 2026 est la plus chaude depuis 1950 dans 18 appellations sur 21."
    assert second == "Elle ressemble d'abord à 2003 (9 appellations sur 21)."


def test_compression_et_cache(client):
    r = client.get("/", headers={"Accept-Encoding": "gzip"})
    assert r.headers.get("content-encoding") == "gzip"
    assert (
        "immutable" in client.get("/static/vendor/maplibre-gl-5.24.1.css").headers["cache-control"]
    )
    assert "max-age=86400" in client.get("/static/css/millesime.css").headers["cache-control"]


def test_page_appellation_illustree(client):
    html = client.get("/appellation/test-sud").text
    assert 'class="etiquette"' in html and "du bourgeon à la vendange" in html
    images = ["grappe-noire", "grappe-blanche", "feuille", "sarment", "vignoble"]
    for nom in images + [f"stade-{m}" for m in range(4, 10)]:
        r = client.get(f"/static/img/{nom}.svg")
        assert r.status_code == 200 and "<svg" in r.text, nom
