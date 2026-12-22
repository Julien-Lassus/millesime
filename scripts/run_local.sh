#!/usr/bin/env bash
# =============================================================================
# run_local.sh — lancement sans Docker (après scripts/install_local.sh)
#
# Usage : bash scripts/run_local.sh [--port 8000] [--host 127.0.0.1] [--skip-fetch]
#   1. calcule les indicateurs à partir de la copie de secours
#   2. met à jour la dernière saison via l'API Open-Meteo, en arrière-plan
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

refresh_from_api() {
    if bash scripts/data_getter.sh --latest; then
        python -m millesime.etl --fetch-status ok
        log_ok "Données à jour : l'application les a rechargées"
    else
        python -m millesime.etl --fetch-status failed
        log_warn "Mise à jour impossible : l'application reste sur la copie de secours"
    fi
}

log_step "Calcul des indicateurs (copie de secours)"
if [[ "$SKIP_FETCH" == "1" ]]; then
    python -m millesime.etl --fetch-status skipped
else
    python -m millesime.etl --fetch-status pending
    # La mise à jour depuis l'API tourne en arrière-plan : le serveur démarre tout de suite
    ( refresh_from_api & )
fi

log_step "Démarrage du serveur : http://${HOST}:${PORT}"
exec python -m uvicorn --factory millesime.web.app:create_app \
    --host "$HOST" --port "$PORT" --no-access-log
