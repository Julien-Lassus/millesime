#!/usr/bin/env bash
# =============================================================================
# entrypoint.sh — démarrage du conteneur Millésime
#   1. rafraîchit la dernière saison via l'API Open-Meteo (échec toléré)
#   2. recalcule les indicateurs (données fraîches + copie de secours)
#   3. lance le serveur web
# Variables : PORT (8000), SKIP_FETCH=1 pour démarrer sans appeler l'API.
# =============================================================================
set -Eeuo pipefail

cd /app
# shellcheck source=scripts/lib.sh
source scripts/lib.sh

fetch_status="ok"
if [[ "${SKIP_FETCH:-0}" == "1" ]]; then
    log_warn "SKIP_FETCH=1 : pas d'appel à l'API, démarrage sur les données existantes"
    fetch_status="failed"
else
    log_step "Mise à jour de la dernière saison (API Open-Meteo)"
    # timeout : l'application doit démarrer même si l'API est lente ou injoignable
    if ! timeout 180 bash scripts/data_getter.sh --latest; then
        log_warn "Mise à jour impossible : l'application démarre sur la copie de secours"
        fetch_status="failed"
    fi
fi

log_step "Calcul des indicateurs"
python -m millesime.etl --fetch-status "$fetch_status"

log_step "Démarrage du serveur sur le port ${PORT:-8000}"
# exec : uvicorn remplace le shell et reçoit directement les signaux d'arrêt (docker stop)
exec python -m uvicorn --factory millesime.web.app:create_app \
    --host 0.0.0.0 --port "${PORT:-8000}" --no-access-log
