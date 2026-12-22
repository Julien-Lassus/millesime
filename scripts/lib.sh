#!/usr/bin/env bash
# =============================================================================
# lib.sh — fonctions communes à tous les scripts du projet Millésime.
#
# Ce fichier n'est pas exécuté directement : on l'importe avec `source`
# (cf. cours, chapitre 2 « Les fonctions »).
#
# Compatible Bash 3.2 (macOS), Bash 4/5 (Linux) et Git Bash (Windows) :
# pas de tableaux associatifs, pas de ${var,,}, pas de mapfile.
# =============================================================================

# Racine du projet = dossier parent de scripts/
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PROJECT_ROOT

# --- Couleurs (désactivées si la sortie n'est pas un terminal) ---------------
if [[ -t 1 ]] && [[ -z "${NO_COLOR:-}" ]]; then
    C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'
    C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'; C_BLUE=$'\033[34m'
else
    C_RESET=""; C_BOLD=""; C_RED=""; C_GREEN=""; C_YELLOW=""; C_BLUE=""
fi

# --- Journalisation ----------------------------------------------------------
log_info()  { echo "${C_BLUE}[info]${C_RESET}  $*"; }
log_ok()    { echo "${C_GREEN}[ok]${C_RESET}    $*"; }
log_warn()  { echo "${C_YELLOW}[warn]${C_RESET}  $*" >&2; }
log_error() { echo "${C_RED}[error]${C_RESET} $*" >&2; }
log_step()  { echo; echo "${C_BOLD}==> $*${C_RESET}"; }

# Affiche un message d'erreur et quitte avec le code donné (1 par défaut).
die() {
    log_error "$1"
    exit "${2:-1}"
}

# Vérifie qu'une commande existe, sinon quitte avec un message d'aide.
# Usage : require_cmd curl "Installez curl : https://curl.se/download.html"
require_cmd() {
    local cmd="$1" hint="${2:-}"
    if ! command -v "$cmd" >/dev/null 2>&1; then
        die "Commande introuvable : '$cmd'. ${hint}"
    fi
}

# Télécharge une URL dans un fichier et affiche le code HTTP ; échoue si le réseau ne répond pas.
# curl, ou wget à défaut : Ubuntu Desktop et Debian n'installent que wget.
# Usage : code="$(http_download "$url" "$fichier")" || echo "réseau injoignable"
http_download() {
    local url="$1" out="$2" headers code
    if command -v curl >/dev/null 2>&1; then
        # --retry-max-time : une API saturée répond « Retry-After: 600 », et curl attendrait
        # ces dix minutes malgré --max-time, qui ne borne que chaque essai
        curl -sSL --connect-timeout 10 --max-time 30 --retry 1 --retry-delay 3 --retry-max-time 30 \
             -o "$out" -w '%{http_code}' "$url"
    elif command -v wget >/dev/null 2>&1; then
        # wget rend un code d'erreur pour un HTTP 4xx : on lit plutôt le dernier statut reçu
        headers="$(LC_ALL=C wget -S --content-on-error --timeout=30 --tries=2 -O "$out" "$url" 2>&1)" || true
        code="$(sed -n 's|^ *HTTP/[0-9.]* \([0-9][0-9]*\).*|\1|p' <<<"$headers" | tail -n 1)"
        [[ -n "$code" ]] || return 1
        printf '%s' "$code"
    else
        log_error "Ni curl ni wget sur cette machine : aucun téléchargement possible"
        return 1
    fi
}

# Renvoie : macos | linux | windows | unknown
detect_os() {
    case "$(uname -s)" in
        Darwin*)               echo "macos" ;;
        Linux*)                echo "linux" ;;
        MINGW*|MSYS*|CYGWIN*)  echo "windows" ;;
        *)                     echo "unknown" ;;
    esac
}

# Date du jour moins N jours, au format AAAA-MM-JJ.
# GNU date (Linux, Git Bash) utilise -d, BSD date (macOS) utilise -v.
date_minus_days() {
    local n="$1"
    if date -d "-${n} days" +%Y-%m-%d >/dev/null 2>&1; then
        date -d "-${n} days" +%Y-%m-%d
    else
        date -v-"${n}"d +%Y-%m-%d
    fi
}

# Année de la dernière saison viticole disponible (avril → septembre).
# Avant avril, la saison de l'année n'a pas commencé : on prend l'année précédente.
latest_season_year() {
    local year month
    year="$(date +%Y)"
    month="$(date +%m)"
    month="${month#0}"   # "04" -> "4" (sinon interprété en octal)
    if (( month < 4 )); then
        echo $(( year - 1 ))
    else
        echo "$year"
    fi
}
