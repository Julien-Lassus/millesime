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
