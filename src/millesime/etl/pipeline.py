"""Pipeline ETL : extraction → transformation → chargement (fichiers dans data/processed).

Usage :
    python -m millesime.etl                       # recalcule data/processed/ depuis raw + copie
    python -m millesime.etl --fetch-status failed # signale que l'API n'a pas répondu
    python -m millesime.etl --update-snapshot     # régénère la copie de secours versionnée
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys
from datetime import UTC, datetime
from pathlib import Path

import pandas as pd

from millesime.analytics.score import add_scores
from millesime.etl.extract import load_appellations, load_raw, load_snapshot, merge_sources
from millesime.etl.transform import add_anomalies, compute_indicators
from millesime.settings import Settings

logger = logging.getLogger("millesime.etl")

# Provenance des données selon l'issue de l'appel à l'API Open-Meteo
SOURCES = {
    "ok": "api",
    "failed": "copie_de_secours",  # l'API n'a pas répondu
    "skipped": "copie_du_depot",  # option --skip-fetch : l'API n'a pas été appelée
    "pending": "mise_a_jour_en_cours",
}


def _atomic_write(path: Path, write) -> None:
    """Écrit dans un fichier temporaire puis le renomme : l'application qui lit en
    parallèle ne voit jamais un fichier à moitié écrit."""
    tmp = path.with_name(f".{path.name}.tmp")
    write(tmp)
    os.replace(tmp, path)


def build_daily(settings: Settings) -> pd.DataFrame:
    appellations = load_appellations(settings.appellations_file)
    snapshot = load_snapshot(settings.snapshot_file)
    raw = load_raw(settings.raw_dir, appellations["id"].tolist())
    logger.info(
        "Sources : copie de secours %d lignes, données fraîches %d lignes", len(snapshot), len(raw)
    )
    daily = merge_sources(snapshot, raw)
    if daily.empty:
        raise RuntimeError(
            "Aucune donnée météo : ni copie de secours, ni données récupérées depuis l'API."
        )
    return daily


def build_indicators(daily: pd.DataFrame, settings: Settings) -> pd.DataFrame:
    appellations = load_appellations(settings.appellations_file)
    ind = compute_indicators(daily, appellations)
    ind = add_anomalies(ind, settings.reference_start, settings.reference_end)
    return add_scores(ind)


def run(settings: Settings, fetch_status: str = "ok") -> dict:
    daily = build_daily(settings)
    ind = build_indicators(daily, settings)

    settings.processed_dir.mkdir(parents=True, exist_ok=True)
    _atomic_write(
        settings.daily_file,
        lambda f: daily.to_csv(f, index=False, compression="gzip", float_format="%.2f"),
    )
    _atomic_write(
        settings.indicators_file, lambda f: ind.to_csv(f, index=False, float_format="%.3f")
    )

    latest_year = int(ind["annee"].max())
    latest = ind[ind["annee"] == latest_year]
    status = {
        "source": SOURCES[fetch_status],
        "mise_a_jour": datetime.now(UTC).isoformat(timespec="seconds"),
        "derniere_saison": latest_year,
        "saison_complete": bool(latest["complete"].all()),
        "date_derniere_donnee": str(pd.to_datetime(latest["date_fin"]).max().date()),
        "n_appellations": int(ind["appellation"].nunique()),
        "annees": [int(ind["annee"].min()), latest_year],
        "n_saisons_reference_min": int(ind["n_saisons_reference"].min()),
    }
    # Le statut est écrit en dernier : l'application recharge les données quand il change
    _atomic_write(
        settings.status_file,
        lambda f: f.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8"),
    )
    logger.info(
        "Écrit : %s (%d lignes), %s (%d saisons)",
        settings.daily_file,
        len(daily),
        settings.indicators_file,
        len(ind),
    )
    return status


def update_snapshot(settings: Settings) -> None:
    """Fige les données actuelles dans la copie de secours versionnée (data/snapshot/)."""
    daily = build_daily(settings)
    settings.snapshot_file.parent.mkdir(parents=True, exist_ok=True)
    daily.to_csv(settings.snapshot_file, index=False, compression="gzip", float_format="%.2f")
    size_mb = settings.snapshot_file.stat().st_size / 1e6
    logger.info(
        "Copie de secours : %s (%d lignes, %.1f Mo)", settings.snapshot_file, len(daily), size_mb
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m millesime.etl", description=__doc__)
    parser.add_argument("--fetch-status", choices=list(SOURCES), default="ok")
    parser.add_argument("--update-snapshot", action="store_true")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(name)s : %(message)s")

    settings = Settings.from_env()
    try:
        if args.update_snapshot:
            update_snapshot(settings)
        else:
            status = run(settings, args.fetch_status)
            logger.info("Statut : %s", status)
    except (FileNotFoundError, ValueError, RuntimeError) as exc:
        logger.error("%s", exc)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
