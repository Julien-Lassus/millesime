#!/usr/bin/env bash
# =============================================================================
# data_getter.sh — récupère la météo des saisons viticoles (1er avril → 30 septembre)
# pour chaque appellation de config/appellations.csv, via l'API Historical d'Open-Meteo.
#
# Données : réanalyse ERA5 / ERA5-Land (Copernicus), modèle « era5_seamless ».
# Licence CC BY 4.0 — « Weather data by Open-Meteo.com ». Aucune clé d'API requise.
#
# Usage :
#   bash scripts/data_getter.sh --latest              # dernière saison (écrase le fichier)
#   bash scripts/data_getter.sh --backfill 1991 2026  # historique, saute ce qui existe déjà
#
# Options :
#   --delay S     pause entre deux requêtes, en secondes
#                 (défaut : 0.5 avec --latest, 10 avec --backfill pour respecter le quota)
#   --only ID     limite à une appellation (ex. saint-emilion)
#   -h, --help    affiche cette aide
#
# Variables d'environnement :
#   OPEN_METEO_URL    URL de l'API (défaut : https://archive-api.open-meteo.com/v1/archive)
#   OPEN_METEO_MODEL  modèle de réanalyse (défaut : era5_seamless)
#   RAW_DIR           dossier de sortie (défaut : data/raw)
#
# Sortie : $RAW_DIR/<appellation>/<année>.json
#
# Codes de retour :
#   0 succès (éventuellement partiel)   1 erreur d'usage
#   2 quota Open-Meteo atteint (HTTP 429) — relancer plus tard, la reprise est automatique
#   3 API injoignable (réseau)
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

OPEN_METEO_URL="${OPEN_METEO_URL:-https://archive-api.open-meteo.com/v1/archive}"
OPEN_METEO_MODEL="${OPEN_METEO_MODEL:-era5_seamless}"
RAW_DIR="${RAW_DIR:-$PROJECT_ROOT/data/raw}"
CSV="$PROJECT_ROOT/config/appellations.csv"
DAILY_VARS="temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,et0_fao_evapotranspiration"
ERA5_LAG_DAYS=7   # la réanalyse est publiée avec ~5 jours de retard

usage() { sed -n '3,31p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

# --- Lecture des arguments ----------------------------------------------------
MODE=""; FROM=""; TO=""; DELAY=""; ONLY=""
while [[ $# -gt 0 ]]; do
    case "$1" in
        --latest)   MODE="latest"; shift ;;
        --backfill)
            [[ $# -ge 3 ]] || { usage; die "--backfill attend deux années : --backfill 1991 2026"; }
            MODE="backfill"; FROM="$2"; TO="$3"; shift 3 ;;
        --delay)    DELAY="${2:?--delay attend une valeur}"; shift 2 ;;
        --only)     ONLY="${2:?--only attend un identifiant}"; shift 2 ;;
        -h|--help)  usage; exit 0 ;;
        *)          usage; die "Option inconnue : $1" ;;
    esac
done

[[ -n "$MODE" ]] || { usage; die "Préciser --latest ou --backfill"; }
require_cmd curl
[[ -f "$CSV" ]] || die "Fichier introuvable : $CSV"

if [[ "$MODE" == "latest" ]]; then
    FROM="$(latest_season_year)"; TO="$FROM"
    DELAY="${DELAY:-0.5}"
else
    [[ "$FROM" =~ ^[0-9]{4}$ && "$TO" =~ ^[0-9]{4}$ ]] || die "Années invalides : $FROM $TO"
    (( FROM <= TO )) || die "L'année de début ($FROM) doit précéder l'année de fin ($TO)"
    (( FROM >= 1950 )) || die "Les données homogènes commencent en 1950"
    DELAY="${DELAY:-10}"
fi

# Date de fin d'une saison : le 30 septembre, ou aujourd'hui - 7 jours si la saison est en cours.
season_end_date() {
    local year="$1" cutoff season_end
    season_end="${year}-09-30"
    cutoff="$(date_minus_days "$ERA5_LAG_DAYS")"
    # Les dates AAAA-MM-JJ se comparent comme des chaînes.
    if [[ "$cutoff" < "$season_end" ]]; then echo "$cutoff"; else echo "$season_end"; fi
}

# Télécharge une saison. Retourne 0 (ok), 1 (erreur HTTP), 2 (quota), 3 (réseau).
fetch_season() {
    local id="$1" lat="$2" lon="$3" year="$4" out="$5"
    local start end url tmp http_code

    start="${year}-04-01"
    end="$(season_end_date "$year")"
    if [[ "$end" < "$start" ]]; then
        log_warn "$id $year : la saison n'a pas encore commencé, rien à récupérer"
        return 0
    fi

    url="${OPEN_METEO_URL}?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}"
    url="${url}&daily=${DAILY_VARS}&models=${OPEN_METEO_MODEL}&timezone=Europe%2FParis"

    tmp="$(mktemp)"
    if ! http_code="$(curl -sS --connect-timeout 10 --max-time 30 --retry 1 --retry-delay 3 \
                          -o "$tmp" -w '%{http_code}' "$url")"; then
        rm -f "$tmp"
        return 3
    fi

    case "$http_code" in
        200)
            if grep -q '"daily"' "$tmp"; then
                chmod 644 "$tmp"          # mktemp crée en 600 ; lisible par tous comme un fichier normal
                mkdir -p "$(dirname "$out")"
                mv "$tmp" "$out"          # écriture atomique : pas de fichier à moitié écrit
                return 0
            fi
            log_error "$id $year : réponse 200 sans données : $(head -c 200 "$tmp")"
            rm -f "$tmp"; return 1 ;;
        429)
            log_warn "Quota Open-Meteo atteint : $(head -c 200 "$tmp")"
            rm -f "$tmp"; return 2 ;;
        *)
            log_error "$id $year : HTTP $http_code : $(head -c 200 "$tmp")"
            rm -f "$tmp"; return 1 ;;
    esac
}

# --- Boucle principale : années de la plus récente à la plus ancienne ---------
log_step "Récupération Open-Meteo ($OPEN_METEO_MODEL) : saisons $FROM → $TO, mode $MODE"
n_ok=0; n_skip=0; n_err=0; first_request=1; net_errors_in_a_row=0
MAX_NET_ERRORS=3   # au-delà, l'API est jugée indisponible : inutile d'attendre davantage

for (( year = TO; year >= FROM; year-- )); do
    while IFS=',' read -r id nom _region _commune _dep lat lon || [[ -n "${id:-}" ]]; do
        [[ -n "$ONLY" && "$id" != "$ONLY" ]] && continue
        [[ -n "$lat" && -n "$lon" ]] || die "Coordonnées manquantes pour $id : lancez scripts/geocode_appellations.sh"

        out="$RAW_DIR/$id/$year.json"
        # En backfill on saute l'existant (reprise après coupure) ; --latest rafraîchit toujours.
        if [[ "$MODE" == "backfill" && -s "$out" ]]; then
            n_skip=$(( n_skip + 1 )); continue
        fi

        rc=0
        fetch_season "$id" "$lat" "$lon" "$year" "$out" || rc=$?
        (( rc == 3 )) || net_errors_in_a_row=0
        case "$rc" in
            0) n_ok=$(( n_ok + 1 )); log_ok "$nom $year" ;;
            1) n_err=$(( n_err + 1 )) ;;
            2) log_warn "Arrêt : $n_ok saison(s) récupérée(s). Relancez la même commande plus tard pour reprendre."
               exit 2 ;;
            3) if (( first_request )); then
                   log_error "API Open-Meteo injoignable ($OPEN_METEO_URL). Vérifiez la connexion internet."
                   exit 3
               fi
               n_err=$(( n_err + 1 )); net_errors_in_a_row=$(( net_errors_in_a_row + 1 ))
               log_error "$id $year : erreur réseau"
               if (( net_errors_in_a_row >= MAX_NET_ERRORS )); then
                   log_error "$MAX_NET_ERRORS erreurs réseau de suite : API Open-Meteo indisponible, arrêt."
                   exit 3
               fi ;;
        esac
        first_request=0
        sleep "$DELAY"
    done < <(tail -n +2 "$CSV")
done

log_info "Terminé : $n_ok récupérée(s), $n_skip déjà présente(s), $n_err en erreur. Dossier : $RAW_DIR"
(( n_ok + n_skip > 0 )) || exit 1
