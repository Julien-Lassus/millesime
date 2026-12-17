#!/usr/bin/env bash
# =============================================================================
# install_local.sh — installation sans Docker : environnement virtuel + dépendances
#
# Usage : bash scripts/install_local.sh
# Crée .venv/ à la racine du projet et y installe requirements.txt.
# Fonctionne sous macOS, Linux et Windows (Git Bash).
# =============================================================================
set -Eeuo pipefail

# shellcheck source=scripts/lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

MIN_PY="3.12"
VENV_DIR="$PROJECT_ROOT/.venv"

# Trouve un interpréteur Python >= 3.12 (python3 sous macOS/Linux, python ou py sous Windows)
find_python() {
    local candidate
    for candidate in python3.13 python3.12 python3 python py; do
        command -v "$candidate" >/dev/null 2>&1 || continue
        if [[ "$candidate" == "py" ]]; then candidate="py -3"; fi
        if $candidate -c "import sys; sys.exit(0 if sys.version_info >= (3, 12) else 1)" 2>/dev/null; then
            echo "$candidate"
            return 0
        fi
    done
    return 1
}

# Chemin du script d'activation : bin/ sous Unix, Scripts/ sous Windows
venv_activate() {
    if [[ -f "$VENV_DIR/bin/activate" ]]; then
        echo "$VENV_DIR/bin/activate"
    else
        echo "$VENV_DIR/Scripts/activate"
    fi
}

log_step "Installation locale de Millésime (sans Docker)"

PYTHON="$(find_python)" || die "Python ${MIN_PY} ou plus récent est requis : https://www.python.org/downloads/"
log_info "Interpréteur : $PYTHON ($($PYTHON --version 2>&1))"

if [[ ! -f "$(venv_activate)" ]]; then
    log_info "Création de l'environnement virtuel : $VENV_DIR"
    $PYTHON -m venv "$VENV_DIR" || die "Création du venv impossible (sous Debian/Ubuntu : sudo apt install python3-venv)"
else
    log_info "Environnement virtuel existant : $VENV_DIR"
fi

# shellcheck disable=SC1090
source "$(venv_activate)"

# Un venv créé par un autre outil (uv, virtualenv --no-pip) peut ne pas contenir pip
if ! python -m pip --version >/dev/null 2>&1; then
    log_warn "pip absent de l'environnement virtuel : installation avec ensurepip"
    python -m ensurepip --upgrade >/dev/null || die "Impossible d'installer pip dans $VENV_DIR (supprimez ce dossier et relancez)"
fi

log_info "Installation des dépendances (requirements.txt)"
python -m pip install --quiet --upgrade pip
python -m pip install --quiet -r "$PROJECT_ROOT/requirements.txt" \
    || die "Échec de l'installation des dépendances (vérifiez la connexion internet)"

log_ok "Environnement prêt. Lancement : bash scripts/run_local.sh"
