"""Configuration centralisée, lue depuis les variables d'environnement.

Aucune valeur n'est propre à une machine : tous les chemins partent de MILLESIME_ROOT
(par défaut le dossier courant, c'est-à-dire la racine du dépôt quand on passe par les
scripts, et /app dans le conteneur Docker).
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    root: Path
    config_dir: Path
    raw_dir: Path
    processed_dir: Path
    snapshot_file: Path
    reference_start: int = 1991
    reference_end: int = 2020

    @property
    def appellations_file(self) -> Path:
        return self.config_dir / "appellations.csv"

    @property
    def reference_vintages_file(self) -> Path:
        return self.config_dir / "millesimes_reference.csv"

    @property
    def portraits_file(self) -> Path:
        return self.config_dir / "appellations_portraits.csv"

    @property
    def harvests_file(self) -> Path:
        return self.config_dir / "vendanges_beaune.csv"

    @property
    def daily_file(self) -> Path:
        return self.processed_dir / "daily.csv.gz"

    @property
    def indicators_file(self) -> Path:
        return self.processed_dir / "indicateurs.csv"

    @property
    def status_file(self) -> Path:
        return self.processed_dir / "statut.json"

    @classmethod
    def from_env(cls) -> Settings:
        root = Path(os.environ.get("MILLESIME_ROOT", Path.cwd())).resolve()
        data_dir = Path(os.environ.get("MILLESIME_DATA_DIR", root / "data"))
        return cls(
            root=root,
            config_dir=root / "config",
            # RAW_DIR est la même variable que celle lue par scripts/data_getter.sh
            raw_dir=Path(os.environ.get("RAW_DIR", data_dir / "raw")),
            processed_dir=Path(os.environ.get("PROCESSED_DIR", data_dir / "processed")),
            snapshot_file=Path(
                os.environ.get("SNAPSHOT_FILE", data_dir / "snapshot" / "daily.csv.gz")
            ),
        )
