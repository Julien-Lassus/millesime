# Millésime

[![CI](https://github.com/Julien-Lassus/millesime/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Julien-Lassus/millesime/actions/workflows/ci.yml)

**Juger un millésime avant les critiques.** Millésime lit la météo de la saison (1er avril –
30 septembre) de 21 appellations françaises, la compare à leur histoire depuis 1950 et dit
quelles appellations ont eu une bonne année, et à quelles saisons passées celle-ci ressemble.

Projet du cours *Ingénierie du code / Initiation au DevOps*, Master 2 MoSEF,
Université Paris 1 Panthéon-Sorbonne (2026), par Julien Lassus et Hajar Sriri.

![Page d'accueil de Millésime](docs/img/accueil.png)

**Nouveau : six siècles de vendanges.** Une grappe de 663 grains, un par vendange de Beaune depuis
1354, s'égrène au défilement et devient un graphique (page `/vendanges`).

![La grappe s'égrène : chaque grain est une vendange de Beaune](docs/img/vendanges.png)

---

## Sommaire

1. [Le problème et la solution](#1-le-problème-et-la-solution)
2. [Démarrage rapide](#2-démarrage-rapide)
3. [Prérequis](#3-prérequis)
4. [Ce que fait `deploy.sh`](#4-ce-que-fait-deploysh)
5. [Utiliser l'application](#5-utiliser-lapplication)
6. [Architecture](#6-architecture)
7. [Données](#7-données)
8. [Méthode](#8-méthode)
9. [Réseau et permissions](#9-réseau-et-permissions)
10. [Portabilité et intégration continue](#10-portabilité-et-intégration-continue)
11. [Développement](#11-développement)
12. [Organisation du projet (GitFlow, agilité)](#12-organisation-du-projet-gitflow-agilité)
13. [Dépannage](#13-dépannage)
14. [Sources et licences](#14-sources-et-licences)

---

## 1. Le problème et la solution

**Pour** les acheteurs de vin (négociants, cavistes, acheteurs en primeur)
**qui doivent** s'engager sur un millésime au printemps qui suit les vendanges, avant les
notes des critiques, **Millésime est** une application web **qui** transforme la météo de
la saison en indicateurs viticoles et la compare à 75 ans d'historique, pour savoir quelles
appellations acheter et lesquelles surveiller.

L'application répond à deux questions :

- **Quelles appellations ont eu une bonne saison cette année ?** Un score sur 100 combine la
  chaleur utile à la vigne, la canicule, le gel de printemps, la pluie de la saison et des
  vendanges, chacun comparé à la normale 1991-2020 de l'appellation.
- **À quelles années passées cette saison ressemble-t-elle ?** Les trois millésimes les plus
  proches (méthode des analogues) donnent un repère que l'acheteur connaît déjà.

La problématique business détaillée est dans le rapport :
[`docs/rapport/rapport.pdf`](docs/rapport/rapport.pdf).

## 2. Démarrage rapide

```bash
git clone https://github.com/Julien-Lassus/millesime.git
cd millesime
./deploy.sh
```

L'application s'ouvre sur **http://localhost:8000**.

- Avec Docker, `deploy.sh` construit l'image et lance le conteneur.
- Sans Docker, il crée un environnement virtuel Python et lance l'application. Si la machine n'a
  pas de Python 3.12 ou plus, il en installe un dans le dossier du projet.
- Le premier lancement télécharge l'image Python et les dépendances : comptez 1 à 3 minutes
  selon la connexion. Les suivants prennent une dizaine de secondes.

Sous **Windows**, lancez ces commandes dans **Git Bash** (installé avec
[Git for Windows](https://git-scm.com/download/win)). Si `./deploy.sh` est refusé,
`bash deploy.sh` fonctionne toujours.

Sous **Linux**, rien d'autre à préparer : ni `sudo`, ni paquet Python, ni compte dans le groupe
`docker`. Git et une connexion internet suffisent.

| Commande | Effet |
|---|---|
| `./deploy.sh` | déploie (Docker si disponible, sinon venv) |
| `./deploy.sh --port 8080` | choisit le port |
| `./deploy.sh --local` | force le mode sans Docker |
| `./deploy.sh --public` | rend l'application accessible depuis le réseau local |
| `./deploy.sh --skip-fetch` | démarre sans appeler l'API (données du dépôt uniquement) |
| `./deploy.sh --rebuild` | reconstruit l'image sans cache |
| `./deploy.sh --logs` | affiche les journaux |
| `./deploy.sh --stop` | arrête l'application |
| `./deploy.sh --help` | aide complète |

## 3. Prérequis

| Outil | Pourquoi | Installation |
|---|---|---|
| Git | cloner le dépôt | [git-scm.com](https://git-scm.com/downloads) |
| Bash | lancer `deploy.sh` | natif sous macOS et Linux ; Git Bash sous Windows |
| curl ou wget | appels API, et Python si la machine n'en a pas | l'un des deux est présent sur macOS, Git Bash et la plupart des Linux |
| Docker *(facultatif)* | exécuter l'application dans un conteneur | [docker.com](https://www.docker.com/products/docker-desktop/) |
| Python 3.12+ *(facultatif)* | mode sans Docker ; installé dans `.outils/` s'il manque | [python.org](https://www.python.org/downloads/) |
| Internet | premier lancement, puis mise à jour de la dernière saison (une copie de secours est incluse) | — |

Aucune clé d'API, aucun compte et aucun secret ne sont nécessaires.

## 4. Ce que fait `deploy.sh`

1. **Détecte le système** (macOS, Linux, Windows/Git Bash) et Docker. La commande `docker`
   est aussi cherchée dans `~/.docker/bin`, où Docker Desktop l'installe, au cas où le
   terminal a été ouvert avant l'installation.
2. **Choisit le mode** : Docker si le démon répond, sinon environnement virtuel Python.
   Docker arrêté, interdit à ce compte ou en échec : le script dit pourquoi et passe en mode local.
3. **Choisit un port libre** (8000, sinon le suivant), testé avec `/dev/tcp`, intégré à Bash.
4. **Mode Docker** : `docker build`, puis `docker run --init` avec un volume nommé pour les
   données et une publication du port sur `127.0.0.1` seulement.
   **Mode local** : `scripts/install_local.sh` (venv + `pip install -r requirements.txt`),
   puis `scripts/run_local.sh` en arrière-plan. Python absent ou trop ancien, module `venv`
   manquant (Debian, Ubuntu) : [uv](https://docs.astral.sh/uv/) installe Python 3.12 dans
   `.outils/`, sans droits administrateur et sans rien écrire dans le système.
5. **Attend que l'application réponde** sur `/health` (jusqu'à 150 s) et affiche les
   journaux en cas d'échec.
6. **Ouvre le navigateur.**

Au démarrage, l'application calcule ses indicateurs à partir de la copie de secours et sert
les pages tout de suite. La dernière saison est ensuite mise à jour depuis l'API Open-Meteo
**en arrière-plan**, et l'application recharge les données dès qu'elles sont prêtes. Une API
lente ou injoignable ne bloque donc jamais le démarrage.

## 5. Utiliser l'application

| Page | Contenu |
|---|---|
| `/` | le millésime de l'année en une phrase, sur un vin animé : sa surface suit la chaleur depuis 1950, chaque goutte est une saison. Puis le **classement** (filtre par région, tri), la **carte en relief** (« le vignoble en relief ») et la tapisserie climatique (21 appellations × saisons depuis 1950) |
| `/vendanges` | **six siècles de vendanges à Beaune** (1354-2018), racontés au défilement : la tendance, les années précoces, la rupture de 1988, le lien avec la température, l'estimation de la dernière saison. La série s'écoute aussi, en 50 secondes |
| `/appellation/{id}` | une appellation : étiquette du millésime, score en cascade (points gagnés ou perdus par facteur), navigation d'une année à l'autre, portrait (cépages, sols, carte de situation), saison jour par jour, score expliqué, millésimes voisins, chaleur de chaque saison, indicateurs comparés à la normale, courbe de chaleur cumulée, et le **cep** : toutes les saisons depuis 1950 comme les cernes d'un tronc, avec une affiche à télécharger |
| `/cave` | « Ma cave en primeur » : répartir un budget fictif, avec export CSV (sélection gardée dans le navigateur) |
| `/methode` | indicateurs, formule du score, validation sur les millésimes connus, limites |
| `/docs` | documentation interactive de l'API (générée par FastAPI) |

![La carte en relief : une rosace par appellation](docs/img/carte.png)

La carte 3D :

- **Une rosace par appellation.** Six pétales, d'avril à septembre : leur longueur et leur couleur
  donnent l'écart de la température maximale du mois à la normale 1991-2020, le cercle marquant la
  normale. Un bouton bascule sur le score du millésime.
- **Lecture de 1950 à aujourd'hui.** On voit le vignoble passer du vert au pourpre ; la frise permet
  aussi de choisir une année.
- **Clic sur une rosace** : la caméra vole jusqu'à l'appellation et un panneau donne Huglin, score
  et lien vers la fiche. `Échap` ou « Vue d'ensemble » ramène à la France entière.
- Le fond (OpenFreeMap, données OpenStreetMap) et le relief (AWS Terrain Tiles) sont chargés en
  ligne, **sans clé**. Hors connexion, la carte garde les contours des régions, servis par
  l'application, et les rosaces.

| Fiche d'une appellation | Ma cave en primeur |
|---|---|
| ![Fiche de Pauillac](docs/img/fiche.png) | ![Ma cave en primeur](docs/img/cave.png) |

| Six siècles de vendanges | Le cep d'une appellation |
|---|---|
| ![Les dates de vendange de Beaune, de 1354 à 2026](docs/img/six-siecles.png) | ![Les 77 saisons de Pauillac](docs/img/cep.png) |

La page **Six siècles** se lit au défilement : un grain est une année, pourpre si la vendange a été
précoce, vert si elle a été tardive, et la surface du vin suit la tendance. Sans JavaScript, le récit
reste lisible en texte ; si le système demande de réduire les animations, les étapes s'affichent sans
mouvement. Un tableau par siècle donne les mêmes chiffres. Le son ne démarre qu'au clic.

Le **cep** se lit du cœur (1950) à l'écorce (dernière saison), et chaque cerne dans le sens des
aiguilles d'une montre, du 1er avril au 30 septembre. La couleur donne l'écart de la température
maximale à la normale 1991-2020, lissé sur 15 jours. Un clic sur un cerne propose la fiche de l'année.

API JSON :

| Route | Réponse |
|---|---|
| `GET /health` | état de l'application et provenance des données |
| `GET /api/millesimes/{annee}` | classement et résumé d'un millésime |
| `GET /api/appellations` | appellations suivies et coordonnées |
| `GET /api/appellations/{id}` | historique : chaleur de chaque saison depuis 1950 |
| `GET /api/appellations/{id}/saisons/{annee}` | fiche d'une saison : indicateurs, score détaillé, voisins |
| `GET /api/appellations/{id}/chaleur?annees=2026&annees=2003` | chaleur cumulée jour par jour |
| `GET /api/appellations/{id}/cernes` | écarts quotidiens à la normale, de 1950 à aujourd'hui (le cep) |
| `GET /api/vendanges` | dates de vendange de Beaune depuis 1354, modèle et estimations |
| `GET /api/indicateurs.csv` | toutes les données en CSV |

```bash
curl http://localhost:8000/api/appellations/saint-emilion/saisons/2026
```

## 6. Architecture

```
        Open-Meteo (API Historical, réanalyse ERA5)         geo.api.gouv.fr
                     │  HTTPS, sans clé                           │
                     ▼                                            ▼
     scripts/data_getter.sh (Bash + curl)        scripts/geocode_appellations.sh
                     │  un JSON par appellation et par saison     │
                     ▼                                            ▼
               data/raw/                              config/appellations.csv
                     │
                     │   + data/snapshot/daily.csv.gz (copie de secours versionnée)
                     ▼
     python -m millesime.etl ── extraction → transformation → chargement
                     │  indicateurs, normales 1991-2020, score, statut
                     ▼
               data/processed/
                     │  rechargé à chaud quand le statut change
                     ▼
     FastAPI (uvicorn) ── pages HTML (Jinja2 + ECharts) et API JSON
```

```
millesime/
├── deploy.sh                    point d'entrée unique
├── Dockerfile, .dockerignore
├── docker/entrypoint.sh         démarrage du conteneur
├── scripts/
│   ├── lib.sh                   fonctions Bash communes (journaux, détection de l'OS, dates)
│   ├── data_getter.sh           récupération des saisons via curl ou wget (--latest, --backfill)
│   ├── geocode_appellations.sh  coordonnées des communes via geo.api.gouv.fr
│   ├── vendanges_beaune.sh      dates de vendange de Beaune (usage ponctuel)
│   ├── install_local.sh         venv + dépendances, et Python s'il manque (mode sans Docker)
│   ├── run_local.sh             lancement sans Docker
│   └── build_report.sh          génération du rapport PDF
├── config/
│   ├── appellations.csv         21 appellations géocodées
│   ├── appellations_portraits.csv cépages, sols, surfaces (source : Wikipédia)
│   ├── millesimes_reference.csv notes de référence (Berry Bros. & Rudd), pour la validation
│   └── vendanges_beaune.csv     663 dates de vendange, 1354-2018 (Labbé et al., 2019)
├── src/millesime/
│   ├── settings.py              configuration par variables d'environnement
│   ├── etl/                     extract.py, transform.py, pipeline.py, vendanges.py
│   ├── analytics/               score.py, analogues.py, backtest.py, vendanges.py
│   └── web/                     app.py, routes_api.py, routes_pages.py, data.py, templates/
│       └── static/              css/ (socle + une feuille par page), js/ (vin.js : vin animé
│                                en WebGL ; vendanges.js : la grappe ; cep.js, carte.js…),
│                                img/, vendor/
├── data/snapshot/daily.csv.gz   copie de secours (versionnée)
├── tests/                       tests pytest (aucun appel réseau)
├── docs/rapport/, docs/img/     rapport (Markdown → PDF) et captures d'écran
├── .github/workflows/ci.yml     intégration continue
├── pyproject.toml, uv.lock      dépendances (développement, géré par uv)
└── requirements.txt             dépendances de production (exportées depuis uv.lock)
```

Choix techniques :

- **FastAPI + Jinja2** plutôt que Streamlit : des pages rapides et sur mesure, et une API
  documentée dans le même service.
- **Bibliothèques, polices et contours servis par l'application** (pas de CDN) : ECharts,
  MapLibre GL, Bodoni Moda, Hanken Grotesk, contours de la France. Seuls le fond de carte et le
  relief de la carte 3D viennent d'internet, avec un repli local si ces services sont injoignables.
- **MapLibre GL 5.x** plutôt que la 6.x : la 6 n'est distribuée qu'en modules ES avec un worker
  séparé, plus fragile à servir sans outil de build. Les rosaces sont en SVG au-dessus de la
  carte : elles restent nettes, accessibles au clavier et s'écartent quand les vignobles se touchent.
- **La grappe et le cep sont écrits en JavaScript natif** (Canvas 2D, Web Audio), sans bibliothèque
  ni étape de build : rien de plus à installer pour déployer.
- **Le Bash récupère, le Python calcule** : `data_getter.sh` ne fait que des appels `curl` et
  écrit des fichiers bruts ; tout le calcul est en Python et testé.

## 7. Données

| Source | Contenu | Accès | Licence |
|---|---|---|---|
| [Open-Meteo Historical API](https://open-meteo.com/en/docs/historical-weather-api) | températures, pluie, évapotranspiration quotidiennes | HTTPS, sans clé | CC BY 4.0 |
| [geo.api.gouv.fr](https://geo.api.gouv.fr/) | coordonnées des communes | HTTPS, sans clé | Licence Ouverte |
| [Labbé et al. (2019)](https://doi.org/10.5194/cp-15-1485-2019), *Climate of the Past* | premier jour des vendanges à Beaune, 1354-2018 | supplément de l'article, versionné dans `config/` | CC BY 4.0 |
| [Berry Bros. & Rudd](https://www.bbr.com/vintage-chart) | notes des millésimes (validation uniquement) | page publique, consultée le 17/12/2026 | citation |
| [Wikipédia](https://fr.wikipedia.org/) | portraits des appellations (source liée sur chaque fiche) | consulté le 17/12/2026 | CC BY-SA 4.0 |
| [OpenFreeMap](https://openfreemap.org/) | fond de la carte 3D (tuiles vectorielles OpenMapTiles) | HTTPS, sans clé | données © contributeurs OpenStreetMap (ODbL) |
| [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) | relief de la carte 3D | HTTPS, sans clé | voir la page du jeu de données |

- Modèle Open-Meteo `era5_seamless` : températures de la réanalyse ERA5-Land (maille d'environ
  11 km), pluie et évapotranspiration d'ERA5 (environ 25 km). Que des réanalyses, donc des
  séries homogènes de 1950 à aujourd'hui.
- Une requête par appellation et par saison (1er avril – 30 septembre), 5 variables.
- **Quota gratuit d'Open-Meteo** : 10 000 « appels » par jour, une saison comptant pour environ
  13 appels. L'historique complet (21 appellations × 77 saisons) a donc été récupéré une
  fois, sur plusieurs jours (`data_getter.sh --backfill`, avec reprise automatique), puis figé
  dans **`data/snapshot/daily.csv.gz`**, versionné dans le dépôt.
- Au démarrage, l'application ne rafraîchit que la dernière saison : 21 requêtes.
- **Dates de vendange de Beaune** : 663 années sur 665 (1460 et 1571 manquent). Le supplément de
  l'article donne la température que les auteurs déduisent de chaque date (leur équation 5) ;
  `scripts/vendanges_beaune.sh` inverse cette formule et retrouve les dates, au jour près. Le fichier
  (6 Ko) est dans le dépôt : `deploy.sh` ne télécharge rien de plus. Les auteurs ont décalé de
  7 jours les dates d'avant 1718, pour les rendre comparables aux suivantes.

## 8. Méthode

Détail complet sur la page `/methode` de l'application.

- **Indicateurs** par saison : indice de Huglin (chaleur utile à la vigne, pondérée par la
  latitude), jours à 35 °C ou plus, jours de gel en avril-mai, pluie de la saison et de
  septembre, bilan hydrique de juin à août, fraîcheur des nuits de septembre.
- **Normale** : moyenne et écart-type 1991-2020 de chaque appellation (standard de l'OMM).
- **Score sur 100** : 50 pour une saison ordinaire, puis des points ajoutés ou retirés par
  facteur. La chaleur est favorable jusqu'à un optimum, puis pénalisée (2003) ; un déficit en
  eau modéré est favorable, une sécheresse extrême ne l'est plus. La formule est
  réglée à la main et affichée en entier : il y a trop peu de saisons pour entraîner un modèle.
- **Millésimes voisins** : les trois saisons complètes les plus proches (distance euclidienne
  sur les écarts normalisés).
- **Validation** : le score est comparé aux notes des millésimes de Berry Bros. & Rudd
  (rouges de Bordeaux et de Bourgogne, 1991-2024), avec la commande
  `python -m millesime.analytics.backtest`. Les résultats sont sur la page Méthode.
- **Date de vendange à Beaune** : la série s'arrête en 2018. Ensuite, la date est estimée par une
  régression linéaire sur la température moyenne d'avril à juillet à Meursault, à 7 km (69 années
  communes, r = −0,90) : un degré de plus avance la vendange de 9 jours. Erreur moyenne : 4,0 jours,
  chaque année étant prédite sans avoir servi au calcul. Pour 2026 : **16 août**, entre le 7 et le
  25 août à 90 %. C'est une extrapolation : ce printemps (19,4 °C) dépasse tous ceux que le modèle a
  vus (18,3 °C au plus). Cette date n'entre pas dans le score.

## 9. Réseau et permissions

- **Exposition minimale** : le port du conteneur est publié sur `127.0.0.1`, donc l'application
  n'est visible que depuis la machine. `--public` la publie sur `0.0.0.0` pour une démo sur le
  réseau local.
- **Dans le conteneur**, uvicorn écoute sur `0.0.0.0:8000`, seule façon d'être joignable par la
  redirection de port de Docker.
- **Utilisateur non-root** : l'application tourne avec l'utilisateur système `millesime`
  (uid 999), sans shell de connexion. Le code et la copie de secours appartiennent à root et sont
  en lecture seule pour lui ; seuls `data/raw` (volume) et `data/processed` lui appartiennent.
- **Scripts** en `755` (le droit d'exécution est versionné dans Git) ; les fichiers de données
  en `644`.
- **Aucun secret** : pas de clé d'API, rien à protéger dans un `.env`.
- **Signaux** : `docker run --init` et `exec uvicorn` pour que `docker stop` arrête proprement
  l'application.
- **Healthcheck** : `HEALTHCHECK` Docker sur `/health`, utilisé aussi par `deploy.sh`.

## 10. Portabilité et intégration continue

- **Image Docker multi-architecture** (`python:3.12-slim`) : PC Intel ou AMD, Mac Apple
  Silicon, serveurs Linux.
- **Scripts compatibles Bash 3.2** (celui de macOS) : pas de tableaux associatifs ni de
  `mapfile` ; dates gérées pour `date` BSD comme GNU.
- **Windows** :
  - `.gitattributes` force les fins de ligne LF sur les scripts, car un script en CRLF casse Bash.
  - Les chemins sont convertis avec `cygpath` pour Python.
  - Le venv est activé depuis `.venv/Scripts` ou `.venv/bin` selon le système.
- **Linux** :
  - Le mode local n'a besoin ni de `sudo`, ni d'un Python récent, ni du paquet `python3-venv`.
  - L'application est vérifiée avec `/dev/tcp`, intégré à Bash ; les téléchargements passent par
    `curl`, ou par `wget` à défaut.
- **L'intégration continue** (GitHub Actions) vérifie à chaque push :

| Job | Vérification |
|---|---|
| Qualité | `ruff` (lint + format), `pytest`, ShellCheck |
| Déploiement Docker | `./deploy.sh` sur Ubuntu, puis `/health`, l'accueil, `/vendanges` et l'API |
| Mode local | `./deploy.sh --local` sur **Ubuntu, macOS et Windows (Git Bash)** |
| Linux nu | `git clone` puis `./deploy.sh` avec un compte ordinaire, sur **Ubuntu 22.04 et 24.04, Debian 12, Fedora**, et avec un Docker interdit au compte (`tests/essai_linux.sh`) |

## 11. Développement

Avec [uv](https://docs.astral.sh/uv/) :

```bash
uv sync                                     # environnement de développement
uv run pytest                               # tests
uv run ruff check src tests                 # lint
uv run python -m millesime.etl              # recalcule data/processed
uv run uvicorn --factory millesime.web.app:create_app --reload   # serveur de dév
```

Données :

```bash
bash scripts/data_getter.sh --latest              # dernière saison
bash scripts/data_getter.sh --backfill 1950 2026  # historique (reprise automatique)
uv run python -m millesime.etl --update-snapshot  # fige la copie de secours
uv run python -m millesime.analytics.backtest     # validation du score
bash scripts/vendanges_beaune.sh                  # régénère les dates de vendange de Beaune
```

Après un changement de dépendances : `uv export --no-dev --no-hashes --no-emit-project
--format requirements-txt -o requirements.txt`.

## 12. Organisation du projet (GitFlow, agilité)

- **Branches** : `main` (production, protégée : passage obligatoire par une pull request),
  `develop` (intégration) et une branche `feature/*` ou `fix/*` par incrément. Chaque
  incrément est fusionné dans `develop` par pull request, avec la CI au vert ; `develop` est
  fusionnée dans `main` à chaque version. Les branches fusionnées sont ensuite supprimées :
  leur travail reste lisible dans les
  [pull requests fusionnées](https://github.com/Julien-Lassus/millesime/pulls?q=is%3Apr+is%3Amerged).
- **Persona** : Claire, acheteuse dans un réseau de cavistes, qui répartit son budget de
  primeurs en avril.
- **User stories** (MVP) :
  - US1 : en tant qu'acheteuse, je veux le classement des appellations du dernier millésime,
    afin de répartir mon budget ;
  - US2 : je veux savoir à quelles saisons passées ressemble un millésime, afin de m'appuyer sur
    ce que je connais ;
  - US3 : je veux les indicateurs de la saison comparés à la normale, afin de comprendre le
    verdict ;
  - US4 : je veux voir l'évolution du climat de l'appellation depuis 1950, afin d'anticiper le
    risque à long terme (historique, cep, six siècles de vendanges) ;
  - US6 : je veux répartir un budget fictif et voir sa concentration, afin de préparer ma campagne ;
  - US5 : en tant qu'analyste, je veux une API documentée, afin d'intégrer les données à mes
    outils.

## 13. Dépannage

| Symptôme | Solution |
|---|---|
| `permission denied: ./deploy.sh` | `bash deploy.sh`, ou `chmod +x deploy.sh` |
| `$'\r': command not found` (Windows) | le dépôt a été cloné avec conversion CRLF : `git config core.autocrlf false`, puis cloner à nouveau |
| « Docker est installé mais pas démarré » | l'application se lance quand même, sans Docker ; pour l'utiliser : ouvrir Docker Desktop (ou `sudo systemctl start docker` sous Linux), puis relancer |
| « votre compte n'a pas le droit de l'utiliser » (Linux) | l'application se lance quand même, sans Docker ; pour l'utiliser : `sudo usermod -aG docker $USER`, puis rouvrir la session |
| `docker: command not found` juste après l'installation | ouvrir un nouveau terminal (ou laisser `deploy.sh` le trouver dans `~/.docker/bin`) |
| Port 8000 occupé | `deploy.sh` prend le suivant automatiquement, ou `--port 8080` |
| Bandeau « copie de secours » | l'API Open-Meteo n'a pas répondu ; l'application fonctionne avec les données du dépôt |
| `data_getter.sh` s'arrête sur « quota atteint » | quota journalier d'Open-Meteo atteint : relancer le lendemain, il reprend où il s'est arrêté |
| Python absent ou trop ancien (mode local) | rien à faire : `deploy.sh` installe Python 3.12 dans `.outils/` |
| Repartir de zéro (mode local) | `./deploy.sh --stop`, puis `rm -rf .venv .outils` et relancer |

## 14. Sources et licences

- Weather data by [Open-Meteo.com](https://open-meteo.com/), licence
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), à partir des réanalyses ERA5 et
  ERA5-Land du service Copernicus (Hersbach et al., 2020 ; Muñoz-Sabater et al., 2021).
- Communes : [geo.api.gouv.fr](https://geo.api.gouv.fr/) (Etalab), Licence Ouverte.
- Contours des régions : IGN Admin Express via
  [france-geojson](https://github.com/gregoiredavid/france-geojson), Licence Ouverte.
- Dates de vendange de Beaune : Labbé T., Pfister C., Brönnimann S., Rousseau D., Franke J. &
  Bois B. (2019), *The longest homogeneous series of grape harvest dates, Beaune 1354–2018, and its
  significance for the understanding of past and present climate*, Climate of the Past, 15,
  1485-1501, <https://doi.org/10.5194/cp-15-1485-2019>, licence CC BY 4.0. Dates recalculées à
  partir du supplément.
- Notes des millésimes : [Berry Bros. & Rudd, Vintage chart](https://www.bbr.com/vintage-chart),
  utilisées uniquement pour valider le score.
- Indice de Huglin : Huglin P. (1978), *Nouveau mode d'évaluation des possibilités
  héliothermiques d'un milieu viticole*. Indice de fraîcheur des nuits : Tonietto J. &
  Carbonneau A. (2004), *Agricultural and Forest Meteorology*, 124.
- Fond de carte : [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://www.openmaptiles.org/),
  données © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright).
  Relief : [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).
- Bibliothèques : FastAPI, pandas, NumPy, Jinja2, uvicorn, Apache ECharts, MapLibre GL JS ;
  polices Bodoni Moda et Hanken Grotesk (SIL Open Font License).
