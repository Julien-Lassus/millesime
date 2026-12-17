"""Validation du score sur les millésimes connus.

Le référentiel (config/millesimes_reference.csv) reprend les notes sur 10 du tableau des
millésimes de Berry Bros. & Rudd pour les rouges de Bordeaux et de Bourgogne (source citée
dans le fichier). Ces notes portent sur les vins rouges : on ne les compare qu'aux
appellations de rouge de chaque région.

Deux mesures, robustes à la petite taille de l'échantillon :
- corrélation de rang de Spearman entre le score moyen de la région et la note du guide ;
- taux de paires bien ordonnées : parmi les couples (millésime excellent, millésime
  moyen ou faible), part où le score place bien l'excellent devant (0,5 = hasard).

Usage : python -m millesime.analytics.backtest
"""

from __future__ import annotations

import sys

import pandas as pd

from millesime.settings import Settings

APPELLATIONS_REFERENCE = {
    "Bordeaux": ["saint-emilion", "pauillac", "margaux", "pessac-leognan"],
    "Bourgogne": ["gevrey-chambertin"],
}
SEUIL_EXCELLENT = 9  # note sur 10 à partir de laquelle un millésime est « excellent »
SEUIL_FAIBLE = 6  # note sur 10 jusqu'à laquelle un millésime est « moyen ou faible »


def compared_appellations() -> set[str]:
    return {a for apps in APPELLATIONS_REFERENCE.values() for a in apps}


def spearman(a: pd.Series, b: pd.Series) -> float:
    """Corrélation de rang (Pearson sur les rangs moyens), sans dépendre de scipy."""
    return float(a.rank().corr(b.rank()))


def pairwise_accuracy(scores: pd.Series, notes: pd.Series) -> float | None:
    great = scores[notes >= SEUIL_EXCELLENT]
    weak = scores[notes <= SEUIL_FAIBLE]
    if great.empty or weak.empty:
        return None
    wins = sum((g > w) + 0.5 * (g == w) for g in great for w in weak)
    return wins / (len(great) * len(weak))


def evaluate(indicators: pd.DataFrame, references: pd.DataFrame) -> pd.DataFrame:
    """Une ligne par région : effectif, corrélation de rang, paires bien ordonnées."""
    rows = []
    for region, apps in APPELLATIONS_REFERENCE.items():
        ind = indicators[indicators["appellation"].isin(apps) & indicators["complete"]]
        score = ind.groupby("annee")["score"].mean().rename("score")
        refs = references[references["region"] == region].set_index("annee")["note_sur_10"]
        joined = pd.concat([score, refs], axis=1, join="inner").dropna()
        if len(joined) < 5:
            continue
        rows.append(
            {
                "region": region,
                "n_millesimes": len(joined),
                "annees": f"{joined.index.min()}-{joined.index.max()}",
                "spearman": round(spearman(joined["score"], joined["note_sur_10"]), 2),
                "paires_bien_ordonnees": pairwise_accuracy(joined["score"], joined["note_sur_10"]),
                "score_moyen_excellents": round(
                    joined.loc[joined["note_sur_10"] >= SEUIL_EXCELLENT, "score"].mean(), 1
                ),
                "score_moyen_faibles": round(
                    joined.loc[joined["note_sur_10"] <= SEUIL_FAIBLE, "score"].mean(), 1
                ),
            }
        )
    out = pd.DataFrame(rows)
    if not out.empty:
        out["paires_bien_ordonnees"] = out["paires_bien_ordonnees"].round(2)
    return out


def main() -> int:
    settings = Settings.from_env()
    if not settings.indicators_file.exists():
        print("Indicateurs absents : lancez d'abord python -m millesime.etl", file=sys.stderr)
        return 1
    indicators = pd.read_csv(settings.indicators_file)
    references = pd.read_csv(settings.reference_vintages_file)
    result = evaluate(indicators, references)
    if result.empty:
        print("Pas assez de saisons communes avec le référentiel pour conclure.")
        return 0
    print("Validation du score sur les millésimes connus (notes Berry Bros. & Rudd)\n")
    print(result.to_string(index=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
