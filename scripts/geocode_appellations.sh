#!/usr/bin/env bash
# =============================================================================
# geocode_appellations.sh — remplit les colonnes lat/lon de config/appellations.csv
# à partir de l'API Découpage administratif (geo.api.gouv.fr, open data, sans clé).
#
# Usage : bash scripts/geocode_appellations.sh [--force]
#   --force : regéocode aussi les lignes qui ont déjà des coordonnées.
#
# Script à usage ponctuel : le CSV géocodé est versionné dans le dépôt.
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

GEO_API_URL="${GEO_API_URL:-https://geo.api.gouv.fr/communes}"
CSV="$PROJECT_ROOT/config/appellations.csv"
FORCE=0
[[ "${1:-}" == "--force" ]] && FORCE=1

require_cmd curl
[[ -f "$CSV" ]] || die "Fichier introuvable : $CSV"

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

head -n 1 "$CSV" > "$tmp"
n_ok=0; n_skip=0

# tail -n +2 : on saute l'en-tête. `|| [[ -n $id ]]` traite une dernière ligne sans retour à la ligne.
while IFS=',' read -r id nom region commune dep lat lon || [[ -n "${id:-}" ]]; do
    if [[ -n "$lat" && -n "$lon" && "$FORCE" -eq 0 ]]; then
        echo "$id,$nom,$region,$commune,$dep,$lat,$lon" >> "$tmp"
        n_skip=$(( n_skip + 1 ))
        continue
    fi

    # --data-urlencode gère les accents et espaces ; -G les passe en paramètres GET.
    response="$(curl -sS -G --max-time 20 --retry 3 --retry-delay 2 --retry-all-errors "$GEO_API_URL" \
        --data-urlencode "nom=$commune" \
        --data-urlencode "codeDepartement=$dep" \
        --data-urlencode "fields=centre" \
        --data-urlencode "limit=1")" || die "Appel à geo.api.gouv.fr impossible pour $commune ($dep)"

    # Réponse : [{"nom":"…","centre":{"type":"Point","coordinates":[lon,lat]},…}]
    coords="$(echo "$response" | sed -n 's/.*"coordinates":\[\([^]]*\)\].*/\1/p')"
    [[ -n "$coords" ]] || die "Commune introuvable : '$commune' (département $dep). Réponse : $response"

    lon="$(echo "$coords" | cut -d',' -f1)"
    lat="$(echo "$coords" | cut -d',' -f2)"
    echo "$id,$nom,$region,$commune,$dep,$lat,$lon" >> "$tmp"
    log_ok "$nom → $commune ($dep) : lat=$lat lon=$lon"
    n_ok=$(( n_ok + 1 ))
done < <(tail -n +2 "$CSV")

mv "$tmp" "$CSV"
trap - EXIT
log_info "$n_ok appellation(s) géocodée(s), $n_skip déjà renseignée(s). Fichier : $CSV"
