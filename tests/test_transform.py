import math

import numpy as np
import pandas as pd
import pytest

from millesime.etl.transform import (
    INDICATEURS,
    SEASON_DAYS,
    add_anomalies,
    compute_indicators,
    cumulative_heat,
    huglin_coefficient,
)
from tests.conftest import make_season


def test_huglin_coefficient_bornes():
    assert huglin_coefficient(40.0) == pytest.approx(1.02)
    assert huglin_coefficient(45.0) == pytest.approx(1.04)
    assert huglin_coefficient(50.0) == pytest.approx(1.06)
    assert huglin_coefficient(30.0) == pytest.approx(1.02)  # borné
    assert huglin_coefficient(60.0) == pytest.approx(1.06)


def test_huglin_saison_constante(appellations):
    # ((20-10) + (25-10)) / 2 = 12,5 °C·j par jour, sur 183 jours, à 45° N (k = 1,04)
    daily = make_season("test-sud", 2020, tmean=20, tmax=25)
    ind = compute_indicators(daily, appellations)
    row = ind.iloc[0]
    assert row["n_jours"] == SEASON_DAYS
    assert bool(row["complete"])
    assert row["huglin"] == pytest.approx(12.5 * SEASON_DAYS * 1.04)


def test_huglin_ignore_les_jours_froids(appellations):
    # Une journée sous 10 °C ne retire pas de chaleur : contribution bornée à 0
    daily = make_season("test-sud", 2020, tmean=2, tmax=5)
    ind = compute_indicators(daily, appellations)
    assert ind.iloc[0]["huglin"] == 0


def test_canicule_gel_pluie_et_bilan(appellations):
    daily = make_season("test-sud", 2020, pluie=1.0, et0=3.0, tmin=12.0)
    month = daily["date"].dt.month
    daily.loc[daily.index[100:104], "tmax"] = 36.0  # 4 jours de canicule
    daily.loc[daily.index[:3], "tmin"] = -1.0  # 3 jours de gel début avril
    daily.loc[month == 9, "pluie"] = 2.0  # septembre pluvieux
    daily.loc[month == 9, "tmin"] = 9.0

    row = compute_indicators(daily, appellations).iloc[0]
    assert row["jours_chauds"] == 4
    assert row["jours_gel"] == 3
    assert row["pluie_vendanges"] == pytest.approx(2.0 * 30)
    assert row["pluie_saison"] == pytest.approx(153 * 1.0 + 30 * 2.0)
    assert row["bilan_hydrique"] == pytest.approx(92 * (1.0 - 3.0))  # juin + juillet + août
    assert row["nuits_fraiches"] == pytest.approx(9.0)


def test_gel_hors_printemps_non_compte(appellations):
    daily = make_season("test-sud", 2020)
    daily.loc[daily["date"].dt.month == 9, "tmin"] = -2.0
    assert compute_indicators(daily, appellations).iloc[0]["jours_gel"] == 0


def test_saison_en_cours_incomplete(appellations):
    daily = make_season("test-sud", 2026, end="2026-07-15")
    row = compute_indicators(daily, appellations).iloc[0]
    assert not bool(row["complete"])
    assert math.isnan(row["pluie_vendanges"])  # septembre pas encore arrivé
    assert math.isnan(row["nuits_fraiches"])
    assert not math.isnan(row["bilan_hydrique"])  # juin-juillet déjà couverts


def _indicators_for_years(appellations, years, hot_year=None):
    frames = []
    for i, y in enumerate(years):
        tmean = 20 + 0.1 * (i % 5)  # un peu de variabilité pour avoir un écart-type non nul
        if y == hot_year:
            tmean = 24
        frames.append(make_season("test-sud", y, tmean=tmean))
    return compute_indicators(pd.concat(frames), appellations)


def test_anomalies_sur_periode_de_reference(appellations):
    ind = _indicators_for_years(appellations, range(1991, 2027), hot_year=2026)
    out = add_anomalies(ind, 1991, 2020)
    ref = out[out["annee"].between(1991, 2020)]
    assert out["n_saisons_reference"].iloc[0] == 30
    assert ref["z_huglin"].mean() == pytest.approx(0.0, abs=1e-9)
    assert out.loc[out["annee"] == 2026, "z_huglin"].iloc[0] > 5


def test_anomalies_repli_si_historique_court(appellations):
    # Seulement 2021-2026 : aucune saison dans 1991-2020 → normale sur toutes les saisons
    ind = _indicators_for_years(appellations, range(2021, 2027))
    out = add_anomalies(ind, 1991, 2020)
    assert out["normale_huglin"].notna().all()
    assert np.isfinite(out["z_huglin"]).all()


def test_chaleur_cumulee_croissante(appellations):
    daily = make_season("test-sud", 2020)
    cum = cumulative_heat(daily, "test-sud", lat=45.0)
    assert cum["jour"].iloc[0] == 1
    assert cum["jour"].iloc[-1] == SEASON_DAYS
    assert cum["huglin_cumule"].is_monotonic_increasing
    assert cum["huglin_cumule"].iloc[-1] == pytest.approx(12.5 * SEASON_DAYS * 1.04)


def test_canicule_bornee_quand_la_normale_est_presque_nulle():
    """Un vignoble sans canicule habituelle : 10 jours chauds = 4 écarts-types, pas l'infini."""
    rows = [
        {"appellation": "a", "annee": y, "complete": True, **{c: 0.0 for c in INDICATEURS}}
        for y in range(1991, 2027)
    ]
    rows[-1]["jours_chauds"] = 10.0
    out = add_anomalies(pd.DataFrame(rows))
    assert out["z_jours_chauds"].iloc[-1] == pytest.approx(4.0)
