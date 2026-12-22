---
title: "Millésime : juger un millésime avant les critiques"
subtitle: "Ingénierie du code et initiation au DevOps, Master 2 MoSEF, Université Paris 1"
author:
  - "Julien Lassus"
  - "Hajar Sriri"
date: "Décembre 2026"
---

# Résumé

Millésime est une application web qui juge la saison viticole de 21 appellations françaises à
partir de la seule météo, du 1er avril au 30 septembre. Pour chacune, elle calcule des
indicateurs viticoles, les compare à la normale 1991-2020, en tire un score sur 100 et nomme les
trois saisons passées les plus proches. Elle s'adresse à une acheteuse en primeur, qui doit
s'engager avant de connaître les notes des critiques.

Pour prendre du recul, une page remonte **six siècles** : les 663 dates de vendange de Beaune connues
entre 1354 et 2018. La vendange y a gagné 13 jours depuis 1988, et celle de 2026 y est estimée au
16 août, plus tôt que toutes les dates de la série.

L'application se déploie avec deux commandes, `git clone` puis `./deploy.sh`, sous macOS, Linux
et Windows (Git Bash), avec ou sans Docker.

Code source : <https://github.com/Julien-Lassus/millesime>

# Le problème business

## Acheter avant de savoir

Les grands vins, à Bordeaux en particulier, se vendent *en primeur* : d'avril à juillet qui
suivent les vendanges, alors que le vin est encore en barriques. L'acheteur paie tôt un vin
livré bien plus tard. Il doit décider quoi acheter, en quelle quantité et à quel prix, avec peu
d'information sur la qualité de l'année.

L'enjeu économique est important : la France a exporté pour 14,3 milliards d'euros de vins et
spiritueux en 2025, en recul d'environ 8 % (Fédération des exportateurs de vins et spiritueux,
[reprise par Pleinchamp](https://www.pleinchamp.com/actualite/en-2025-les-exportations-de-vins-et-spiritueux-en-recul-de-7-9-a-14-3-milliards-d-euros)).
Dans un marché qui se contracte, un stock mal choisi coûte cher.

## Un climat qui brouille les repères

En moyenne, dans les vignobles suivis, les vendanges ont lieu 24 jours plus tôt que dans les
années 1970
([ministère de la Transition écologique](https://www.ecologie.gouv.fr/politiques-publiques/impacts-du-changement-climatique-agriculture-foret)).
L'expérience accumulée sur un vignoble décrit de moins en moins bien ses saisons actuelles. Il
faut un repère chiffré : cette année est-elle ordinaire pour cette appellation ? À quoi
ressemble-t-elle ?

## La question posée

> Au lendemain des vendanges, quelles appellations ont eu une bonne saison, lesquelles faut-il
> surveiller, et à quels millésimes connus celle-ci ressemble-t-elle ?

La météo n'est pas la qualité du vin : le travail à la vigne et au chai compte aussi. L'outil ne
remplace pas la dégustation. Il sert à **préparer** la campagne : répartir un budget indicatif et
choisir les appellations à déguster en priorité.

# Les utilisateurs

**Persona.** Claire achète les vins d'un réseau de cavistes. En avril, elle répartit son budget de
primeurs entre plusieurs régions. Elle connaît les grands millésimes de mémoire, mais pas la
météo détaillée de chaque vignoble.

| Réf. | En tant que | je veux | afin de | Réponse dans l'application |
|--|---|----|----|----|
| US1 | acheteuse | le classement du dernier millésime | répartir mon budget | page d'accueil |
| US2 | acheteuse | les saisons passées qui ressemblent | m'appuyer sur ce que je connais | millésimes voisins |
| US3 | acheteuse | les écarts à la normale | comprendre le verdict | fiche d'appellation |
| US4 | acheteuse | l'évolution de l'appellation | mesurer le risque à long terme | historique, cep, « Six siècles » |
| US5 | analyste | une API documentée | réutiliser les données | `/docs`, export CSV |
| US6 | acheteuse | répartir un budget fictif | préparer la campagne | « Ma cave en primeur » |

Le **produit minimum viable** couvrait US1 à US3 : récupérer la météo, calculer les indicateurs et
afficher un classement. La carte en relief, l'historique long et la validation sont venus ensuite,
un incrément à la fois.

# La solution

![La page d'accueil : le millésime de l'année en une phrase](../img/accueil.png){width=100%}

La page d'accueil répond d'abord en une phrase : ce que la saison a d'exceptionnel et à quelle
année elle ressemble. La surface du vin y suit la tendance de la chaleur depuis 1950, et chaque
goutte est une saison. Vient ensuite le classement, que l'on peut filtrer par région et trier. Une carte en relief place une rosace par appellation, dont les six
pétales disent, mois par mois, l'écart de température à la normale. Elle permet de rejouer les
saisons passées.

![La carte en relief](../img/carte.png){width=100%}

La fiche d'une appellation explique le score : les points apportés ou retirés par chaque facteur,
les trois millésimes voisins et chaque indicateur à côté de sa normale.

![La fiche d'une appellation](../img/fiche.png){width=100%}

La fiche présente aussi le **portrait** de l'appellation (cépages, sols, surface, situation) et la
**saison jour par jour** : on y voit d'un coup d'œil les canicules, les pluies et les gels.

Plus bas, le **cep** résume l'histoire du lieu : toutes les saisons depuis 1950, comme les cernes d'un
tronc coupé. Le cœur est vert, l'écorce pourpre : le réchauffement se voit sans lire un chiffre. Le
dessin se télécharge en affiche.

![Le cep de Pauillac : 77 saisons, de 1950 au cœur à 2026 sous l'écorce](../img/cep.png){width=100%}

La page **« Six siècles »** replace ces 77 saisons dans une histoire bien plus longue. Une grappe de
663 grains, un par vendange de Beaune, s'égrène au défilement et devient un graphique. Le lecteur suit
la tendance, les années précoces, puis la rupture de 1988. La série s'écoute aussi : une note par
année, plus aiguë quand la vendange est précoce.

![« Six siècles » : la grappe s'égrène, chaque grain rejoint son année](../img/vendanges.png){width=100%}

Enfin, **« Ma cave en primeur »** conclut la démarche de Claire : elle répartit un budget entre les
appellations retenues, voit le score moyen pondéré, la concentration par région et la part placée
sur des saisons difficiles, puis exporte le tout en CSV. C'est une simulation : aucune commande,
aucun prix inventé.

![Ma cave en primeur](../img/cave.png){width=100%}

Le même service expose une API JSON documentée, et la page « Méthode » affiche la formule, sa
validation et ses limites.

# Données et méthode

## Les données

- **Météo** : [Open-Meteo](https://open-meteo.com/), API historique sans clé, modèle
  `era5_seamless` (réanalyses ERA5 et ERA5-Land). Cinq variables quotidiennes par appellation.
- **Communes** : [geo.api.gouv.fr](https://geo.api.gouv.fr/).
- **Vendanges de Beaune** : premier jour des vendanges de 1354 à 2018,
  [Labbé et al., 2019](https://doi.org/10.5194/cp-15-1485-2019), en accès libre (CC BY 4.0).
- **Portraits des appellations** : articles de [Wikipédia](https://fr.wikipedia.org/) (CC BY-SA 4.0).
- **Notes de référence** : [Berry Bros. & Rudd](https://www.bbr.com/vintage-chart), utilisées
  uniquement pour valider le score.

Le quota gratuit d'Open-Meteo (10 000 appels par jour, environ 13 par saison) interdit de tout
retélécharger à chaque déploiement. L'historique est donc récupéré une fois par un script Bash,
qui reprend où il s'est arrêté, puis figé dans une **copie de secours versionnée**. Au démarrage,
seule la dernière saison est mise à jour, et l'application fonctionne même sans réseau.

## Indicateurs et score

Chaque saison est résumée par l'indice de Huglin (chaleur utile à la vigne), les jours à 35 °C ou
plus, les jours de gel en avril-mai, la pluie de la saison et de septembre, le déficit en eau de
l'été et la fraîcheur des nuits de septembre. Chaque indicateur est exprimé en écarts-types par
rapport à la normale 1991-2020 **de l'appellation** : un été chaud à Chablis et à Bandol se
comparent sur la même échelle.

Le score part de 50, une saison ordinaire. La chaleur ajoute des points jusqu'à un optimum puis
en retire ; la canicule, le gel et la pluie en retirent ; un septembre sec et un déficit en eau
modéré en ajoutent. Ce dernier point suit la littérature : à Bordeaux, la qualité des rouges
dépend fortement d'un stress hydrique modéré
([van Leeuwen et al., 2009](https://doi.org/10.20870/oeno-one.2009.43.3.798)).

La formule est **réglée à la main et non apprise** : avec quelques dizaines de saisons par
appellation, un modèle apprendrait surtout du bruit.

Les **millésimes voisins** sont les trois saisons complètes de la même appellation les plus
proches (distance euclidienne sur les écarts à la normale).

## Validation

Le score moyen d'une région est comparé aux notes de rouge de Berry Bros. & Rudd de 1991 à 2024
(34 millésimes). La corrélation de rang (Spearman) vaut 1 pour un classement identique et 0 pour
aucun lien. Le taux de paires bien ordonnées oppose chaque millésime noté 9 ou 10 à chaque
millésime noté 6 ou moins ; le hasard donne 50 %.

| Région | Spearman | Paires bien ordonnées | Score moyen : excellents | moyens ou faibles |
|---|--:|--:|--:|--:|
| Bordeaux | 0,47 | 79 % | 58 | 39 |
| Bourgogne | 0,08 | 48 % | 40 | 42 |

**Le score porte une information à Bordeaux, pas en Bourgogne.** À Bordeaux, il classe les grands
millésimes devant les faibles près de quatre fois sur cinq, avec une corrélation moyenne. En
Bourgogne, il ne fait pas mieux que le hasard. Deux explications possibles, non vérifiées : la
Bourgogne n'est représentée ici que par Gevrey-Chambertin (les notes portent sur les rouges), et une maille météo de 11 à 25 km ne voit
pas les différences entre parcelles.

Pendant le projet, nous avons ajouté le bonus de déficit hydrique modéré (Spearman à Bordeaux de
0,41 à 0,47). Ce choix a été fait en regardant ces mêmes notes : le gain n'est donc pas une preuve
indépendante. Son poids n'a pas été optimisé.

## Six siècles de vendanges

La date des vendanges est un thermomètre ancien : plus le printemps et le début de l'été sont chauds,
plus le raisin mûrit tôt. La série de Beaune, tirée des archives de la ville, compte 663 dates (1460
et 1571 manquent). Nos moyennes retrouvent celles des auteurs : 28 septembre de 1354 à 1987,
15 septembre de 1988 à 2018. Sur les 31 vendanges commencées avant le 12 septembre, 8 datent des
16 dernières années de la série.

La série s'arrête en 2018. Pour les années suivantes, nous estimons la date par une régression
linéaire sur la température moyenne d'avril à juillet à Meursault, à 7 km de Beaune.

| Modèle (69 années, 1950-2018) | Valeur |
|---|--:|
| Effet d'un degré de plus | 9 jours plus tôt |
| Corrélation | −0,90 |
| Erreur moyenne (chaque année prédite sans avoir servi au calcul) | 4,0 jours |
| Vendange 2026 estimée | **16 août** (7 au 25 août à 90 %) |

L'estimation 2026 est une **extrapolation** : 19,4 °C d'avril à juillet, contre 18,3 °C au plus dans
les années apprises. Rien ne garantit que la relation reste droite au-delà. Nous l'affichons avec son
intervalle et cette réserve, et elle n'entre pas dans le score.

# Industrialisation

## Un déploiement en une commande

```bash
git clone https://github.com/Julien-Lassus/millesime.git
cd millesime
./deploy.sh
```

`deploy.sh` détecte le système, utilise Docker s'il répond et un environnement virtuel Python
sinon, choisit un port libre, attend que `/health` réponde et ouvre le navigateur. Si la machine n'a
pas de Python assez récent, il en installe un dans le dossier du projet. Les options
`--stop`, `--logs`, `--port`, `--local`, `--public`, `--skip-fetch` et `--rebuild` couvrent
l'exploitation courante.

| Script | Rôle |
|---|---|
| `deploy.sh` | point d'entrée unique |
| `scripts/data_getter.sh` | récupération des saisons avec `curl` ou `wget`, reprise après quota |
| `scripts/geocode_appellations.sh` | coordonnées des communes |
| `scripts/vendanges_beaune.sh` | dates de vendange de Beaune, à partir du supplément de l'article |
| `scripts/install_local.sh`, `run_local.sh` | mode sans Docker |
| `scripts/build_report.sh` | génération de ce rapport |
| `docker/entrypoint.sh` | démarrage du conteneur et mise à jour en arrière-plan |

## Docker, réseau et permissions

- Image `python:3.12-slim`, disponible pour les processeurs Intel, AMD et ARM.
- Application exécutée par un **utilisateur système sans privilèges** ; le code appartient à
  `root` et n'est pas modifiable par elle.
- Port publié sur `127.0.0.1` seulement ; `--public` l'ouvre au réseau local, sur demande.
- Aucun secret ni clé d'API.
- `HEALTHCHECK` sur `/health`, et arrêt propre grâce à `docker run --init` et `exec`.
- Le serveur démarre immédiatement ; la mise à jour depuis l'API se fait en arrière-plan. Une API
  lente ne bloque jamais le déploiement.

## Portabilité

Les scripts restent compatibles avec Bash 3.2, la version livrée par macOS. Les différences entre
`date` BSD et GNU sont gérées, les fins de ligne LF sont imposées par `.gitattributes` pour
Windows, et les chemins sont convertis avec `cygpath` sous Git Bash.

Sous Linux, le déploiement ne demande ni `sudo`, ni Python récent, ni accès à Docker. Beaucoup de
distributions en service ont un Python antérieur à 3.12, ou n'ont pas le module `venv` : `uv` installe
alors Python 3.12 dans le dossier du projet, sans toucher au système.

## Organisation : GitFlow et intégration continue

Chaque incrément a sa branche `feature/*` ou `fix/*`, fusionnée dans `develop` par pull request ;
`main` est protégée et reçoit les versions. À chaque push sur `develop` ou `main` et à chaque pull
request, GitHub Actions vérifie :

- la qualité : `ruff`, `pytest` et ShellCheck ;
- le déploiement Docker, par `./deploy.sh` comme le ferait un correcteur ;
- le déploiement sans Docker sous **Ubuntu, macOS et Windows** ;
- les trois commandes ci-dessus sur des Linux nus (**Ubuntu 22.04 et 24.04, Debian 12, Fedora**), avec un
  compte sans droits administrateur.

L'audit Lighthouse de Chrome donne 100 sur 100 en accessibilité, bonnes pratiques et
référencement sur l'accueil, la fiche, « Six siècles », « Ma cave » et la page Méthode. Les nouvelles
animations sont écrites en JavaScript natif : elles n'ajoutent ni dépendance, ni téléchargement au
démarrage. Elles se figent si le système demande de réduire les mouvements.

# Résultat : 2026, un nouveau 2003 ?

| Moyenne des 21 appellations | Normale 1991-2020 | 2003 | 2026 |
|---|--:|--:|--:|
| Indice de Huglin (°C·j) | 1 849 | 2 234 | **2 551** |
| Jours à 35 °C ou plus | 1,6 | 10,5 | **15,4** |
| Pluie d'avril à septembre (mm) | 407 | 323 | **254** |
| Pluie de septembre (mm) | 73 | 55 | **19** |
| Bilan hydrique juin-août (mm) | -222 | -311 | **-404** |
| Score Millésime | 45 | 52 | 45 |

2003 reste le repère le plus proche, mais 2026 va plus loin sur chaque indicateur : plus chaud,
plus caniculaire et plus sec. Les 21 appellations y battent leur record de chaleur de la période
étudiée. La comparaison avec 2003 donne une direction, pas un équivalent.

Le recul de six siècles dit la même chose. À Beaune, la vendange la plus précoce de la série est celle
de 2003, le 19 août. Pour 2026, le modèle place le 16 août au centre de son intervalle : un nouveau
record est probable, pas certain.

Pour Claire, la lecture est la suivante :

- **À déguster en priorité** : Bandol (67) et Champagne (66), puis Alsace et Châteauneuf-du-Pape (59).
- **Prudence** : douze appellations sont « Moyen » et cinq « Difficile ». Le Muscadet obtient 23
  et Pauillac 30, à cause surtout de la canicule.
- **Attention à la confiance** : la validation ne porte que sur les rouges de Bordeaux et de
  Bourgogne, et elle n'est concluante qu'à Bordeaux. Pour les autres vignobles, et pour les blancs,
  le score est une description de la saison, pas une prévision de qualité.

# Limites et suites

- **La météo seule** : ni sols, ni cépages, ni choix du vigneron, ni maladies observées.
- **Un point par appellation** et une maille de 11 à 25 km.
- **Événements rares** : là où les jours à 35 °C sont presque absents de la normale, l'écart en
  écarts-types explosait (Muscadet 2026 : 0 sur 100). Un écart-type minimal de 2,5 jours, la
  médiane des 21 appellations, borne désormais cet effet. Ce seuil reste un choix.
- **Formule réglée à la main**, validée sur un petit échantillon et un seul guide.
- **Une seule ville pour six siècles** : Beaune ne dit rien des autres vignobles, et les dates après
  2018 sont des estimations.
- **Suites possibles** : plusieurs points par appellation, dates de vendange observées après 2018,
  plusieurs guides de référence, déploiement sur un serveur avec mise à jour quotidienne pendant la saison.
