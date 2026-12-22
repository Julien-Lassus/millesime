#!/usr/bin/env bash
# =============================================================================
# essai_linux.sh — rejoue le déploiement du correcteur sur un Linux nu :
#   git clone … ; cd millesime ; ./deploy.sh
#
# Lancé par la CI, en root, dans un conteneur jetable (ubuntu, debian, fedora) ou sur
# une machine virtuelle. Le déploiement se fait avec un compte ordinaire, sans sudo.
#
# Usage : bash tests/essai_linux.sh DEPOT [paquet…]
#   DEPOT     dossier du dépôt à cloner
#   paquet…   paquets à installer avant l'essai (ce que la machine a déjà)
# =============================================================================
set -Eeuo pipefail

DEPOT="${1:?dossier du dépôt attendu}"; shift
if [[ $# -gt 0 ]]; then
    if command -v apt-get >/dev/null 2>&1; then
        export DEBIAN_FRONTEND=noninteractive
        apt-get update -qq
        apt-get install -y -qq --no-install-recommends "$@" >/dev/null
    else
        dnf install -y -q "$@" >/dev/null
    fi
fi

useradd -m correcteur
git config --system --add safe.directory '*'   # le dépôt monté appartient à un autre compte
chmod 755 "$DEPOT"

echo "Système : $(. /etc/os-release; echo "$PRETTY_NAME")"
for outil in docker python3 curl wget; do
    printf '  %-8s %s\n' "$outil" "$(command -v "$outil" || echo absent)"
done
command -v python3 >/dev/null 2>&1 && python3 --version

su correcteur -s /bin/bash -c "
    set -Eeuo pipefail
    cd
    git clone -q 'file://$DEPOT' millesime
    cd millesime
    ./deploy.sh
    page() { .venv/bin/python -c 'import sys, urllib.request as u; print(u.urlopen(sys.argv[1]).read().decode())' \"http://localhost:8000\$1\"; }
    page /health
    grep -q 'Le classement' <<<\"\$(page /)\"
    grep -q 'Six siècles' <<<\"\$(page /vendanges)\"
    echo '--- mise à jour depuis l’API, une appellation'
    # code 2 : quota d'Open-Meteo atteint (adresse partagée de la CI), la réponse a bien été lue
    bash scripts/data_getter.sh --latest --only bandol || [[ \$? -eq 2 ]]
    ./deploy.sh --stop
    echo '--- seconde fois : relance immédiate'
    ./deploy.sh --skip-fetch
    ./deploy.sh --stop
"
