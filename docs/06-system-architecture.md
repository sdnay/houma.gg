# System Architecture

## Architecture cible

Monorepo recommande :

```text
apps/
  web/                 # Plateforme pro
  desktop/             # ARAM companion
services/
  api/                 # API produit
  ingest/              # Pipelines ingestion
  ml-api/              # Serving modeles
  workers/             # Jobs async
packages/
  domain/              # Types et logique domaine LoL
  ui/                  # Design system
  config/              # Config partagee
  telemetry/           # Logs/metrics/tracing
ml/
  notebooks/           # Exploration controlee
  training/            # Code entrainement
  features/            # Feature pipelines
  evaluation/          # Backtests et rapports
infra/
  docker/
  terraform/
docs/
```

## Stack recommandee

### Web

- React 19 avec Vite pour la surface analyste interactive.
- TypeScript strict.
- Design system interne.
- Auth organisationnelle.
- RBAC.

Le frontend est organise par features. La logique domaine partagee ne doit pas vivre dans les composants React et reste dans `packages/domain`.

### Desktop

- Tauri + React + TypeScript.
- Rust pour acces systeme local si necessaire.
- SQLite local pour cache personnel.
- LCU/live client integration isolee dans un module auditable.

### Backend

- API produit TypeScript avec Fastify.
- PostgreSQL comme base principale.
- Redis pour cache et queues legeres.
- Object storage pour datasets, manifests et exports.
- Event-driven workers pour ingestion et model runs.

L'API utilise des migrations SQL versionnees et une isolation tenant imposee dans PostgreSQL par Row Level Security. Les traitements ML restent dans des services Python separes.

### ML/Data

- Python.
- Polars/Pandas selon volume.
- scikit-learn, XGBoost/LightGBM, PyTorch selon besoin.
- Feature store leger au debut, evolutif.
- MLflow ou equivalent pour experiment tracking.

## Boundaries

### API Produit

Responsable :

- auth ;
- organizations ;
- permissions ;
- CRUD metier ;
- orchestration predictions ;
- audit logs.

Ne doit pas :

- contenir de logique ML lourde ;
- stocker de secrets client ;
- faire de scraping ad hoc.

### Data Platform

Responsable :

- ingestion ;
- normalisation ;
- versioning ;
- quality checks ;
- dataset generation.

Implementation actuelle : `services/ingest`, service Python/uv. Il ecrit avec le role PostgreSQL limite `lol_ingest` dans `riot_static` et dans les schemas Match-V5. Les payloads avec identifiants vivent dans `riot_match_private`; l'API produit consomme uniquement `riot_static` et `riot_match` en lecture seule.

### ML Platform

Responsable :

- training ;
- evaluation ;
- serving ;
- model cards ;
- drift monitoring.

### Agent Layer

Responsable :

- explication ;
- orchestration ;
- reporting ;
- interaction conversationnelle.

Ne doit pas :

- devenir source unique de verite ;
- contourner les modeles ;
- inventer les resultats.

## Observabilite

Chaque service critique doit exposer :

- logs structures ;
- metrics ;
- traces pour appels longs ;
- data freshness ;
- model version ;
- job status ;
- erreurs utilisateur comprehensibles.

## Environnements

- local ;
- development ;
- staging ;
- production.

Production doit exiger :

- secrets manager ;
- migrations controlees ;
- backup ;
- monitoring ;
- runbooks ;
- alerting ;
- controles d'acces.
