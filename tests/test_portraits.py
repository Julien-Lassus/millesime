"""Les portraits d'appellation (données réelles de config/) et la carte de situation."""

from pathlib import Path

import pandas as pd

from millesime.web.locator import locator

CONFIG = Path(__file__).resolve().parents[1] / "config"


def test_chaque_appellation_a_un_portrait_source():
    apps = pd.read_csv(CONFIG / "appellations.csv")
    portraits = pd.read_csv(CONFIG / "appellations_portraits.csv", keep_default_na=False)
    assert sorted(portraits["id"]) == sorted(apps["id"])
    assert portraits["source"].str.startswith("https://").all()
    for colonne in ["couleurs", "cepages", "repere"]:
        assert (portraits[colonne] != "").all(), colonne


def test_point_dans_la_carte():
    for lat, lon in [(48.18, 7.27), (43.21, 5.76), (47.18, -1.26)]:
        s = locator(lat, lon)
        assert 0 <= s["x"] <= s["size"] and 0 <= s["y"] <= s["size"]
    assert locator(48.0, 7.0)["x"] > locator(48.0, -1.0)["x"]  # est à droite
    assert locator(43.0, 3.0)["y"] > locator(50.0, 3.0)["y"]  # sud en bas
