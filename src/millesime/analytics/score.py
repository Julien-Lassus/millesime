"""Score Millésime (0-100) : une formule volontairement simple et transparente.

Pas de modèle entraîné : il n'y a que quelques dizaines de saisons par appellation, trop
peu pour apprendre des poids sans surapprentissage. Chaque terme est un écart normalisé
(z) à la normale 1991-2020 de l'appellation, donc comparable d'un vignoble à l'autre.

Logique viticole :
- chaleur : une saison plus chaude que la normale favorise la maturité, jusqu'à un
  optimum ; au-delà, l'excès de chaleur (2003, 2022) bloque la maturation → pénalité ;
- canicule : chaque excès de jours ≥ 35 °C par rapport à la normale coûte des points ;
- vendanges : un septembre sec limite la pourriture et la dilution → bonus ;
- pluie de saison : une saison humide augmente la pression des maladies (mildiou) ;
- gel de printemps : détruit les bourgeons, perte de volume et d'homogénéité ;
- eau : un déficit hydrique modéré est favorable à la qualité des rouges (van Leeuwen
  et al., 2009) → bonus jusqu'à 1,5 σ de déficit ; au-delà, la sécheresse retire
  progressivement ce bonus puis devient une pénalité.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

# Paramètres de la formule, exposés tels quels sur la page « Méthode »
PARAMS = {
    "optimum_chaleur": 1.0,  # gain de chaleur plafonné à +1 σ
    "seuil_exces_chaleur": 1.5,  # au-delà de +1,5 σ, la chaleur devient pénalisante
    "pente_exces_chaleur": 0.6,
    "poids_canicule": 0.3,
    "poids_vendanges": 0.8,
    "poids_pluie_saison": 0.3,
    "poids_gel_par_jour": 0.4,
    "poids_stress_modere": 0.5,
    "seuil_secheresse": 1.5,
    "poids_secheresse": 0.5,
    "echelle": 12.0,  # 1 point de score brut = 12 points sur 100
}

VERDICTS = [  # (score minimal, libellé)
    (70, "Grand potentiel"),
    (55, "Bon"),
    (40, "Moyen"),
    (0, "Difficile"),
]

COMPOSANTES = ["chaleur", "canicule", "vendanges", "pluie_saison", "gel", "secheresse"]


def _z(df: pd.DataFrame, col: str) -> np.ndarray:
    """Écart normalisé, 0 si indisponible (indicateur constant ou saison en cours)."""
    return df[f"z_{col}"].fillna(0.0).to_numpy(dtype=float)


def score_components(df: pd.DataFrame, p: dict[str, float] = PARAMS) -> pd.DataFrame:
    """Contribution de chaque facteur au score brut (positive = favorable)."""
    z_h = _z(df, "huglin")
    chaleur = np.minimum(z_h, p["optimum_chaleur"]) - p["pente_exces_chaleur"] * np.maximum(
        0.0, z_h - p["seuil_exces_chaleur"]
    )
    canicule = -p["poids_canicule"] * np.maximum(0.0, _z(df, "jours_chauds"))
    vendanges = -p["poids_vendanges"] * np.clip(_z(df, "pluie_vendanges"), -1.5, 3.0)
    pluie_saison = -p["poids_pluie_saison"] * np.clip(_z(df, "pluie_saison"), -2.0, 3.0)
    gel = -p["poids_gel_par_jour"] * np.minimum(df["jours_gel"].to_numpy(dtype=float), 5.0)
    deficit = -_z(df, "bilan_hydrique")  # positif quand la saison manque d'eau
    secheresse = p["poids_stress_modere"] * np.clip(deficit, 0.0, p["seuil_secheresse"]) - p[
        "poids_secheresse"
    ] * np.maximum(0.0, deficit - p["seuil_secheresse"])
    return pd.DataFrame(
        {
            "chaleur": chaleur,
            "canicule": canicule,
            "vendanges": vendanges,
            "pluie_saison": pluie_saison,
            "gel": gel,
            "secheresse": secheresse,
        },
        index=df.index,
    )


def verdict(score: float) -> str:
    for threshold, label in VERDICTS:
        if score >= threshold:
            return label
    return VERDICTS[-1][1]


def add_scores(ind: pd.DataFrame, p: dict[str, float] = PARAMS) -> pd.DataFrame:
    """Ajoute score (0-100), verdict et composantes (préfixe c_) à la table des indicateurs."""
    out = ind.copy()
    comp = score_components(out, p)
    raw = comp.sum(axis=1)
    out["score"] = np.clip(50.0 + p["echelle"] * raw, 0.0, 100.0).round(0).astype(int)
    out["verdict"] = out["score"].map(verdict)
    for col in COMPOSANTES:
        out[f"c_{col}"] = (p["echelle"] * comp[col]).round(1)
    return out
