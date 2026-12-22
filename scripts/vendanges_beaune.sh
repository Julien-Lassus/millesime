#!/usr/bin/env bash
# =============================================================================
# vendanges_beaune.sh — régénère config/vendanges_beaune.csv : le premier jour des
# vendanges à Beaune, chaque année de 1354 à 2018.
#
# Source : supplément de Labbé et al. (2019), Climate of the Past, licence CC BY 4.0,
#          https://doi.org/10.5194/cp-15-1485-2019 (archive de 0,3 Mo, sans clé d'API).
#
# Usage : bash scripts/vendanges_beaune.sh
#
# Script à usage ponctuel : le CSV est versionné dans le dépôt, deploy.sh ne l'appelle pas.
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

SUPPLEMENT_URL="${SUPPLEMENT_URL:-https://cp.copernicus.org/articles/15/1485/2019/cp-15-1485-2019-supplement.zip}"
CSV="config/vendanges_beaune.csv"

require_cmd curl "Installez curl : https://curl.se/download.html"
cd "$PROJECT_ROOT"

# L'environnement virtuel du projet s'il existe (Scripts/ sous Windows), sinon le Python du système
PYTHON=""
for candidate in .venv/bin/python .venv/Scripts/python.exe python3 python; do
    if command -v "$candidate" >/dev/null 2>&1; then PYTHON="$candidate"; break; fi
done
[[ -n "$PYTHON" ]] || die "Python introuvable : lancez d'abord bash scripts/install_local.sh"

# Fichier temporaire dans le projet : un chemin relatif se lit pareil sous Windows
mkdir -p logs
archive="logs/vendanges_beaune.zip"
trap 'rm -f "$archive"' EXIT

log_step "Téléchargement du supplément de l'article"
curl -fsSL --max-time 60 --retry 3 --retry-delay 2 -o "$archive" "$SUPPLEMENT_URL" \
    || die "Téléchargement impossible : $SUPPLEMENT_URL" 3

log_step "Extraction des dates"
PYTHONPATH=src "$PYTHON" -m millesime.etl.vendanges "$archive" "$CSV"
log_ok "Fichier à jour : $CSV"
