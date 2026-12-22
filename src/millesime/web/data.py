"""Accès aux données pour l'API et les pages : chargé une fois au démarrage de l'application.

Les fichiers lus sont produits par le pipeline ETL (data/processed). S'ils sont absents
(premier lancement sans passer par les scripts), le pipeline est exécuté à partir de la
copie de secours versionnée : l'application démarre toujours.
"""

from __future__ import annotations

import json
import logging
import math
from collections import Counter
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd

from millesime.analytics.analogues import find_analogues
from millesime.analytics.backtest import compared_appellations, evaluate
from millesime.analytics.score import COMPOSANTES, VERDICTS
from millesime.analytics.vendanges import analyser
from millesime.etl import pipeline
from millesime.etl.extract import load_appellations
from millesime.etl.transform import INDICATEURS, SEASON_DAYS, cumulative_heat
from millesime.settings import Settings

logger = logging.getLogger(__name__)

COMPOSANTES_LIBELLES = {
    "chaleur": "Chaleur de la saison",
    "canicule": "Jours de canicule",
    "vendanges": "Pluie aux vendanges",
    "pluie_saison": "Pluie de la saison",
    "gel": "Gel de printemps",
    "secheresse": "Déficit en eau",
}


def _clean(value: Any) -> Any:
    """Convertit les types numpy/pandas en types JSON (NaN → None)."""
    if isinstance(value, dict):
        return {k: _clean(v) for k, v in value.items()}
    if isinstance(value, list | tuple):
        return [_clean(v) for v in value]
    if isinstance(value, np.bool_ | bool):
        return bool(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, float | np.floating):
        return None if math.isnan(value) else round(float(value), 2)
    if isinstance(value, pd.Timestamp):
        return value.date().isoformat()
    return value


class NotFoundError(KeyError):
    """Appellation ou saison inconnue."""


@dataclass
class DataStore:
    appellations: pd.DataFrame
    indicators: pd.DataFrame
    daily: pd.DataFrame
    status: dict
    references: pd.DataFrame
    portraits: pd.DataFrame
    status_mtime: float = 0.0
    harvests: dict | None = None  # six siècles de vendanges à Beaune, calculé au chargement

    # ------------------------------------------------------------------ chargement
    @classmethod
    def load(cls, settings: Settings) -> DataStore:
        if not settings.indicators_file.exists() or not settings.daily_file.exists():
            logger.warning(
                "Données transformées absentes : exécution du pipeline (copie de secours)"
            )
            pipeline.run(settings, fetch_status="failed")

        appellations = load_appellations(settings.appellations_file)
        appellations = appellations.sort_values("lat", ascending=False).reset_index(drop=True)
        indicators = pd.read_csv(settings.indicators_file)
        daily = pd.read_csv(settings.daily_file, parse_dates=["date"])
        status = (
            json.loads(settings.status_file.read_text(encoding="utf-8"))
            if settings.status_file.exists()
            else {"source": "inconnue"}
        )
        refs_path = settings.reference_vintages_file
        references = pd.read_csv(refs_path) if refs_path.exists() else pd.DataFrame()
        portraits = (
            pd.read_csv(settings.portraits_file, dtype=str, keep_default_na=False)
            if settings.portraits_file.exists()
            else pd.DataFrame(columns=["id"])
        )
        harvests = (
            analyser(pd.read_csv(settings.harvests_file), daily)
            if settings.harvests_file.exists()
            else None
        )
        logger.info(
            "Données chargées : %d appellations, %d saisons (%s)",
            len(appellations),
            len(indicators),
            status.get("source"),
        )
        mtime = settings.status_file.stat().st_mtime if settings.status_file.exists() else 0.0
        return cls(appellations, indicators, daily, status, references, portraits, mtime, harvests)

    def is_stale(self, settings: Settings) -> bool:
        """Vrai si le pipeline a produit de nouvelles données depuis le chargement."""
        try:
            return settings.status_file.stat().st_mtime != self.status_mtime
        except FileNotFoundError:
            return False

    # ------------------------------------------------------------------ utilitaires
    @property
    def latest_year(self) -> int:
        return int(self.indicators["annee"].max())

    @property
    def years(self) -> list[int]:
        return sorted(int(y) for y in self.indicators["annee"].unique())

    def _meta(self, app_id: str) -> pd.Series:
        match = self.appellations[self.appellations["id"] == app_id]
        if match.empty:
            raise NotFoundError(f"Appellation inconnue : {app_id}")
        return match.iloc[0]

    def _season_row(self, app_id: str, annee: int) -> pd.Series:
        rows = self.indicators[
            (self.indicators["appellation"] == app_id) & (self.indicators["annee"] == annee)
        ]
        if rows.empty:
            raise NotFoundError(f"Saison inconnue : {app_id} {annee}")
        return rows.iloc[0]

    def _reference_quality(self, app_id: str, region: str, annee: int) -> dict | None:
        """Note du millésime selon un guide cité (config/millesimes_reference.csv).

        Les notes portent sur les vins rouges : seules les appellations de rouge de la
        région les reçoivent (pas Sauternes ni les blancs de Bourgogne).
        """
        if self.references.empty or app_id not in compared_appellations():
            return None
        hit = self.references[
            (self.references["region"] == region) & (self.references["annee"] == annee)
        ]
        if hit.empty:
            return None
        row = hit.iloc[0]
        return {
            "note": int(row["note_sur_10"]),
            "qualite": row["qualite"],
            "source": row["source"],
            "url": row["url"],
        }

    def validation(self) -> list[dict]:
        """Résultat de la validation du score sur les millésimes connus (page Méthode)."""
        if self.references.empty:
            return []
        return _clean(evaluate(self.indicators, self.references).to_dict(orient="records"))

    def appellation_ids(self) -> list[str]:
        return self.appellations["id"].tolist()

    def appellation_meta(self, app_id: str) -> dict:
        m = self._meta(app_id)
        return _clean(
            {
                "id": m["id"],
                "nom": m["nom"],
                "region": m["region"],
                "commune": m["commune"],
                "departement": str(m["departement"]),
                "lat": float(m["lat"]),
                "lon": float(m["lon"]),
            }
        )

    def portrait(self, app_id: str) -> dict | None:
        """Cépages, sols, surface… (config/appellations_portraits.csv, source citée)."""
        hit = self.portraits[self.portraits["id"] == app_id]
        return None if hit.empty else hit.iloc[0].to_dict()

    def appellation_years(self, app_id: str) -> list[int]:
        self._meta(app_id)
        ind = self.indicators[self.indicators["appellation"] == app_id]
        return sorted(int(y) for y in ind["annee"])

    # ------------------------------------------------------------------ vues
    def ranking(self, annee: int) -> list[dict]:
        """Classement des appellations pour un millésime, du meilleur score au moins bon."""
        ind = self.indicators[self.indicators["annee"] == annee]
        if ind.empty:
            raise NotFoundError(f"Millésime inconnu : {annee}")
        rows = []
        for _, r in ind.iterrows():
            meta = self._meta(r["appellation"])
            analogues = find_analogues(self.indicators, r["appellation"], annee, k=1)
            rows.append(
                {
                    "id": r["appellation"],
                    "nom": meta["nom"],
                    "region": meta["region"],
                    "lat": meta["lat"],
                    "lon": meta["lon"],
                    "score": int(r["score"]),
                    "verdict": r["verdict"],
                    "complete": bool(r["complete"]),
                    "huglin": r["huglin"],
                    "z_huglin": r["z_huglin"],
                    "jours_chauds": int(r["jours_chauds"]),
                    "pluie_vendanges": r["pluie_vendanges"],
                    "analogue": int(analogues["annee"].iloc[0]) if not analogues.empty else None,
                }
            )
        rows.sort(key=lambda x: (-x["score"], x["nom"]))
        return _clean(rows)

    def summary(self, annee: int) -> dict:
        """Chiffres clés d'un millésime, pour le titre de la page d'accueil."""
        ranking = self.ranking(annee)
        ind = self.indicators
        records = 0
        for app_id in self.appellation_ids():
            hist = ind[(ind["appellation"] == app_id) & ind["complete"]]
            if not hist.empty and annee in hist["annee"].values:
                records += int(hist.loc[hist["huglin"].idxmax(), "annee"] == annee)
        analogues = Counter(r["analogue"] for r in ranking if r["analogue"])
        top_analogue, n_top = analogues.most_common(1)[0] if analogues else (None, 0)
        verdicts = Counter(r["verdict"] for r in ranking)
        complete = all(r["complete"] for r in ranking)
        return _clean(
            {
                "annee": annee,
                "complete": complete,
                "n_appellations": len(ranking),
                "n_records_chaleur": records,
                "annee_min": int(ind["annee"].min()),
                "analogue_principal": top_analogue,
                "n_analogue_principal": n_top,
                "score_moyen": round(sum(r["score"] for r in ranking) / len(ranking)),
                "verdicts": {label: verdicts.get(label, 0) for _, label in VERDICTS},
                "meilleure": ranking[0],
                "moins_bonne": ranking[-1],
            }
        )

    def season(self, app_id: str, annee: int) -> dict:
        """Fiche complète d'une saison : indicateurs, score expliqué, millésimes voisins."""
        meta = self._meta(app_id)
        r = self._season_row(app_id, annee)
        indicateurs = [
            {
                "code": code,
                "libelle": libelle,
                "unite": unite,
                "valeur": r[code],
                "normale": r[f"normale_{code}"],
                "ecart_normalise": r[f"z_{code}"],
            }
            for code, (libelle, unite) in INDICATEURS.items()
        ]
        composantes = [
            {"code": c, "libelle": COMPOSANTES_LIBELLES[c], "points": r[f"c_{c}"]}
            for c in COMPOSANTES
        ]
        voisins = []
        for _, a in find_analogues(self.indicators, app_id, annee, k=3).iterrows():
            year = int(a["annee"])
            other = self._season_row(app_id, year)
            voisins.append(
                {
                    "annee": year,
                    "similarite": a["similarite"],
                    "distance": a["distance"],
                    "score": int(other["score"]),
                    "verdict": other["verdict"],
                    "reference": self._reference_quality(app_id, meta["region"], year),
                }
            )
        return _clean(
            {
                "appellation": self.appellation_meta(app_id),
                "annee": annee,
                "complete": bool(r["complete"]),
                "date_fin": r["date_fin"],
                "score": int(r["score"]),
                "verdict": r["verdict"],
                "indicateurs": indicateurs,
                "composantes": composantes,
                "voisins": voisins,
                "n_saisons_reference": int(r["n_saisons_reference"]),
                "reference": self._reference_quality(app_id, meta["region"], annee),
            }
        )

    def stripes(self, app_id: str) -> list[dict]:
        """Écart de chaleur à la normale, saison par saison (« warming stripes »)."""
        self._meta(app_id)
        ind = self.indicators[self.indicators["appellation"] == app_id].sort_values("annee")
        return _clean(
            [
                {
                    "annee": int(r["annee"]),
                    "huglin": r["huglin"],
                    "z": r["z_huglin"],
                    "score": int(r["score"]),
                    "complete": bool(r["complete"]),
                }
                for _, r in ind.iterrows()
            ]
        )

    def tapestry(self) -> dict:
        """Matrice appellations (nord → sud) × années : écart de chaleur, Huglin et score.

        Sert à la tapisserie climatique et à la carte 3D animée de 1950 à aujourd'hui.
        """
        years = self.years
        pivots = {
            key: self.indicators.pivot(index="appellation", columns="annee", values=col)
            for key, col in (("z", "z_huglin"), ("huglin", "huglin"), ("score", "score"))
        }
        monthly = self._monthly_anomalies()
        rows = []
        for _, m in self.appellations.iterrows():
            row = {
                "id": m["id"],
                "nom": m["nom"],
                "region": m["region"],
                "lat": float(m["lat"]),
                "lon": float(m["lon"]),
            }
            row["mois"] = [monthly.get((m["id"], y)) for y in years]
            for key, piv in pivots.items():
                values = piv.loc[m["id"]].reindex(years) if m["id"] in piv.index else None
                row[key] = list(values.values) if values is not None else [None] * len(years)
            rows.append(row)
        return _clean({"annees": years, "appellations": rows})

    def _monthly_anomalies(self) -> dict[tuple[str, int], list[float | None]]:
        """Par appellation et saison, l'écart (°C) de la maximale moyenne de chaque mois,
        d'avril à septembre, à la moyenne 1991-2020 du même mois (rosaces de la carte)."""
        d = self.daily[self.daily["date"].dt.month.between(4, 9)]
        keys = [d["appellation"], d["date"].dt.year, d["date"].dt.month]
        means = d["tmax"].groupby(keys).mean()
        means.index.names = ["appellation", "annee", "mois"]
        ref = means[means.index.get_level_values("annee").isin(range(1991, 2021))]
        ref = ref if not ref.empty else means
        normals = ref.groupby(["appellation", "mois"]).mean()
        table = (means - normals).unstack("mois").reindex(columns=range(4, 10))
        rows = zip(table.index, table.values, strict=True)
        return {(app, int(year)): list(values) for (app, year), values in rows}

    def heat_curves(self, app_id: str, years: list[int]) -> dict:
        """Chaleur cumulée jour après jour pour quelques saisons + enveloppe de la normale."""
        meta = self._meta(app_id)
        cum = cumulative_heat(self.daily, app_id, float(meta["lat"]))
        curves = {
            str(y): cum.loc[cum["annee"] == y, "huglin_cumule"].round(1).tolist()
            for y in years
            if (cum["annee"] == y).any()
        }
        ref = cum[cum["annee"].between(1991, 2020)]
        envelope = None
        if ref["annee"].nunique() >= 5:
            q = ref.groupby("jour")["huglin_cumule"].quantile([0.1, 0.5, 0.9]).unstack()
            envelope = {
                "p10": q[0.1].round(1).tolist(),
                "p50": q[0.5].round(1).tolist(),
                "p90": q[0.9].round(1).tolist(),
                "n_saisons": int(ref["annee"].nunique()),
            }
        return _clean({"courbes": curves, "normale": envelope})

    def rings(self, app_id: str) -> dict:
        """Les cernes du cep : l'écart de température de chaque jour, saison après saison.

        L'écart est celui de la température maximale à la moyenne 1991-2020 du même jour (lissée
        sur 31 jours), en moyenne glissante sur 15 jours. Il est exprimé en dixièmes de degré :
        un tableau de 183 entiers par saison, du 1er avril au 30 septembre.
        """
        self._meta(app_id)
        d = self.daily[
            (self.daily["appellation"] == app_id) & self.daily["date"].dt.month.between(4, 9)
        ]
        annee = d["date"].dt.year
        rang = (d["date"] - pd.to_datetime(annee.astype(str) + "-04-01")).dt.days
        table = d.pivot_table(
            index=rang.rename("jour"), columns=annee.rename("annee"), values="tmax"
        )
        table = table.reindex(range(SEASON_DAYS))
        ref = table.loc[:, [a for a in table.columns if 1991 <= a <= 2020]]
        normale = (ref if ref.shape[1] else table).mean(axis=1)
        normale = normale.rolling(31, center=True, min_periods=16).mean()
        ecart = table.sub(normale, axis=0).rolling(15, center=True, min_periods=1).mean()
        ecart = (ecart.where(table.notna()) * 10).round()
        return {
            "annees": [int(a) for a in ecart.columns],
            "ecarts": [
                [None if math.isnan(v) else int(v) for v in ecart[a]] for a in ecart.columns
            ],
        }

    def calendar(self, app_id: str, annee: int) -> list[dict]:
        """La saison jour par jour : un bloc par mois, d'avril à septembre.

        La température maximale de chaque jour est comparée à la moyenne 1991-2020 du même
        mois pour l'appellation. Les jours pas encore connus sont absents.
        """
        self._meta(app_id)
        d = self.daily[self.daily["appellation"] == app_id]
        year, month = d["date"].dt.year, d["date"].dt.month
        normals = d[year.between(1991, 2020)].groupby(d["date"].dt.month)["tmax"].mean()
        if normals.empty:  # historique de référence absent : moyenne de tout ce qui existe
            normals = d.groupby(month)["tmax"].mean()
        season = d[(year == annee) & month.between(4, 9)].sort_values("date")
        months = []
        for num, rows in season.groupby(season["date"].dt.month):
            normal = float(normals.get(num, rows["tmax"].mean()))
            days = [
                {
                    "jour": r.date.day,
                    "tmax": r.tmax,
                    "tmin": r.tmin,
                    "pluie": r.pluie,
                    "ecart": r.tmax - normal,
                    "canicule": r.tmax >= 35,
                    "gel": num in (4, 5) and r.tmin <= 0,
                }
                for r in rows.itertuples()
            ]
            months.append(
                {
                    "mois": int(num),
                    "jours": days,
                    "tmax_moyenne": rows["tmax"].mean(),
                    "tmax_normale": normal,
                    "pluie": rows["pluie"].sum(),
                    "canicule": sum(j["canicule"] for j in days),
                    "gel": sum(j["gel"] for j in days),
                }
            )
        return _clean(months)
