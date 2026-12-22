"""Dates de vendange de Beaune, 1354-2018 (config/vendanges_beaune.csv).

Source : Labbé, T. et al., « The longest homogeneous series of grape harvest dates, Beaune
1354-2018 », Climate of the Past, 15, 1485-1501, 2019, https://doi.org/10.5194/cp-15-1485-2019,
licence CC BY 4.0.

Le supplément de l'article ne donne pas la date elle-même, mais la température d'avril à
juillet que les auteurs en déduisent par une relation linéaire (leur équation 5) :

    T = 31,59 °C - 0,061 °C/jour x date        (date : jour de l'année, 1 = 1er janvier)

On inverse cette relation. Chaque date retombe sur un jour entier, à moins d'un millième de
jour près, et l'on retrouve les valeurs publiées : 231 en 2003 et 236 en 1556 (figure 10), et des
moyennes au 28 septembre (1354-1987) et au 15 septembre (1988-2018).

Usage : bash scripts/vendanges_beaune.sh   (télécharge le supplément puis appelle ce module)
"""

from __future__ import annotations

import csv
import io
import sys
import zipfile
from pathlib import Path

FICHIER = "Supplement_dataset_Labbe_et_al_2019.txt"
COLONNE = 7  # Reconstructed_Temperature(Apr_Jul)_B_linear
PENTE = 0.06128675  # °C par jour (0,061 dans l'article)
ORIGINE = 31.593207  # °C, valeur au jour 0 (31,59 dans l'article)


def lire_supplement(texte: str) -> dict[int, int]:
    """Année -> jour de l'année où la vendange commence. Les années sans date sont absentes."""
    dates: dict[int, int] = {}
    for ligne in texte.splitlines():
        champs = ligne.split("\t")
        if not (len(champs) > COLONNE and champs[0].isdigit() and len(champs[0]) == 4):
            continue
        if champs[COLONNE] in ("", "NA"):
            continue
        jour = (ORIGINE - float(champs[COLONNE])) / PENTE
        if abs(jour - round(jour)) > 0.01:
            raise ValueError(f"{champs[0]} : la date ne retombe pas sur un jour entier ({jour})")
        dates[int(champs[0])] = round(jour)
    if not dates:
        raise ValueError("Aucune date trouvée : le format du supplément a changé.")
    return dates


def main(argv: list[str] | None = None) -> int:
    arguments = sys.argv[1:] if argv is None else argv
    if len(arguments) != 2:
        print(
            "Usage : python -m millesime.etl.vendanges SUPPLEMENT.zip SORTIE.csv", file=sys.stderr
        )
        return 1
    source, sortie = map(Path, arguments)
    with zipfile.ZipFile(source) as archive:
        nom = next(n for n in archive.namelist() if n.endswith(FICHIER))
        texte = archive.read(nom).decode("latin-1")
    dates = lire_supplement(texte)
    tampon = io.StringIO()
    ecrivain = csv.writer(tampon, lineterminator="\n")
    ecrivain.writerow(["annee", "jour_annee"])
    ecrivain.writerows(sorted(dates.items()))
    sortie.write_text(tampon.getvalue(), encoding="utf-8", newline="\n")
    print(f"{len(dates)} dates de vendange, de {min(dates)} à {max(dates)} : {sortie}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
