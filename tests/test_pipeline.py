import json

import pandas as pd

from millesime.etl.extract import load_raw, merge_sources, read_raw_season
from millesime.etl.pipeline import run, update_snapshot
from tests.conftest import make_season, write_raw_json


def test_lecture_json_open_meteo(settings):
    path = write_raw_json(settings.raw_dir, make_season("test-nord", 2020))
    df = read_raw_season(path)
    assert list(df.columns) == ["date", "tmax", "tmin", "tmean", "pluie", "et0"]
    assert len(df) == 183


def test_fichier_brut_corrompu_ignore(settings):
    write_raw_json(settings.raw_dir, make_season("test-nord", 2020))
    bad = settings.raw_dir / "test-nord" / "2021.json"
    bad.write_text("{pas du json")
    raw = load_raw(settings.raw_dir, ["test-nord"])
    assert raw["date"].dt.year.unique().tolist() == [2020]


def test_donnees_fraiches_prioritaires_sur_la_copie():
    snapshot = make_season("a", 2026, end="2026-06-30", tmax=20.0)  # copie ancienne, partielle
    fresh = make_season("a", 2026, tmax=30.0)  # saison complète récupérée depuis l'API
    other = make_season("a", 2025, tmax=22.0)  # saison absente des données fraîches
    merged = merge_sources(pd.concat([snapshot, other]), fresh)
    m2026 = merged[merged["date"].dt.year == 2026]
    assert len(m2026) == 183
    assert (m2026["tmax"] == 30.0).all()
    assert (merged[merged["date"].dt.year == 2025]["tmax"] == 22.0).all()


def test_pipeline_de_bout_en_bout(settings):
    for app in ["test-nord", "test-sud"]:
        for year in range(2015, 2027):
            write_raw_json(settings.raw_dir, make_season(app, year, tmean=18 + (year % 4)))

    status = run(settings, fetch_status="ok")

    ind = pd.read_csv(settings.indicators_file)
    assert len(ind) == 2 * 12
    assert {"score", "verdict", "z_huglin", "c_chaleur"} <= set(ind.columns)
    assert status["derniere_saison"] == 2026
    assert status["source"] == "api"
    assert json.loads(settings.status_file.read_text())["n_appellations"] == 2


def test_pipeline_sur_copie_de_secours_si_api_indisponible(settings):
    for year in range(2020, 2026):
        write_raw_json(settings.raw_dir, make_season("test-nord", year))
    update_snapshot(settings)
    # Simule un nouveau clone : plus de données brutes, l'API n'a pas répondu
    for path in settings.raw_dir.rglob("*.json"):
        path.unlink()

    status = run(settings, fetch_status="failed")
    assert status["source"] == "copie_de_secours"
    assert len(pd.read_csv(settings.indicators_file)) == 6
