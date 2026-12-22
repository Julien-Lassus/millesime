"""Six siècles de vendanges à Beaune : repères de la série et estimation des dernières années.

La série publiée (config/vendanges_beaune.csv) s'arrête en 2018. Pour situer les saisons
suivantes, on apprend sur les années communes avec notre météo (1950-2018) le lien entre la
température moyenne d'avril à juillet et le premier jour des vendanges : une régression linéaire
simple, avec la même fenêtre de mois que l'article d'origine. L'erreur annoncée est mesurée en
validation croisée : chaque année est estimée par un modèle qui ne l'a pas vue.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

APPELLATION_METEO = "meursault"  # la plus proche de Beaune parmi les appellations suivies
MOIS_MODELE = (4, 7)  # d'avril à juillet
JOURS_MODELE = 122
RUPTURE = 1988  # début du réchauffement rapide, d'après l'article
PART_PRECOCE = 0.05  # « vendange exceptionnellement précoce » : les 5 % les plus tôt
Z_90 = 1.6449  # quantile normal pour un intervalle à 90 %


def temperature_printemps(daily: pd.DataFrame, appellation: str = APPELLATION_METEO) -> pd.Series:
    """Température moyenne d'avril à juillet par année ; les années incomplètes sont écartées."""
    d = daily[(daily["appellation"] == appellation) & daily["date"].dt.month.between(*MOIS_MODELE)]
    groupes = d.dropna(subset=["tmean"]).groupby(d["date"].dt.year)["tmean"]
    moyenne, effectif = groupes.mean(), groupes.size()
    return moyenne[effectif >= JOURS_MODELE - 2]


def ajuster(temperature: pd.Series, dates: pd.Series) -> dict | None:
    """Régression date = origine + pente x température, avec son erreur en validation croisée."""
    communs = temperature.index.intersection(dates.index)
    if len(communs) < 20:
        return None
    x, y = temperature[communs].to_numpy(float), dates[communs].to_numpy(float)
    if np.ptp(x) == 0:
        return None
    a = np.column_stack([np.ones_like(x), x])
    origine, pente = np.linalg.lstsq(a, y, rcond=None)[0]
    residus = y - (origine + pente * x)
    levier = np.einsum("ij,jk,ik->i", a, np.linalg.inv(a.T @ a), a)
    erreurs = residus / (1 - levier)  # résidus « un de côté »
    ddl = len(x) - 2
    return {
        "origine": float(origine),
        "pente": float(pente),
        "correlation": float(np.corrcoef(x, y)[0, 1]),
        "erreur_moyenne": float(np.abs(erreurs).mean()),
        "ecart_type": float(np.sqrt((residus**2).sum() / ddl)),
        "n": len(x),
        "annees": [int(communs.min()), int(communs.max())],
        "temperature_moyenne": float(x.mean()),
        "temperature_max": float(x.max()),
        "somme_carres": float(((x - x.mean()) ** 2).sum()),
    }


def estimer(modele: dict, temperature: float) -> dict:
    """Date estimée et intervalle de prévision à 90 % (il s'élargit hors du domaine appris)."""
    jour = modele["origine"] + modele["pente"] * temperature
    ddl = modele["n"] - 2
    student = Z_90 * (1 + (Z_90**2 + 1) / (4 * ddl))  # quantile de Student, sans scipy
    ecart = temperature - modele["temperature_moyenne"]
    variance = 1 + 1 / modele["n"] + ecart**2 / modele["somme_carres"]
    marge = student * modele["ecart_type"] * float(np.sqrt(variance))
    return {
        "jour": round(jour),
        "bas": round(jour - marge),
        "haut": round(jour + marge),
        "temperature": round(float(temperature), 1),
        "hors_domaine": bool(temperature > modele["temperature_max"]),
    }


def analyser(dates: pd.DataFrame, daily: pd.DataFrame) -> dict | None:
    """Tout ce qu'affiche la page « Six siècles de vendanges ». None si les données manquent."""
    if dates.empty:
        return None
    serie = dates.set_index("annee")["jour_annee"].sort_index()
    temperature = temperature_printemps(daily)
    modele = ajuster(temperature, serie)
    if modele is None:
        return None
    derniere = int(serie.index.max())
    estimations = [
        {"annee": int(annee), **estimer(modele, t)}
        for annee, t in temperature[temperature.index > derniere].items()
    ]
    avant, apres = serie[serie.index < RUPTURE], serie[serie.index >= RUPTURE]
    # Dernier jour qui ne regroupe pas plus de 5 % des vendanges
    seuil = max(
        (int(j) for j in serie.unique() if (serie <= j).mean() <= PART_PRECOCE),
        default=int(serie.min()),
    )
    precoces = serie[serie <= seuil]
    recentes = precoces[precoces.index > 2002]
    resume = {
        "n": len(serie),
        "annees": [int(serie.index.min()), derniere],
        "rupture": RUPTURE,
        "moyenne_avant": round(float(avant.mean())),
        "moyenne_apres": round(float(apres.mean())),
        "avance": round(float(avant.mean())) - round(float(apres.mean())),
        "seuil_precoce": seuil,
        "n_precoces": len(precoces),
        "n_precoces_anciennes": len(precoces) - len(recentes),
        "n_precoces_recentes": len(recentes),
        "n_annees_anciennes": 2002 - int(serie.index.min()) + 1,
        "n_annees_recentes": max(0, derniere - 2002),
        "record": {"annee": int(serie.idxmin()), "jour": int(serie.min())},
    }
    if estimations:
        fin = estimations[-1]
        resume["n_plus_precoces"] = int((serie <= fin["jour"]).sum())
    return {
        "annees": [int(a) for a in serie.index],
        "jours": [int(j) for j in serie],
        "temperatures": {
            int(a): round(float(t), 2) for a, t in temperature.items() if a in serie.index
        },
        "estimations": estimations,
        "modele": {k: round(v, 3) if isinstance(v, float) else v for k, v in modele.items()},
        "resume": resume,
    }
