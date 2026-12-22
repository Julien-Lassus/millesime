"""Six siècles de vendanges : données versionnées, extraction, modèle, page et API."""

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from millesime.analytics.vendanges import ajuster, analyser, estimer, temperature_printemps
from millesime.etl.pipeline import run
from millesime.etl.vendanges import ORIGINE, PENTE, lire_supplement
from millesime.settings import Settings
from millesime.web.app import create_app
from millesime.web.routes_pages import jour_mois
from tests.conftest import make_season, write_raw_json


@pytest.fixture(scope="module")
def beaune() -> pd.DataFrame:
    """Le vrai fichier du dépôt (config/vendanges_beaune.csv)."""
    return pd.read_csv(Settings.from_env().harvests_file)


@pytest.fixture
def meteo() -> pd.DataFrame:
    """Météo synthétique de Meursault : un printemps plus ou moins chaud selon l'année."""
    saisons = [
        make_season("meursault", an, tmean=15 + (an % 7) * 0.5 + (4 if an == 2026 else 0))
        for an in range(1960, 2027)
    ]
    return pd.concat(saisons, ignore_index=True)


def test_la_serie_du_depot_redonne_les_valeurs_publiees(beaune):
    """Repères de l'article de Labbé et al. (2019) : résumé et figure 10."""
    serie = beaune.set_index("annee")["jour_annee"]
    assert (serie.index.min(), serie.index.max(), len(serie)) == (1354, 2018, 663)
    assert serie[2003] == 231 and serie[1556] == 236 and serie[1893] == 240
    assert jour_mois(round(serie.loc[:1987].mean())) == "28 septembre"
    assert jour_mois(round(serie.loc[1988:].mean())) == "15 septembre"


def test_lecture_du_supplement():
    def ligne(annee, jour):
        temperature = ORIGINE - PENTE * jour if jour else "NA"
        return "\t".join([str(annee), *["NA"] * 6, str(temperature), "NA"])

    texte = "\n".join(["YEAR\tParis", ligne(1459, 270), ligne(1460, None), ligne(2003, 231)])
    assert lire_supplement(texte) == {1459: 270, 2003: 231}
    with pytest.raises(ValueError, match="jour entier"):
        lire_supplement(ligne(1500, 250.4))
    with pytest.raises(ValueError, match="format"):
        lire_supplement("rien d'utile")


def test_regression_retrouve_une_relation_connue():
    annees = pd.Index(range(1950, 1990))
    temperature = pd.Series(np.linspace(13, 18, 40), index=annees)
    modele = ajuster(temperature, 400 - 9 * temperature)
    assert modele["pente"] == pytest.approx(-9) and modele["origine"] == pytest.approx(400)
    assert modele["erreur_moyenne"] == pytest.approx(0, abs=1e-6)
    assert ajuster(temperature.iloc[:10], 400 - 9 * temperature) is None  # trop peu d'années


def test_intervalle_plus_large_hors_du_domaine_appris(beaune, meteo):
    temperature = temperature_printemps(meteo)
    modele = ajuster(temperature, beaune.set_index("annee")["jour_annee"])
    dedans, dehors = estimer(modele, 16.0), estimer(modele, 25.0)
    assert not dedans["hors_domaine"] and dehors["hors_domaine"]
    assert dehors["haut"] - dehors["bas"] > dedans["haut"] - dedans["bas"]


def test_un_printemps_incomplet_ne_donne_pas_d_estimation(beaune, meteo):
    en_cours = meteo[~((meteo["date"].dt.year == 2026) & (meteo["date"].dt.month > 6))]
    assert analyser(beaune, meteo)["estimations"][-1]["annee"] == 2026
    assert analyser(beaune, en_cours)["estimations"][-1]["annee"] == 2025


def test_resume(beaune, meteo):
    resume = analyser(beaune, meteo)["resume"]
    assert resume["avance"] == 13
    assert resume["n_precoces"] == resume["n_precoces_anciennes"] + resume["n_precoces_recentes"]
    assert resume["n_precoces_recentes"] == 8  # comme dans l'article : 8 années sur 16
    assert analyser(beaune.iloc[:0], meteo) is None


@pytest.fixture
def client(settings, beaune, appellations):
    beaune.to_csv(settings.harvests_file, index=False)
    ligne = {"id": "meursault", "nom": "Meursault", "region": "Bourgogne", "commune": "Meursault"}
    ligne |= {"departement": "21", "lat": 46.98, "lon": 4.77}
    pd.concat([appellations, pd.DataFrame([ligne])]).to_csv(settings.appellations_file, index=False)
    for annee in range(1985, 2027):
        tmean = 16 + (annee % 5) * 0.5 + (4 if annee == 2026 else 0)
        write_raw_json(settings.raw_dir, make_season("meursault", annee, tmean=tmean))
    run(settings, fetch_status="skipped")
    with TestClient(create_app(settings)) as c:
        yield c


def test_page_vendanges(client):
    html = client.get("/vendanges").text
    assert "Six siècles de vendanges" in html and "13&nbsp;jours plus tôt" in html
    assert html.count("data-etape=") == 8
    assert "10.5194/cp-15-1485-2019" in html and "CC BY 4.0" in html  # source et licence
    assert "XVI<sup>e</sup>" in html  # le tableau, équivalent lisible de l'animation
    assert "/vendanges" in client.get("/").text
    assert 'id="data-vendanges"' in client.get("/").text


def test_api_vendanges(client):
    d = client.get("/api/vendanges").json()
    assert len(d["annees"]) == len(d["jours"]) == 663
    assert d["estimations"][-1]["annee"] == 2026


def test_sans_les_dates_le_site_tourne_quand_meme(settings):
    write_raw_json(settings.raw_dir, make_season("test-nord", 2026))
    run(settings)
    with TestClient(create_app(settings)) as c:
        assert c.get("/").status_code == 200
        assert c.get("/vendanges").status_code == 404
        assert c.get("/api/vendanges").status_code == 404


def test_cernes_du_cep(client):
    d = client.get("/api/appellations/meursault/cernes").json()
    assert d["annees"][0] == 1985 and d["annees"][-1] == 2026
    assert {len(e) for e in d["ecarts"]} == {183}
    assert d["ecarts"][0][0] == 0  # maximales constantes : aucun écart à la normale
    assert client.get("/api/appellations/inconnue/cernes").status_code == 404
    assert "data-cep" in client.get("/appellation/meursault").text


def test_skip_fetch_n_annonce_pas_une_panne(client):
    """Avec --skip-fetch, l'API n'a pas été appelée : aucun bandeau d'erreur."""
    assert client.get("/health").json()["source"] == "copie_du_depot"
    assert "n'a pas répondu" not in client.get("/").text
