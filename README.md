# Millésime

> Juger un millésime avant les critiques : la météo de la saison de chaque appellation française,
> comparée à 75 ans d'historique.

🚧 Projet en cours de développement (Master MoSEF — Ingénierie du code, rendu le 23/12/2026).
La documentation complète (déploiement, architecture, choix techniques) arrive avec la v1.0.0.

## Démarrage rapide

```bash
git clone <url-du-depot>
cd millesime
./deploy.sh
```

## Sources de données

- Météo : [Open-Meteo.com](https://open-meteo.com/) — réanalyse ERA5 / ERA5-Land (Copernicus), licence CC BY 4.0.
- Coordonnées des communes : [geo.api.gouv.fr](https://geo.api.gouv.fr/) (Etalab, Licence Ouverte).
