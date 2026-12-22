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
- **Commits** en français, au format conventionnel (`feat(...)`, `fix(...)`, `docs:`), **sans
  mention d'IA** : pas de ligne `Co-Authored-By: Claude` (demande de Julien, 22/12).
- **Langue** : tout le texte de l'app, des docs et des commits est en français. Le design suit
  le skill `frontend-design` ; les palettes ont été validées avec le skill `dataviz`.
- **Avant chaque PR** :
  - `uv run ruff format src tests && uv run ruff check src tests && uv run pytest -q` ;
  - ShellCheck sur les scripts : `docker run --rm -v "$PWD:/mnt" -w /mnt koalaman/shellcheck:stable -x deploy.sh scripts/*.sh docker/entrypoint.sh tests/*.sh`.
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
  - `vendanges_beaune.sh` : régénère `config/vendanges_beaune.csv` (usage ponctuel, `deploy.sh` ne
    l'appelle pas) ;
  - `install_local.sh` et `run_local.sh` : mode sans Docker. Sans Python 3.12+ utilisable, `uv`
    (version figée dans le script) en installe un dans `.outils/` ;
  - `build_report.sh` : génère le rapport PDF avec pandoc et tectonic, ou Chrome à défaut
    (sur ce Mac, le tectonic de Homebrew est cassé : c'est Chrome qui sert).
- `docker/entrypoint.sh` : calcule les indicateurs depuis la copie de secours, lance le serveur
  tout de suite et met à jour la dernière saison depuis l'API **en arrière-plan**. L'app
  recharge ses données quand `statut.json` change.
- `src/millesime/` :
  - `etl/` : extraction, transformation, pipeline (`python -m millesime.etl`) ;
  - `analytics/` : `score.py`, `analogues.py`, `backtest.py`, `vendanges.py` (régression date de
    vendange ~ température d'avril à juillet à Meursault) ;
  - `web/` : FastAPI et Jinja2.
    - `static/css/` : `millesime.css` (socle : tokens, en-tête, boutons) puis une feuille par page
      (`accueil`, `fiche`, `vendanges`, `cave`, `methode`) ;
    - `static/js/vin.js` : le vin animé des ouvertures (WebGL, repli SVG), contrat en tête de fichier ;
    - `static/js/socle.js`, `classement.js`, `fiche.js` : en-tête et transitions, tri du classement, fiche ;
    - `static/js/millesime.js` : tapisserie et courbe de chaleur (ECharts) ;
    - `static/js/carte.js` : carte MapLibre en relief, « rosaces de saison » en SVG ;
    - `static/js/vendanges.js` : page `/vendanges` (grappe de 663 grains en Canvas 2D, récit au
      défilement en 8 étapes, musique Web Audio au clic) et bande d'appel de l'accueil. Il pilote la
      surface du vin par les événements `vin:profil` et `vin:onde` de `vin.js` ;
    - `static/js/cep.js` : le cep de chaque fiche (un cerne par saison) et son affiche PNG ;
    - `static/js/cave.js` : page `/cave`, sélection gardée en `localStorage` ;
    - `static/img/` : illustrations SVG originales (grappes, paysage, stades) ;
    - `locator.py` : carte de situation en SVG sur la page d'appellation.
- **Données** :
  - Open-Meteo, modèle `era5_seamless` (`era5_land` n'a ni pluie ni évapotranspiration).
    Quota de 10 000 appels par jour ; une saison compte pour environ 13 appels.
  - `data/raw/` (ignoré par git) : un JSON par appellation et par saison.
  - `data/snapshot/daily.csv.gz` : **copie de secours versionnée**, utilisée hors connexion.
  - `config/appellations.csv` : les 21 appellations géocodées.
  - `config/appellations_portraits.csv` : cépages, sols, surface, d'après Wikipédia (CC BY-SA).
  - `--update-snapshot` ne recalcule pas les indicateurs : lancer ensuite
    `uv run python -m millesime.etl`.
  - `config/millesimes_reference.csv` : notes Berry Bros. & Rudd (1991-2024), qui servent
    uniquement à la validation, et uniquement pour les appellations de rouge.
  - `config/vendanges_beaune.csv` : 663 dates de vendange, 1354-2018, Labbé et al. 2019 (CC BY 4.0,
    doi 10.5194/cp-15-1485-2019). La série s'arrête en 2018 : écrire « plus tôt que les 663 dates de
    la série », jamais « jamais vu depuis 1354 ». Si le fichier manque, le site tourne sans la page.
- **Ressources servies par l'app** (pas de CDN) : ECharts 5.5.1, MapLibre 5.24.1, les polices
  et les GeoJSON de la France. Seuls le fond OpenFreeMap et le relief AWS Terrain Tiles
  viennent d'internet, avec un repli local.

## Design : ce que Julien a validé ou rejeté

- Thème **vigne et vin** partout : le site d'origine a été jugé « trop fade ».
- **La lisibilité passe avant la décoration.** Des grains de raisin à la place des cases ont été
  essayés puis retirés (« ça manque de clarté »). Les graphiques restent plats.
- Couleurs de chaleur : vert (plus frais) → pourpre (plus chaud), 5 niveaux francs (tokens `--d-*`
  de `millesime.css`), communs à la tapisserie, au calendrier et aux rosaces.
- Refonte du 19/12 : la surface du vin est la tendance de la chaleur depuis
  1950, chaque goutte est une saison. Pas de pastilles 01/02/03, de mot coloré dans les titres ni de
  cartes arrondies empilées.
- Refonte du 22/12 (carte blanche de Julien, « le bouquet final ») : la grappe et le cep. Un grain ou
  un cerne est toujours une donnée, jamais un décor.
- Carte : le fond en relief plaît. Les colonnes 3D rouges ont été remplacées par les rosaces.

## Pièges connus

- CSS et JS sont en cache un jour. Leur URL porte une empreinte du contenu, calculée **au démarrage** :
  relancer l'app après un changement, ou recharger sans le cache (Cmd+Maj+R).
- Tester les clics avec la vraie souris (DevTools `click`), pas avec `dispatchEvent` : un clic sur
  la carte était cassé sans que les clics simulés le montrent.
- Mesurer au survol à la vraie souris : l'ancrage de défilement du navigateur peut décaler un dessin
  quand le texte voisin change de hauteur (d'où `overflow-anchor: none` sur `.cep`).
- `gh pr checks --watch` peut rendre un code 0 alors qu'un job est annulé : vérifier que les
  **10 jobs** sont `SUCCESS` avant de fusionner (`gh pr view N --json statusCheckRollup`).
- Linux : le mode local ne doit jamais exiger `sudo`, `curl`, `python3-venv` ou un Python récent.
  `tests/essai_linux.sh` le vérifie dans la CI sur Ubuntu 22.04 et 24.04, Debian 12 et Fedora.

## Suivi (mettre à jour à chaque session)

### Fait au 17/12/2026

- PR #1 à #24 fusionnées dans `develop`. **CI verte** : qualité, Docker, et mode local sous
  Ubuntu, macOS (`macos-15-intel`) et Windows.
- **Tests** : 55 tests pytest ; ShellCheck sans avertissement.
- **Données** : historique complet 1950-2026 (21 × 77 = 1 617 saisons), copie de secours
  comprise (PR #23). Plus aucune récupération en cours.
- **Score** : validation 1991-2024, Spearman 0,47 à Bordeaux (79 % de paires bien ordonnées),
  0,08 en Bourgogne (48 %, pas de signal). Bonus de déficit hydrique modéré (PR #11) et
  écart-type minimal de 2,5 jours pour la canicule (PR #17).
- **2026** : record de chaleur depuis 1950 dans les 21 appellations ; 2003 est le plus proche
  (10 sur 21). Bandol 67, Champagne 66, Muscadet 23.
- **Site** : accueil (carte, tapisserie, classement), page d'appellation illustrée (étiquette,
  cycle de la vigne, portrait, millésimes voisins en bouteilles, calendrier), `/cave`,
  `/methode`, API sous `/docs`.

### Fait au 20/12/2026

- Refonte visuelle publiée à la demande de Julien (PR #26), README et captures `docs/img/` fusionnés.
- `git clone` puis `./deploy.sh` testés sans Docker sur ce Mac, avec Python 3.13 et 3.14. Docker
  Desktop n'y est plus installé : le mode Docker est vérifié par la CI seulement.
- Rapport PDF publié (PR #29-#30), signé Julien Lassus et Hajar Sriri. Code inutilisé retiré
  (PR #31-#32) ; les branches fusionnées sont supprimées : il ne reste que `main` et `develop`.

### Fait au 22/12/2026

- **Dernière refonte** (PR #33) : page `/vendanges` « Six siècles », cep et affiche sur chaque fiche,
  bande d'appel sur l'accueil, section dans la page Méthode, menu mobile sur une ligne.
- Modèle : 9 jours par degré, r = -0,90, erreur moyenne 4,0 jours ; 2026 estimée au 16 août (7-25 août).
- Déploiement : `--skip-fetch` n'affiche plus le bandeau de panne ; `--stop` attend la fin du serveur.
- 66 tests ; Lighthouse 100/100/100 sur les cinq pages ; relu en clair, sombre,
  mobile, mouvement réduit et sans WebGL (Chrome seulement).
- `pyproject.toml` : Hajar Sriri ajoutée aux auteurs. README, captures et rapport PDF à jour.

- **Linux nu** (branche `fix/linux`) : `./deploy.sh` échouait sur Ubuntu 22.04, Debian 12 (Python trop
  ancien) et sans `curl`. Corrigé, et rejoué dans la CI par 5 jobs « Linux nu ».
- Historique de GitHub réécrit sans mention d'IA : tout clone antérieur au 22/12 est à refaire.

### Reste à faire, dans l'ordre

1. Test du déploiement par Hajar Sriri, puis relecture du rapport PDF par Julien et Hajar. Après une
   correction de `rapport.md` : `bash scripts/build_report.sh`.
2. Tester la refonte sous Firefox (Safari validé par Julien le 22/12).
3. Tag `v1.0.0` sur `main` après la relecture.
4. Envoi au prof : lien GitHub, README et PDF.
