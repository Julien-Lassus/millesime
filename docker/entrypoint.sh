#!/usr/bin/env bash
# =============================================================================
# entrypoint.sh — démarrage du conteneur Millésime
#   1. calcule les indicateurs à partir de la copie de secours (quelques secondes)
#   2. lance en arrière-plan la mise à jour de la dernière saison via l'API Open-Meteo,
#      puis recalcule les indicateurs (l'application les recharge automatiquement)
#   3. lance le serveur web immédiatement : il ne dépend jamais de la vitesse de l'API
# Variables : PORT (8000), SKIP_FETCH=1 pour démarrer sans appeler l'API.
# =============================================================================
set -Eeuo pipefail

cd /app
# shellcheck source=scripts/lib.sh
source scripts/lib.sh

refresh_from_api() {
    log_step "Mise à jour de la dernière saison en arrière-plan (API Open-Meteo)"
    # timeout : borne la durée totale même si l'API est très lente
    if timeout 300 bash scripts/data_getter.sh --latest; then
        python -m millesime.etl --fetch-status ok
        log_ok "Données à jour : l'application les a rechargées"
    else
        python -m millesime.etl --fetch-status failed
        log_warn "Mise à jour impossible : l'application reste sur la copie de secours"
    fi
}

log_step "Calcul des indicateurs (copie de secours)"
if [[ "${SKIP_FETCH:-0}" == "1" ]]; then
    log_warn "SKIP_FETCH=1 : pas d'appel à l'API Open-Meteo"
    python -m millesime.etl --fetch-status skipped
else
    python -m millesime.etl --fetch-status pending
    # Double fork : le processus de mise à jour est rattaché à l'init du conteneur
    # (docker run --init), qui le récupère proprement à la fin.
    ( refresh_from_api & )
fi

log_step "Démarrage du serveur sur le port ${PORT:-8000}"
# exec : uvicorn remplace le shell et reçoit directement les signaux d'arrêt (docker stop)
exec python -m uvicorn --factory millesime.web.app:create_app \
    --host 0.0.0.0 --port "${PORT:-8000}" --no-access-log
