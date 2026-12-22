# =============================================================================
# Millésime : image Docker de production
#
#   docker build -t millesime .
#   docker run -d -p 127.0.0.1:8000:8000 -v millesime-data:/app/data/raw millesime
#
# Image de base multi-architecture (amd64 et arm64) : fonctionne sur PC Intel/AMD,
# Mac Apple Silicon et serveurs Linux. (Utiliser plutôt ./deploy.sh, qui fait tout.)
# =============================================================================
# Nom complet : Podman, livré par Fedora sous le nom « docker », ne devine pas le registre.
FROM docker.io/library/python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MILLESIME_ROOT=/app \
    PYTHONPATH=/app/src \
    PORT=8000

# curl : utilisé par scripts/data_getter.sh (appels API) et par le HEALTHCHECK
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Dépendances d'abord : cette couche reste en cache tant que requirements.txt ne change pas
COPY requirements.txt .
RUN pip install -r requirements.txt

# Utilisateur système sans privilèges : l'application ne tourne jamais en root
RUN groupadd --system millesime \
    && useradd --system --gid millesime --home-dir /app --shell /usr/sbin/nologin millesime

COPY config/ config/
COPY scripts/ scripts/
COPY docker/entrypoint.sh docker/entrypoint.sh
COPY src/ src/
COPY data/snapshot/ data/snapshot/

# Code et copie de secours en lecture seule pour l'application ; seuls data/raw (volume)
# et data/processed sont modifiables par l'utilisateur millesime. a+rX : un dépôt cloné avec
# un umask strict (077, courant sur les serveurs Linux) resterait sinon illisible pour lui.
RUN mkdir -p data/raw data/processed \
    && chown -R millesime:millesime data/raw data/processed \
    && chmod -R a+rX config scripts docker src data/snapshot \
    && chmod 755 scripts/*.sh docker/entrypoint.sh

USER millesime
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
    CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

ENTRYPOINT ["/app/docker/entrypoint.sh"]
