#!/usr/bin/env bash
# =============================================================================
# build_report.sh — génère le rapport PDF à partir de docs/rapport/rapport.md
#
# Usage : bash scripts/build_report.sh
# Requiert pandoc et un moteur PDF : tectonic (recommandé, s'installe seul ses paquets),
# xelatex ou lualatex. À défaut, Google Chrome ou Chromium (mise en page : rapport.css).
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
    # --version : un moteur présent mais cassé (bibliothèque manquante) est ignoré
    if "$candidate" --version >/dev/null 2>&1; then ENGINE="$candidate"; break; fi
done
CHROME=""
if [[ -z "$ENGINE" ]]; then
    for candidate in google-chrome chromium chromium-browser \
                     "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; do
        if command -v "$candidate" >/dev/null 2>&1; then CHROME="$candidate"; ENGINE="chrome"; break; fi
    done
fi
[[ -n "$ENGINE" ]] || die "Aucun moteur PDF trouvé : installez tectonic (https://tectonic-typesetting.github.io) ou Google Chrome"
[[ -f "$REPORT_DIR/$SOURCE" ]] || die "Source introuvable : $REPORT_DIR/$SOURCE"

log_step "Génération du rapport ($ENGINE)"
cd "$REPORT_DIR"

if [[ -n "$CHROME" ]]; then
    TMP="$(mktemp -d)"
    trap 'rm -rf "$TMP" 2>/dev/null || true' EXIT
    pandoc "$SOURCE" \
        --from markdown+smart \
        --standalone --embed-resources \
        --resource-path=".:../img" \
        --toc --toc-depth=2 \
        --number-sections \
        -V lang=fr \
        --css rapport.css \
        -o "$TMP/rapport.html"
    "$CHROME" --headless=new --disable-gpu --user-data-dir="$TMP/profil" \
        --no-pdf-header-footer --generate-pdf-document-outline \
        --print-to-pdf="$TMP/$OUTPUT" "file://$TMP/rapport.html" >/dev/null 2>&1 \
        || die "Chrome n'a pas pu produire le PDF"
    [[ -s "$TMP/$OUTPUT" ]] || die "Chrome n'a pas produit de PDF"
    mv "$TMP/$OUTPUT" "$OUTPUT"
    log_ok "Rapport généré : $REPORT_DIR/$OUTPUT"
    exit 0
fi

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
