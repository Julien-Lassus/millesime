"""Millésimes voisins : à quelles saisons passées ressemble une saison donnée ?

Méthode des analogues (plus proches voisins) : chaque saison est décrite par ses écarts
normalisés à la normale de l'appellation ; on cherche les saisons complètes de la même
appellation les plus proches au sens de la distance euclidienne.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

FEATURES = [
    "huglin",
    "jours_chauds",
    "pluie_saison",
    "pluie_vendanges",
    "bilan_hydrique",
    "nuits_fraiches",
]


def find_analogues(ind: pd.DataFrame, appellation: str, annee: int, k: int = 3) -> pd.DataFrame:
    """Renvoie les k saisons les plus proches : colonnes annee, distance, similarite (0-100).

    Seules les saisons complètes servent de candidates. Une saison cible incomplète
    (en cours) est comparée sur les indicateurs disponibles uniquement.
    """
    sub = ind[ind["appellation"] == appellation]
    target = sub[sub["annee"] == annee]
    if target.empty:
        raise KeyError(f"Saison inconnue : {appellation} {annee}")

    z_cols = [f"z_{f}" for f in FEATURES]
    z_target = target[z_cols].to_numpy(dtype=float)[0]
    usable = ~np.isnan(z_target)
    if not usable.any():
        return pd.DataFrame(columns=["annee", "distance", "similarite"])

    candidates = sub[sub["complete"] & (sub["annee"] != annee)]
    z_cand = candidates[z_cols].to_numpy(dtype=float)[:, usable]
    z_cand = np.nan_to_num(z_cand, nan=0.0)
    dist = np.sqrt(((z_cand - z_target[usable]) ** 2).sum(axis=1))

    res = pd.DataFrame({"annee": candidates["annee"].to_numpy(), "distance": dist})
    res = res.nsmallest(k, "distance").reset_index(drop=True)
    # Similarité lisible : 100 = identique ; décroît avec la distance moyenne par indicateur
    res["similarite"] = (100 * np.exp(-res["distance"] / np.sqrt(usable.sum()))).round(0)
    res["distance"] = res["distance"].round(2)
    return res
