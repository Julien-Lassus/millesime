"""Transformation : indicateurs viticoles par appellation et par saison (1er avril → 30 septembre).

Références :
- Indice héliothermique de Huglin (Huglin, 1978) : somme des températures utiles à la vigne,
  pondérée par un coefficient de longueur du jour qui dépend de la latitude.
- Indice de fraîcheur des nuits (Tonietto & Carbonneau, 2004) : température minimale
  moyenne de septembre, qui conditionne les arômes pendant la maturation.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

SEASON_DAYS = 183  # du 1er avril au 30 septembre inclus

# Indicateurs calculés, avec libellé et unité (réutilisés par l'API et le front)
INDICATEURS: dict[str, tuple[str, str]] = {
    "huglin": ("Indice de Huglin", "°C·j"),
    "jours_chauds": ("Jours de canicule (≥ 35 °C)", "jours"),
    "jours_gel": ("Jours de gel de printemps (avril-mai)", "jours"),
    "pluie_saison": ("Pluie d'avril à septembre", "mm"),
    "pluie_vendanges": ("Pluie de septembre", "mm"),
    "bilan_hydrique": ("Bilan hydrique juin-août (pluie - ETP)", "mm"),
    "nuits_fraiches": ("Fraîcheur des nuits de septembre", "°C"),
}


def huglin_coefficient(lat: float | np.ndarray) -> float | np.ndarray:
    """Coefficient de longueur du jour de Huglin : 1,02 à 40° N → 1,06 à 50° N (interpolé)."""
    return np.clip(1.02 + (np.asarray(lat, dtype=float) - 40.0) * 0.004, 1.02, 1.06)


def compute_indicators(daily: pd.DataFrame, appellations: pd.DataFrame) -> pd.DataFrame:
    """Une ligne par (appellation, annee) avec les indicateurs de la saison.

    `daily` : colonnes appellation, date, tmax, tmin, tmean, pluie, et0.
    `appellations` : colonnes id, lat (pour le coefficient de Huglin).
    Une saison incomplète (en cours ou données manquantes) a `complete = False`.
    """
    d = daily[daily["date"].dt.month.between(4, 9)].copy()
    d["annee"] = d["date"].dt.year
    month = d["date"].dt.month

    d["huglin_jour"] = (((d["tmean"] - 10) + (d["tmax"] - 10)) / 2).clip(lower=0)
    d["chaud"] = d["tmax"] >= 35
    d["gel"] = month.isin([4, 5]) & (d["tmin"] <= 0)
    d["pluie_sept"] = d["pluie"].where(month == 9, 0.0)
    d["tmin_sept"] = d["tmin"].where(month == 9)
    d["bilan_ete"] = (d["pluie"] - d["et0"]).where(month.isin([6, 7, 8]), 0.0)
    d["jour_sept"] = month == 9
    d["jour_ete"] = month.isin([6, 7, 8])

    g = d.groupby(["appellation", "annee"])
    ind = g.agg(
        n_jours=("date", "size"),
        date_fin=("date", "max"),
        huglin=("huglin_jour", "sum"),
        jours_chauds=("chaud", "sum"),
        jours_gel=("gel", "sum"),
        pluie_saison=("pluie", "sum"),
        pluie_vendanges=("pluie_sept", "sum"),
        bilan_hydrique=("bilan_ete", "sum"),
        nuits_fraiches=("tmin_sept", "mean"),
        n_jours_sept=("jour_sept", "sum"),
        n_jours_ete=("jour_ete", "sum"),
    ).reset_index()

    # Indicateurs sans objet si la période n'est pas encore couverte (saison en cours)
    ind.loc[ind["n_jours_sept"] == 0, ["pluie_vendanges", "nuits_fraiches"]] = np.nan
    ind.loc[ind["n_jours_ete"] == 0, "bilan_hydrique"] = np.nan

    lat = ind["appellation"].map(appellations.set_index("id")["lat"])
    ind["huglin"] = ind["huglin"] * huglin_coefficient(lat.to_numpy())
    ind["complete"] = ind["n_jours"] >= SEASON_DAYS

    ind = ind.drop(columns=["n_jours_sept", "n_jours_ete"])
    ind[["jours_chauds", "jours_gel"]] = ind[["jours_chauds", "jours_gel"]].astype(int)
    return ind.sort_values(["appellation", "annee"]).reset_index(drop=True)


MIN_REFERENCE_SEASONS = 10

# Écart-type minimal, pour les événements presque absents de la normale. Sans lui, un
# vignoble qui ne connaît presque jamais 35 °C a un écart-type proche de 0 : quelques jours
# chauds valent alors 15 écarts-types (et aucun si l'écart-type est exactement nul).
# 2,5 jours = écart-type médian des 21 appellations sur 1991-2020.
ECART_TYPE_MINIMAL = {"jours_chauds": 2.5}


def add_anomalies(ind: pd.DataFrame, start: int = 1991, end: int = 2020) -> pd.DataFrame:
    """Ajoute pour chaque indicateur sa normale, son écart-type et son écart normalisé (z).

    La normale est calculée par appellation sur la période climatologique de référence
    (1991-2020 par défaut, standard de l'OMM), sur les seules saisons complètes.
    Si une appellation a moins de 10 saisons dans cette période (historique encore
    incomplet), la normale est calculée sur toutes ses saisons complètes disponibles.
    """
    out = ind.copy()
    complete = out[out["complete"]]
    in_period = complete["annee"].between(start, end)
    n_in_period = complete[in_period].groupby("appellation").size()
    enough = complete["appellation"].map(n_in_period).fillna(0) >= MIN_REFERENCE_SEASONS
    ref = complete[in_period | ~enough]
    cols = list(INDICATEURS)
    means = ref.groupby("appellation")[cols].mean()
    stds = ref.groupby("appellation")[cols].std()
    n_ref = ref.groupby("appellation").size()

    for col in cols:
        mean = out["appellation"].map(means[col])
        std = out["appellation"].map(stds[col])
        if col in ECART_TYPE_MINIMAL:
            std = std.clip(lower=ECART_TYPE_MINIMAL[col])
        std = std.replace(0, np.nan)
        out[f"normale_{col}"] = mean
        out[f"z_{col}"] = (out[col] - mean) / std
    out["n_saisons_reference"] = out["appellation"].map(n_ref).fillna(0).astype(int)
    return out


def cumulative_heat(daily: pd.DataFrame, appellation: str, lat: float) -> pd.DataFrame:
    """Chaleur cumulée (Huglin) jour après jour, pour les courbes de saison du front.

    Renvoie colonnes : annee, jour (1 = 1er avril), huglin_cumule.
    """
    d = daily[(daily["appellation"] == appellation) & daily["date"].dt.month.between(4, 9)]
    d = d.sort_values("date").copy()
    d["annee"] = d["date"].dt.year
    d["jour"] = (d["date"] - pd.to_datetime(d["annee"].astype(str) + "-04-01")).dt.days + 1
    daily_heat = (((d["tmean"] - 10) + (d["tmax"] - 10)) / 2).clip(lower=0)
    d["huglin_cumule"] = daily_heat.groupby(d["annee"]).cumsum() * huglin_coefficient(lat)
    return d[["annee", "jour", "huglin_cumule"]].reset_index(drop=True)
