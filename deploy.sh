#!/usr/bin/env bash
# =============================================================================
# deploy.sh — déploie Millésime en une commande.
#
#   git clone https://github.com/Julien-Lassus/millesime.git
#   cd millesime
#   ./deploy.sh            (ou : bash deploy.sh)
#
# Avec Docker (recommandé) : construit l'image et lance le conteneur.
# Sans Docker : crée un environnement virtuel Python et lance l'application.
# Fonctionne sous macOS, Linux et Windows (Git Bash).
#
# Options :
#   --port N       port local (défaut : 8000, ou le suivant libre)
#   --local        force le mode sans Docker (venv)
#   --public       accepte les connexions du réseau local (défaut : cette machine seulement)
#   --skip-fetch   ne pas appeler l'API au démarrage (utilise la copie de secours)
#   --no-browser   ne pas ouvrir le navigateur
#   --rebuild      reconstruit l'image sans cache Docker
#   --stop         arrête l'application
#   --logs         affiche les journaux de l'application
#   -h, --help     affiche cette aide
# =============================================================================
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/lib.sh
source "$ROOT/scripts/lib.sh"

APP_NAME="millesime"
IMAGE="millesime:latest"
VOLUME="millesime-data"
PID_FILE="$ROOT/logs/millesime.pid"
LOG_FILE="$ROOT/logs/millesime.log"
HEALTH_TIMEOUT=150

CURRENT_STEP="initialisation"
on_error() { log_error "Échec pendant l'étape : ${CURRENT_STEP}. Voir les messages ci-dessus."; }
trap on_error ERR

usage() { sed -n '3,24p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

# --- Arguments ---------------------------------------------------------------
PORT=""; MODE="auto"; PUBLIC=0; SKIP_FETCH=0; OPEN_BROWSER=1; REBUILD=0; ACTION="deploy"
while [[ $# -gt 0 ]]; do
    case "$1" in
        --port)
            PORT="${2:-}"
            if ! [[ "$PORT" =~ ^[0-9]+$ ]] || (( PORT < 1024 || PORT > 65535 )); then
                die "--port attend un numéro entre 1024 et 65535"
            fi
            shift 2 ;;
        --local)      MODE="local"; shift ;;
        --public)     PUBLIC=1; shift ;;
        --skip-fetch) SKIP_FETCH=1; shift ;;
        --no-browser) OPEN_BROWSER=0; shift ;;
        --rebuild)    REBUILD=1; shift ;;
        --stop)       ACTION="stop"; shift ;;
        --logs)       ACTION="logs"; shift ;;
        -h|--help)    usage; exit 0 ;;
        *)            usage; die "Option inconnue : $1" ;;
    esac
done
[[ -n "${CI:-}" ]] && OPEN_BROWSER=0

# --- Détection de Docker ------------------------------------------------------
# Juste après l'installation de Docker Desktop, la commande n'est pas toujours dans le PATH
# du terminal déjà ouvert : on la cherche aussi aux emplacements habituels.
find_docker() {
    command -v docker >/dev/null 2>&1 && return 0
    local dir
    for dir in "$HOME/.docker/bin" "/Applications/Docker.app/Contents/Resources/bin" \
               "/usr/local/bin" "/c/Program Files/Docker/Docker/resources/bin"; do
        if [[ -x "$dir/docker" || -x "$dir/docker.exe" ]]; then
            export PATH="$dir:$PATH"
            return 0
        fi
    done
    return 1
}

docker_running() { docker info >/dev/null 2>&1; }

# Pourquoi Docker ne répond-il pas ? Sous Linux, c'est souvent le compte qui n'est pas dans le
# groupe « docker ». On ne demande pas de mot de passe sudo : le mode local n'en a pas besoin.
explain_docker_failure() {
    local message; message="$(docker info 2>&1 || true)"
    if grep -qi "permission denied" <<<"$message"; then
        log_warn "Docker est installé mais votre compte n'a pas le droit de l'utiliser (pour l'autoriser : sudo usermod -aG docker \$USER, puis rouvrir la session)."
    elif [[ "$(detect_os)" == "linux" ]]; then
        log_warn "Docker est installé mais pas démarré (sudo systemctl start docker)."
    else
        log_warn "Docker est installé mais pas démarré (lancez Docker Desktop)."
    fi
    log_info "Passage en mode local (environnement virtuel Python)."
}

# Le conteneur existe-t-il (même arrêté) ? Pas de pipe vers grep -q : avec pipefail,
# grep qui s'arrête au premier résultat peut faire échouer `docker ps` (SIGPIPE).
container_exists() {
    local names
    names="$(docker ps -a --format '{{.Names}}' 2>/dev/null)" || return 1
    grep -qx "$APP_NAME" <<<"$names"
}

# --- Réseau -------------------------------------------------------------------
# Test de port avec /dev/tcp, intégré à Bash : pas besoin de lsof, netstat ou nc.
port_in_use() { (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1; }

choose_port() {
    local wanted="${PORT:-8000}" candidate
    if [[ -n "$PORT" ]]; then
        port_in_use "$PORT" && die "Le port $PORT est déjà utilisé. Choisissez-en un autre : ./deploy.sh --port 8080"
        return 0
    fi
    for (( candidate = wanted; candidate < wanted + 20; candidate++ )); do
        if ! port_in_use "$candidate"; then
            [[ "$candidate" != "$wanted" ]] && log_warn "Port $wanted occupé : utilisation du port $candidate"
            PORT="$candidate"
            return 0
        fi
    done
    die "Aucun port libre entre $wanted et $(( wanted + 19 )). Utilisez --port."
}

# Réponse de l'application, lue avec /dev/tcp : ni curl ni wget à installer, et un proxy
# d'entreprise (variable http_proxy) ne peut pas détourner la requête.
app_health() {
    (
        exec 3<>"/dev/tcp/127.0.0.1/$PORT" || exit 1
        printf 'GET /health HTTP/1.0\r\nHost: localhost\r\n\r\n' >&3
        line=""
        while IFS= read -r -t 3 line <&3 || [[ -n "$line" ]]; do
            printf '%s\n' "$line"; line=""
        done
    ) 2>/dev/null || true
}

wait_for_health() {
    local waited=0
    log_info "Attente de l'application (jusqu'à ${HEALTH_TIMEOUT} s) : http://127.0.0.1:$PORT/health"
    until [[ "$(app_health)" == *'"status":"ok"'* ]]; do
        if [[ "$MODE" == "docker" ]] && [[ "$(docker inspect -f '{{.State.Running}}' "$APP_NAME" 2>/dev/null)" != "true" ]]; then
            docker logs --tail 30 "$APP_NAME" 2>&1 || true
            die "Le conteneur s'est arrêté au démarrage (journaux ci-dessus)."
        fi
        if [[ "$MODE" == "local" ]] && ! kill -0 "$(cat "$PID_FILE" 2>/dev/null)" 2>/dev/null; then
            tail -n 30 "$LOG_FILE" 2>/dev/null || true
            die "L'application s'est arrêtée au démarrage (journaux ci-dessus)."
        fi
        (( waited >= HEALTH_TIMEOUT )) && die "L'application ne répond pas après ${HEALTH_TIMEOUT} s. Voir : ./deploy.sh --logs"
        sleep 2; waited=$(( waited + 2 ))
    done
}

open_browser() {
    local url="$1"
    (( OPEN_BROWSER )) || return 0
    case "$(detect_os)" in
        macos)   open "$url" >/dev/null 2>&1 || true ;;
        linux)
            # En arrière-plan : xdg-open peut attendre la fermeture du navigateur. Sans écran
            # (serveur, SSH), il ouvrirait un navigateur en mode texte dans ce terminal.
            if [[ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]] && command -v xdg-open >/dev/null 2>&1; then
                (xdg-open "$url" >/dev/null 2>&1 &)
            elif command -v explorer.exe >/dev/null 2>&1; then   # Linux dans Windows (WSL)
                explorer.exe "$url" >/dev/null 2>&1 || true
            fi ;;
        windows) cmd.exe /c start "" "$url" >/dev/null 2>&1 || true ;;
    esac
}

# --- Arrêt / journaux -------------------------------------------------------------
stop_local() {
    if [[ -f "$PID_FILE" ]]; then
        local pid; pid="$(cat "$PID_FILE")"
        if kill -0 "$pid" 2>/dev/null; then
            kill "$pid" 2>/dev/null || true
            # Le port n'est libre qu'une fois le processus terminé : on l'attend (5 s au plus)
            local tries=0
            while kill -0 "$pid" 2>/dev/null && (( tries < 25 )); do
                sleep 0.2; tries=$(( tries + 1 ))
            done
            log_ok "Application locale arrêtée (PID $pid)"
        fi
        rm -f "$PID_FILE"
    fi
}

stop_all() {
    if find_docker && docker_running && container_exists; then
        docker rm -f "$APP_NAME" >/dev/null
        log_ok "Conteneur $APP_NAME arrêté et supprimé"
    fi
    stop_local
}

if [[ "$ACTION" == "stop" ]]; then
    stop_all
    exit 0
fi
if [[ "$ACTION" == "logs" ]]; then
    if find_docker && docker_running && container_exists; then
        exec docker logs -f "$APP_NAME"
    fi
    [[ -f "$LOG_FILE" ]] || die "Aucun journal : l'application n'a pas été lancée."
    exec tail -f "$LOG_FILE"
fi

# --- Choix du mode -----------------------------------------------------------
log_step "Millésime : déploiement"
log_info "Système : $(detect_os) ($(uname -m))"

if [[ "$MODE" == "auto" ]]; then
    if find_docker; then
        if docker_running; then
            MODE="docker"
        else
            explain_docker_failure
            MODE="local"
        fi
    else
        log_warn "Docker introuvable : passage en mode local (environnement virtuel Python)."
        MODE="local"
    fi
fi
log_info "Mode de déploiement : $MODE"

BIND="127.0.0.1"
(( PUBLIC )) && BIND="0.0.0.0"

# On remplace une éventuelle instance précédente avant de chercher un port libre.
CURRENT_STEP="arrêt de l'instance précédente"
stop_all >/dev/null 2>&1 || true
CURRENT_STEP="choix du port"
choose_port

# --- Mode Docker ----------------------------------------------------------------
deploy_docker() {
    log_step "Construction de l'image $IMAGE"
    local build_args=(-t "$IMAGE")
    (( REBUILD )) && build_args+=(--no-cache)
    docker build "${build_args[@]}" "$ROOT" || return 1

    log_step "Lancement du conteneur $APP_NAME"
    # --init : un mini-init (tini) relaie les signaux et récupère les processus terminés
    docker run -d --init \
        --name "$APP_NAME" \
        -p "$BIND:$PORT:8000" \
        -v "$VOLUME:/app/data/raw" \
        -e "SKIP_FETCH=$SKIP_FETCH" \
        --restart unless-stopped \
        "$IMAGE" >/dev/null || return 1
}

if [[ "$MODE" == "docker" ]]; then
    CURRENT_STEP="déploiement avec Docker"
    if ! deploy_docker; then
        log_warn "Docker n'a pas pu construire ou lancer l'application : passage en mode local."
        docker rm -f "$APP_NAME" >/dev/null 2>&1 || true
        MODE="local"
    fi
fi

# --- Mode local (sans Docker) --------------------------------------------------------
if [[ "$MODE" == "local" ]]; then
    CURRENT_STEP="installation de l'environnement virtuel"
    bash "$ROOT/scripts/install_local.sh"

    CURRENT_STEP="lancement de l'application"
    log_step "Lancement de l'application en arrière-plan"
    mkdir -p "$ROOT/logs"
    run_args=(--port "$PORT" --host "$BIND")
    (( SKIP_FETCH )) && run_args+=(--skip-fetch)
    nohup bash "$ROOT/scripts/run_local.sh" "${run_args[@]}" >"$LOG_FILE" 2>&1 &
    echo $! > "$PID_FILE"
fi

CURRENT_STEP="vérification de l'application"
wait_for_health

URL="http://localhost:$PORT"
SOURCE="$(app_health | sed -n 's/.*"source":"\([^"]*\)".*/\1/p')"
echo
log_ok "${C_BOLD}Millésime est en ligne : $URL${C_RESET}"
log_info "API documentée : $URL/docs"
case "$SOURCE" in
    mise_a_jour_en_cours) log_info "Mise à jour de la dernière saison en arrière-plan (1 à 2 min) : la page se met à jour seule au rechargement" ;;
    copie_du_depot)       log_info "Données : copie du dépôt (option --skip-fetch, l'API n'est pas appelée)" ;;
    copie_de_secours)     log_warn "Données : copie de secours du dépôt (l'API n'a pas répondu)" ;;
esac
(( PUBLIC )) && log_warn "Mode --public : l'application est accessible depuis le réseau local sur le port $PORT"
log_info "Arrêter : ./deploy.sh --stop    Journaux : ./deploy.sh --logs"
open_browser "$URL"
