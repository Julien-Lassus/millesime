"""Extraction : lecture des réponses Open-Meteo (data/raw) et de la copie de secours.

Les fichiers bruts sont écrits par scripts/data_getter.sh, un JSON par appellation et par
saison : data/raw/<appellation>/<année>.json
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

import pandas as pd

logger = logging.getLogger(__name__)

# Variables Open-Meteo → noms de colonnes courts utilisés dans tout le projet
DAILY_COLUMNS = {
    "temperature_2m_max": "tmax",
    "temperature_2m_min": "tmin",
    "temperature_2m_mean": "tmean",
    "precipitation_sum": "pluie",
    "et0_fao_evapotranspiration": "et0",
}
DAILY_FIELDS = ["appellation", "date", *DAILY_COLUMNS.values()]


def load_appellations(path: Path) -> pd.DataFrame:
    """Charge config/appellations.csv et vérifie que chaque appellation est géocodée."""
    if not path.exists():
        raise FileNotFoundError(f"Fichier des appellations introuvable : {path}")
    df = pd.read_csv(path, dtype={"departement": str})
    missing = df[df["lat"].isna() | df["lon"].isna()]
    if not missing.empty:
        ids = ", ".join(missing["id"])
        raise ValueError(f"Coordonnées manquantes pour : {ids} (lancer geocode_appellations.sh)")
    return df


def read_raw_season(path: Path) -> pd.DataFrame:
    """Lit un JSON Open-Meteo et renvoie un DataFrame journalier aux colonnes normalisées."""
    payload = json.loads(path.read_text(encoding="utf-8"))
    daily = payload["daily"]
    df = pd.DataFrame({short: daily.get(name) for name, short in DAILY_COLUMNS.items()})
    df.insert(0, "date", pd.to_datetime(daily["time"]))
    return df


def load_raw(raw_dir: Path, appellation_ids: list[str]) -> pd.DataFrame:
    """Charge toutes les saisons brutes disponibles. Un fichier illisible est ignoré (avec log)."""
    frames = []
    for app_id in appellation_ids:
        for path in sorted((raw_dir / app_id).glob("*.json")):
            try:
                df = read_raw_season(path)
            except (json.JSONDecodeError, KeyError, ValueError) as exc:
                logger.warning("Fichier brut ignoré (%s) : %s", path, exc)
                continue
            df.insert(0, "appellation", app_id)
            frames.append(df)
    if not frames:
        return pd.DataFrame(columns=DAILY_FIELDS)
    return pd.concat(frames, ignore_index=True)


def load_snapshot(path: Path) -> pd.DataFrame:
    """Charge la copie de secours versionnée (vide si absente)."""
    if not path.exists():
        logger.warning("Copie de secours absente : %s", path)
        return pd.DataFrame(columns=DAILY_FIELDS)
    df = pd.read_csv(path, parse_dates=["date"])
    return df[DAILY_FIELDS]


def merge_sources(snapshot: pd.DataFrame, raw: pd.DataFrame) -> pd.DataFrame:
    """Fusionne copie de secours et données fraîches.

    Pour un couple (appellation, saison) présent dans les données fraîches, celles-ci
    remplacent entièrement la copie de secours (la saison en cours s'allonge chaque semaine).
    """
    frames = [df for df in (snapshot, raw) if not df.empty]
    if not frames:
        return pd.DataFrame(columns=DAILY_FIELDS)
    if not raw.empty and not snapshot.empty:
        fresh_keys = set(zip(raw["appellation"], raw["date"].dt.year, strict=True))
        snap_keys = list(zip(snapshot["appellation"], snapshot["date"].dt.year, strict=True))
        keep = [key not in fresh_keys for key in snap_keys]
        frames = [snapshot[keep], raw]
    merged = pd.concat(frames, ignore_index=True)
    merged = merged.drop_duplicates(subset=["appellation", "date"], keep="last")
    return merged.sort_values(["appellation", "date"]).reset_index(drop=True)
