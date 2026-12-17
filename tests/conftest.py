"""Données synthétiques partagées par les tests (aucun appel réseau)."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from millesime.settings import Settings


def make_season(
    appellation: str,
    year: int,
    tmean: float = 20.0,
    tmax: float = 25.0,
    tmin: float = 12.0,
    pluie: float = 1.0,
    et0: float = 3.0,
    end: str | None = None,
) -> pd.DataFrame:
    """Saison synthétique du 1er avril au 30 septembre (ou jusqu'à `end`) à valeurs constantes."""
    dates = pd.date_range(f"{year}-04-01", end or f"{year}-09-30", freq="D")
    n = len(dates)
    return pd.DataFrame(
        {
            "appellation": appellation,
            "date": dates,
            "tmax": np.full(n, tmax),
            "tmin": np.full(n, tmin),
            "tmean": np.full(n, tmean),
            "pluie": np.full(n, pluie),
            "et0": np.full(n, et0),
        }
    )


@pytest.fixture
def appellations() -> pd.DataFrame:
    return pd.DataFrame(
        {
            "id": ["test-nord", "test-sud"],
            "nom": ["Test Nord", "Test Sud"],
            "region": ["Nord", "Sud"],
            "commune": ["A", "B"],
            "departement": ["51", "84"],
            "lat": [50.0, 45.0],
            "lon": [4.0, 4.8],
        }
    )


def write_raw_json(raw_dir: Path, season: pd.DataFrame) -> Path:
    """Écrit une saison au format exact d'une réponse Open-Meteo."""
    app = season["appellation"].iloc[0]
    year = season["date"].dt.year.iloc[0]
    payload = {
        "latitude": 0,
        "longitude": 0,
        "daily": {
            "time": season["date"].dt.strftime("%Y-%m-%d").tolist(),
            "temperature_2m_max": season["tmax"].tolist(),
            "temperature_2m_min": season["tmin"].tolist(),
            "temperature_2m_mean": season["tmean"].tolist(),
            "precipitation_sum": season["pluie"].tolist(),
            "et0_fao_evapotranspiration": season["et0"].tolist(),
        },
    }
    path = raw_dir / app / f"{year}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload))
    return path


@pytest.fixture
def settings(tmp_path: Path, appellations: pd.DataFrame) -> Settings:
    """Arborescence de projet temporaire, isolée du vrai dossier data/."""
    config = tmp_path / "config"
    config.mkdir()
    appellations.to_csv(config / "appellations.csv", index=False)
    return Settings(
        root=tmp_path,
        config_dir=config,
        raw_dir=tmp_path / "data" / "raw",
        processed_dir=tmp_path / "data" / "processed",
        snapshot_file=tmp_path / "data" / "snapshot" / "daily.csv.gz",
    )
