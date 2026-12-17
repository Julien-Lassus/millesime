# CLAUDE.md : Millésime

Guide de reprise pour Claude Code. Lire en entier avant d'agir. Tenir la section
« Suivi » à jour à la fin de chaque session.

## Le projet

- **Cours** : « Ingénierie du code / Initiation au DevOps », Master 2 MoSEF, Paris 1. Groupe de 2 :
  Julien code, sa collègue a accès au dépôt.
- **Rendu : mercredi 23/12/2026.** Il faut le lien GitHub, un README détaillé et un rapport PDF
  qui décrit le problème business et comment la solution y répond.
- **Règle d'évaluation** : le prof fait `git clone` puis `./deploy.sh`, et l'app doit tourner sous
  Mac, Windows (Git Bash) et Linux. Ce qui est noté, c'est le déploiement : robustesse,
  portabilité, scripts dont au moins un en Bash, Docker, venv, réseau et permissions, doc.
- **Le sujet, Millésime** : juger un millésime avant les critiques. Pour 21 appellations, on
  calcule des indicateurs viticoles à partir de la météo du 1er avril au 30 septembre, on les
  compare à la normale 1991-2020, on en tire un score sur 100 et les 3 « millésimes voisins ».
  Persona : une acheteuse en primeur.
- **Dépôt** : https://github.com/Julien-Lassus/millesime (public).
- **Ne jamais publier** `doc/` ni `projet_contexte.pdf` : ce sont des supports de cours
  « C2 – Usage restreint », déjà ignorés par git.

## Règles de travail

- **GitFlow** : `main` (protégée, PR obligatoire), `develop` et des branches `feature/*` ou
  `fix/*`.
  - Une branche par incrément, puis une PR vers `develop` avec un corps en français.
  - Fusionner la PR (`gh pr merge N --merge`) seulement quand la CI est verte.
  - La release passe de `develop` vers `main` par une PR, avec le tag `v1.0.0`.
- **Commits** en français, au format conventionnel (`feat(...)`, `fix(...)`, `docs:`), terminés
  par `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Langue** : tout le texte de l'app, des docs et des commits est en français. Le design suit
  le skill `frontend-design` ; les palettes ont été validées avec le skill `dataviz`.
- **Avant chaque PR** :
  - `uv run ruff format src tests && uv run ruff check src tests && uv run pytest -q` ;
  - ShellCheck sur les scripts : `docker run --rm -v "$PWD:/mnt" -w /mnt koalaman/shellcheck:stable -x deploy.sh scripts/*.sh docker/entrypoint.sh`.
- **Scripts Bash compatibles 3.2** (macOS) : pas de tableaux associatifs ni de `mapfile` ;
  `date_minus_days` de `scripts/lib.sh` gère `date` BSD comme GNU.
- **Docker sur ce Mac** : la commande est dans `~/.docker/bin`, qui n'est pas toujours dans le
  PATH ; préfixer avec `export PATH="$HOME/.docker/bin:$PATH"`. Docker Desktop doit être lancé.
- **Après un changement de dépendances**, régénérer `requirements.txt` :
  `uv export --no-dev --no-hashes --no-emit-project --format requirements-txt -o requirements.txt`.
- **Tests visuels** : utiliser le plugin Chrome DevTools MCP (`new_page`, `take_screenshot`,
  `lighthouse_audit`, `performance_start_trace`). Lancer l'app de test avec
  `./deploy.sh --local --no-browser --skip-fetch --port 8001`, puis l'arrêter avec
  `./deploy.sh --stop`.

## Architecture (voir README.md pour le détail)

- `deploy.sh` : point d'entrée unique. Il utilise Docker s'il est disponible, sinon un venv ;
  il choisit un port libre et attend `/health`. Options : `--port --local --public --skip-fetch --stop --logs --rebuild`.
- `scripts/` :
  - `lib.sh` : fonctions communes ;
  - `data_getter.sh` : appels curl vers Open-Meteo, `--latest` ou `--backfill A B` ;
  - `geocode_appellations.sh` ;
  - `install_local.sh` et `run_local.sh` : mode sans Docker ;
  - `build_report.sh` : génère le rapport PDF avec pandoc et tectonic.
- `docker/entrypoint.sh` : calcule les indicateurs depuis la copie de secours, lance le serveur
  tout de suite et met à jour la dernière saison depuis l'API **en arrière-plan**. L'app
  recharge ses données quand `statut.json` change.
- `src/millesime/` :
  - `etl/` : extraction, transformation, pipeline (`python -m millesime.etl`) ;
  - `analytics/` : `score.py`, `analogues.py`, `backtest.py` ;
  - `web/` : FastAPI, Jinja2, `static/js/millesime.js` (ECharts) et `static/js/carte.js`
    (carte 3D MapLibre).
- **Données** :
  - Open-Meteo, modèle `era5_seamless` (`era5_land` n'a ni pluie ni évapotranspiration).
    Quota de 10 000 appels par jour ; une saison compte pour environ 13 appels.
  - `data/raw/` (ignoré par git) : un JSON par appellation et par saison.
  - `data/snapshot/daily.csv.gz` : **copie de secours versionnée**, utilisée hors connexion.
  - `config/appellations.csv` : les 21 appellations géocodées.
  - `config/millesimes_reference.csv` : notes Berry Bros. & Rudd (1991-2024), qui servent
    uniquement à la validation, et uniquement pour les appellations de rouge.
- **Ressources servies par l'app** (pas de CDN) : ECharts 5.5.1, MapLibre 5.24.1, les polices
  et les GeoJSON de la France. Seuls le fond OpenFreeMap et le relief AWS Terrain Tiles
  viennent d'internet, avec un repli local.

## Suivi (mettre à jour à chaque session)

### Fait au 17/12/2026

- PR #1 à #9 fusionnées dans `develop` : données et ETL, API, site, déploiement, CI, validation,
  démarrage immédiat avec mise à jour en arrière-plan, carte 3D, corrections de l'audit Chrome.
- **CI GitHub Actions verte** : qualité, Docker, et mode local sous Ubuntu, macOS et Windows.
- **Tests** : 47 tests pytest ; ShellCheck sans avertissement.
- **Audit Chrome DevTools** : Lighthouse 100/100/100 (accueil, fiche, Méthode) ; LCP 0,9 s.
- **Historique** : **1991-2026 complet** (756 saisons). La plage 1950-1990 est en cours,
  détachée de la session : `nohup bash logs/backfill_detache.sh >> logs/backfill.log 2>&1 &`.
  Elle reprend toute seule ; la relancer si elle s'arrête (quota ou erreurs réseau).
- **Branche `feature/docs`** (non fusionnée, checkout dans le worktree
  `/private/tmp/claude-501/s/235414255433/scratchpad/millesime-carte`) : README détaillé et
  `scripts/build_report.sh`. Elle attend les captures et le rapport. Si le worktree a disparu :
  `git worktree prune`, puis `git checkout feature/docs`.

### Reste à faire, dans l'ordre

1. Vérifier la fin de la récupération : `tail logs/backfill.log` et
   `find data/raw -name '*.json' | wc -l` (cible : 21 × 77 = 1 617).
2. Figer la copie de secours : `uv run python -m millesime.etl --update-snapshot`, puis
   commiter `data/snapshot/daily.csv.gz` (sur une branche, puis PR).
3. Refaire la validation (`uv run python -m millesime.analytics.backtest`) et, si besoin,
   ajuster `PARAMS` dans `analytics/score.py` sans surapprendre. Résultat provisoire sur
   2012-2024 : Spearman de 0,66 et 100 % de paires bien ordonnées à Bordeaux, Spearman de 0,16
   en Bourgogne.
4. Prendre les captures avec Chrome DevTools MCP et les placer dans `docs/img/`
   (dont `accueil.png`, référencée par le README).
5. Rédiger le rapport `docs/rapport/rapport.md`, puis le générer avec
   `bash scripts/build_report.sh`. Plan :
   1. Résumé.
   2. Problème business (primeurs, décision avant les notes, climat).
   3. Utilisateurs (persona, user stories, MVP).
   4. Solution (captures).
   5. Données et méthode, avec la validation.
   6. Industrialisation (Docker, Bash, réseau et permissions, portabilité, GitFlow, CI).
   7. Résultat phare : « 2026, un nouveau 2003 ? »
   8. Limites.

   Faits sourcés déjà trouvés : exportations de vins et spiritueux en 2025 de 14,3 Md€
   (FEVS, en baisse de 8 %) ; vendanges 24 jours plus tôt qu'en 1970 (ministère de la
   Transition écologique, indicateur INRAE). Les primeurs se vendent d'avril à juillet,
   en barriques, avant la mise en bouteille.
6. Fusionner `feature/docs`, puis faire la release : PR de `develop` vers `main` et tag `v1.0.0`.
7. Test final : `git clone` dans un dossier vierge, puis `./deploy.sh`, avec et sans Docker.
8. Envoi au prof : lien GitHub, README et PDF.
