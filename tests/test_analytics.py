import pandas as pd
import pytest

from millesime.analytics.analogues import FEATURES, find_analogues
from millesime.analytics.score import add_scores, verdict


def _season(**z) -> dict:
    """Ligne d'indicateurs avec des écarts normalisés donnés (0 par défaut)."""
    row = {
        f"z_{f}": 0.0
        for f in [
            "huglin",
            "jours_chauds",
            "pluie_vendanges",
            "pluie_saison",
            "bilan_hydrique",
            "nuits_fraiches",
        ]
    }
    row.update({f"z_{k}": v for k, v in z.items() if k != "jours_gel"})
    row["jours_gel"] = z.get("jours_gel", 0)
    return row


def _score(**z) -> int:
    return int(add_scores(pd.DataFrame([_season(**z)]))["score"].iloc[0])


def test_saison_normale_vaut_50():
    assert _score() == 50


def test_chaleur_favorable_jusqu_a_un_optimum_puis_penalisee():
    assert _score(huglin=1.0) > _score(huglin=0.0)
    assert _score(huglin=1.5) == _score(huglin=1.0)  # plateau
    assert _score(huglin=3.5) < _score(huglin=1.0)  # excès de chaleur (type 2003)


def test_septembre_pluvieux_penalise_et_sec_favorise():
    assert _score(pluie_vendanges=2.0) < 50 < _score(pluie_vendanges=-1.0)


def test_gel_penalise():
    assert _score(jours_gel=3) < 50


def test_deficit_hydrique_favorable_jusqu_au_seuil_puis_penalisant():
    assert _score(bilan_hydrique=-1.0) > 50  # stress modéré : la vigne concentre
    assert _score(bilan_hydrique=-3.0) < _score(bilan_hydrique=-1.5)
    assert _score(bilan_hydrique=-4.0) < 50  # sécheresse extrême
    assert _score(bilan_hydrique=1.0) == 50  # l'excès d'eau est déjà compté par la pluie


def test_score_borne_entre_0_et_100():
    assert _score(huglin=-10, pluie_vendanges=3, pluie_saison=3, jours_gel=5) == 0
    assert 0 <= _score(huglin=1.0, pluie_vendanges=-1.5, pluie_saison=-2) <= 100


def test_verdicts():
    assert verdict(85) == "Grand potentiel"
    assert verdict(60) == "Bon"
    assert verdict(45) == "Moyen"
    assert verdict(10) == "Difficile"


def test_composantes_expliquent_le_score():
    out = add_scores(pd.DataFrame([_season(huglin=1.0, pluie_vendanges=1.0)]))
    comp = out[[c for c in out.columns if c.startswith("c_")]].sum(axis=1).iloc[0]
    assert out["score"].iloc[0] == pytest.approx(50 + comp, abs=1)


@pytest.fixture
def ind_analogues() -> pd.DataFrame:
    rows = []
    profiles = {2003: 3.0, 2010: 0.5, 2013: -1.5, 2018: 1.2, 2022: 2.5, 2026: 2.9}
    for year, z_h in profiles.items():
        row = {"appellation": "x", "annee": year, "complete": True}
        row.update({f"z_{f}": 0.0 for f in FEATURES})
        row["z_huglin"] = z_h
        rows.append(row)
    return pd.DataFrame(rows)


def test_analogues_plus_proches(ind_analogues):
    res = find_analogues(ind_analogues, "x", 2026, k=2)
    assert res["annee"].tolist() == [2003, 2022]
    assert 2026 not in res["annee"].tolist()
    assert res["similarite"].iloc[0] >= res["similarite"].iloc[1]


def test_analogues_ignore_saisons_incompletes(ind_analogues):
    ind = ind_analogues.copy()
    ind.loc[ind["annee"] == 2003, "complete"] = False
    assert 2003 not in find_analogues(ind, "x", 2026, k=2)["annee"].tolist()


def test_analogues_saison_inconnue(ind_analogues):
    with pytest.raises(KeyError):
        find_analogues(ind_analogues, "x", 1900)
