#!/usr/bin/env bash
# =============================================================================
# run_local.sh — lancement sans Docker (après scripts/install_local.sh)
#
# Usage : bash scripts/run_local.sh [--port 8000] [--host 127.0.0.1] [--skip-fetch]
#   1. rafraîchit la dernière saison via l'API Open-Meteo (échec toléré)
#   2. recalcule les indicateurs
#   3. lance le serveur web (au premier plan ; Ctrl+C pour arrêter)
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

PORT="${PORT:-8000}"
HOST="127.0.0.1"
SKIP_FETCH="${SKIP_FETCH:-0}"
while [[ $# -gt 0 ]]; do
    case "$1" in
        --port)       PORT="${2:?--port attend un numéro}"; shift 2 ;;
        --host)       HOST="${2:?--host attend une adresse}"; shift 2 ;;
        --skip-fetch) SKIP_FETCH=1; shift ;;
        *)            die "Option inconnue : $1" ;;
    esac
done

VENV_DIR="$PROJECT_ROOT/.venv"
if [[ -f "$VENV_DIR/bin/activate" ]]; then
    # shellcheck disable=SC1091
    source "$VENV_DIR/bin/activate"
elif [[ -f "$VENV_DIR/Scripts/activate" ]]; then
    # shellcheck disable=SC1091
    source "$VENV_DIR/Scripts/activate"
else
    die "Environnement virtuel absent : lancez d'abord bash scripts/install_local.sh"
fi

cd "$PROJECT_ROOT"
# Sous Windows (Git Bash), Python attend des chemins Windows : C:\...\src
root_path="$PROJECT_ROOT"
if [[ "$(detect_os)" == "windows" ]] && command -v cygpath >/dev/null 2>&1; then
    root_path="$(cygpath -w "$PROJECT_ROOT")"
    PYTHONPATH="$(cygpath -w "$PROJECT_ROOT/src")"
else
    PYTHONPATH="$PROJECT_ROOT/src"
fi
export PYTHONPATH
export MILLESIME_ROOT="$root_path"

fetch_status="ok"
if [[ "$SKIP_FETCH" == "1" ]]; then
    fetch_status="failed"
else
    log_step "Mise à jour de la dernière saison (API Open-Meteo)"
    if ! bash scripts/data_getter.sh --latest; then
        log_warn "Mise à jour impossible : l'application démarre sur la copie de secours"
        fetch_status="failed"
    fi
fi

log_step "Calcul des indicateurs"
python -m millesime.etl --fetch-status "$fetch_status"

log_step "Démarrage du serveur : http://${HOST}:${PORT}"
exec python -m uvicorn --factory millesime.web.app:create_app \
    --host "$HOST" --port "$PORT" --no-access-log
