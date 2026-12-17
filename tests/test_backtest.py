import pandas as pd
import pytest

from millesime.analytics.backtest import evaluate, pairwise_accuracy, spearman


def test_spearman_ordre_parfait_et_inverse():
    a = pd.Series([1, 2, 3, 4, 5])
    assert spearman(a, a * 10) == pytest.approx(1.0)
    assert spearman(a, -a) == pytest.approx(-1.0)


def test_paires_bien_ordonnees():
    notes = pd.Series([10, 9, 5, 4])
    assert pairwise_accuracy(pd.Series([80, 70, 40, 30]), notes) == 1.0
    assert pairwise_accuracy(pd.Series([30, 40, 70, 80]), notes) == 0.0
    assert pairwise_accuracy(pd.Series([50, 50, 50, 50]), notes) == 0.5  # égalités = hasard
    assert pairwise_accuracy(pd.Series([50, 60]), pd.Series([7, 8])) is None


def test_evaluate_sur_donnees_synthetiques():
    years = list(range(2000, 2010))
    notes = [5, 9, 6, 10, 7, 4, 9, 8, 6, 10]
    ind = pd.DataFrame(
        {
            "appellation": "pauillac",
            "annee": years,
            "complete": True,
            "score": [n * 10 for n in notes],  # score parfaitement aligné sur la note
        }
    )
    refs = pd.DataFrame({"region": "Bordeaux", "annee": years, "note_sur_10": notes})
    res = evaluate(ind, refs).iloc[0]
    assert res["region"] == "Bordeaux"
    assert res["n_millesimes"] == 10
    assert res["spearman"] == pytest.approx(1.0)
    assert res["paires_bien_ordonnees"] == 1.0
