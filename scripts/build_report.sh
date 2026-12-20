#!/usr/bin/env bash
# =============================================================================
# build_report.sh — génère le rapport PDF à partir de docs/rapport/rapport.md
#
# Usage : bash scripts/build_report.sh
# Requiert pandoc et un moteur PDF : tectonic (recommandé, s'installe seul ses paquets),
# xelatex ou lualatex.
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

REPORT_DIR="$PROJECT_ROOT/docs/rapport"
SOURCE="rapport.md"
OUTPUT="rapport.pdf"

require_cmd pandoc "Installez pandoc : https://pandoc.org/installing.html"

ENGINE=""
for candidate in tectonic xelatex lualatex; do
    if command -v "$candidate" >/dev/null 2>&1; then ENGINE="$candidate"; break; fi
done
[[ -n "$ENGINE" ]] || die "Aucun moteur PDF trouvé : installez tectonic (https://tectonic-typesetting.github.io)"
[[ -f "$REPORT_DIR/$SOURCE" ]] || die "Source introuvable : $REPORT_DIR/$SOURCE"

log_step "Génération du rapport ($ENGINE)"
cd "$REPORT_DIR"
pandoc "$SOURCE" \
    --from markdown+smart \
    --pdf-engine="$ENGINE" \
    --resource-path=".:../img" \
    --toc --toc-depth=2 \
    --number-sections \
    -V lang=fr \
    -V documentclass=article \
    -V papersize=a4 \
    -V geometry:margin=2.3cm \
    -V fontsize=11pt \
    -V linestretch=1.15 \
    -V colorlinks=true -V linkcolor=black -V urlcolor=RoyalBlue -V toccolor=black \
    -o "$OUTPUT"

log_ok "Rapport généré : $REPORT_DIR/$OUTPUT"
