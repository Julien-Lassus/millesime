#!/usr/bin/env bash
# =============================================================================
# install_local.sh — installation sans Docker : environnement virtuel + dépendances
#
# Usage : bash scripts/install_local.sh
# Crée .venv/ à la racine du projet et y installe requirements.txt.
# Fonctionne sous macOS, Linux et Windows (Git Bash), sans droits administrateur.
#
# 1. Avec le Python de la machine, s'il est en version 3.12 ou plus.
# 2. Sinon (Python absent ou trop ancien, module venv manquant sous Debian/Ubuntu,
#    dépendances indisponibles pour cette version) : uv installe un Python 3.12 dans
#    .outils/. Rien n'est écrit en dehors du dossier du projet.
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MIN_PY="3.12"
VENV_DIR="$PROJECT_ROOT/.venv"
TOOLS_DIR="$PROJECT_ROOT/.outils"
UV_VERSION="0.12.17"   # version figée ; son installeur vérifie la somme de contrôle de l'archive

# L'interpréteur donné est-il un Python >= 3.12 qui fonctionne ?
is_recent_python() {
    "$@" -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" >/dev/null 2>&1
}

# Trouve un interpréteur Python >= 3.12 (python3 sous macOS/Linux, python ou py sous Windows)
find_python() {
    local candidate
    for candidate in python3.13 python3.12 python3.14 python3 python; do
        if command -v "$candidate" >/dev/null 2>&1 && is_recent_python "$candidate"; then
            echo "$candidate"
            return 0
        fi
    done
    if command -v py >/dev/null 2>&1 && is_recent_python py -3; then
        echo "py -3"
        return 0
    fi
    return 1
}

# Chemin d'un fichier du venv : bin/ sous Unix, Scripts/ sous Windows
venv_file() {
    if [[ -d "$VENV_DIR/Scripts" ]]; then echo "$VENV_DIR/Scripts/$1"; else echo "$VENV_DIR/bin/$1"; fi
}

venv_ready() { [[ -f "$(venv_file activate)" ]] && is_recent_python "$(venv_file python)"; }

# Venv créé avec le Python de la machine
create_venv_system() {
    local python
    if ! python="$(find_python)"; then
        log_warn "Pas de Python ${MIN_PY} ou plus récent sur cette machine"
        return 1
    fi
    log_info "Interpréteur : $python ($($python --version 2>&1))"
    log_info "Création de l'environnement virtuel : $VENV_DIR"
    # Sans le paquet python3-venv, Debian et Ubuntu échouent ici en laissant un dossier incomplet
    if ! $python -m venv "$VENV_DIR" >/dev/null 2>&1 || ! venv_ready; then
        log_warn "Le module venv de ce Python est absent ou incomplet"
        return 1
    fi
}

# Venv créé avec un Python téléchargé par uv, dans le dossier du projet
create_venv_uv() {
    local uv="$TOOLS_DIR/uv" installer="$TOOLS_DIR/installer-uv.sh" code
    log_info "Installation d'un Python ${MIN_PY} dans $TOOLS_DIR (sans droits administrateur)"
    export UV_PYTHON_INSTALL_DIR="$TOOLS_DIR/python" UV_CACHE_DIR="$TOOLS_DIR/cache"
    if ! "$uv/uv" --version >/dev/null 2>&1; then
        mkdir -p "$TOOLS_DIR"
        code="$(http_download "https://astral.sh/uv/$UV_VERSION/install.sh" "$installer")" || return 1
        [[ "$code" == "200" ]] || { log_error "Installeur uv indisponible (HTTP $code)"; return 1; }
        UV_UNMANAGED_INSTALL="$uv" sh "$installer" >/dev/null 2>&1 || return 1
    fi
    rm -rf "$VENV_DIR"
    # --seed : ajoute pip, pour que la suite soit la même qu'avec le Python de la machine
    "$uv/uv" venv --quiet --seed --managed-python --python "$MIN_PY" "$VENV_DIR" && venv_ready
}

# --only-binary : jamais de compilation, qui demanderait un compilateur C et de longues minutes
install_requirements() {
    local python; python="$(venv_file python)"
    # Un venv créé par un autre outil (virtualenv --no-pip) peut ne pas contenir pip
    if ! "$python" -m pip --version >/dev/null 2>&1; then
        "$python" -m ensurepip --upgrade >/dev/null 2>&1 || return 1
    fi
    log_info "Installation des dépendances (requirements.txt)"
    "$python" -m pip install --quiet --upgrade pip || true
    "$python" -m pip install --quiet --only-binary :all: -r "$PROJECT_ROOT/requirements.txt"
}

log_step "Installation locale de Millésime (sans Docker)"

if venv_ready; then
    log_info "Environnement virtuel existant : $VENV_DIR"
else
    rm -rf "$VENV_DIR"   # reste d'une création interrompue, ou Python désinstallé depuis
    create_venv_system || create_venv_uv \
        || die "Python ${MIN_PY} introuvable et téléchargement impossible. Vérifiez la connexion internet, ou installez Python : https://www.python.org/downloads/"
fi

if ! install_requirements; then
    log_warn "Dépendances impossibles à installer avec ce Python : nouvel essai avec Python ${MIN_PY}"
    { create_venv_uv && install_requirements; } \
        || die "Échec de l'installation des dépendances (vérifiez la connexion internet)"
fi

log_ok "Environnement prêt ($("$(venv_file python)" --version 2>&1)). Lancement : bash scripts/run_local.sh"
