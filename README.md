# Houma.gg

Plateforme professionnelle d'intelligence competitive League of Legends.

Ce repository porte deux surfaces produit liees :

- une application desktop personnelle orientee ARAM, connectee localement au client LoL de maniere propre ;
- une plateforme web professionnelle pour staffs, clubs et analystes, centree sur la data, la draft, la prediction, la preparation adversaire, Fearless Draft, les builds contextuels et les agents specialises LoL.

Le projet n'est pas cadre comme un MVP jetable. Les livraisons doivent etre phasees, mais chaque brique doit etre concue avec des standards produit, data, securite et recherche solides des le depart.

## Lecture obligatoire

Avant toute implementation, lire dans cet ordre :

1. [AGENTS.md](AGENTS.md)
2. [docs/INDEX.md](docs/INDEX.md)
3. [docs/00-product-charter.md](docs/00-product-charter.md)
4. Le document specialise correspondant a la tache en cours.

## Intentions fortes

- Construire un outil d'aide a la decision, pas un outil de triche.
- Combiner data massive, modeles statistiques/ML/deep learning, simulation et agents IA specialises.
- Distinguer clairement prediction probabiliste, recommandation strategique et explication.
- Traiter les comptes secondaires de joueurs comme une donnee sensible, privee, sourcee et auditable.
- Garder le produit compatible avec les politiques Riot, les regles esport et les attentes des equipes professionnelles.

## Carte des documents

- [Product Charter](docs/00-product-charter.md) : vision, principes, non-objectifs.
- [Product Requirements](docs/01-product-requirements.md) : modules produit attendus.
- [LoL Domain Intelligence](docs/02-domain-lol-intelligence.md) : concepts LoL, draft, Fearless, meta.
- [Data Governance And Sources](docs/03-data-governance-and-sources.md) : sources, schema conceptuel, confidentialite.
- [ML Research Program](docs/04-ml-research-program.md) : axes scientifiques, algorithmes, evaluation.
- [Agent System](docs/05-agent-system.md) : agents specialises LoL et limites.
- [System Architecture](docs/06-system-architecture.md) : architecture cible web, desktop, API, data, ML.
- [Security Compliance](docs/07-security-compliance.md) : securite, privacy, Riot, anti-cheat boundaries.
- [Delivery Standards](docs/08-delivery-standards.md) : best practices de developpement.
- [Decision Log](docs/09-decision-log.md) : decisions structurantes.
- [Open Questions](docs/10-open-questions.md) : questions a trancher.
- [Development Roadmap](docs/12-development-roadmap.md) : ordre de developpement, jalons et criteres de sortie.
- [API And Data Foundation](docs/13-api-data-foundation.md) : backend, PostgreSQL, RLS et migrations.
- [Riot Static Ingestion](docs/14-riot-static-ingestion.md) : Data Dragon, qualite et freshness.
- [Riot Match Ingestion](docs/15-riot-match-ingestion.md) : Match-V5, privacy et timelines.
- [Draft Dataset](docs/16-draft-dataset.md) : export reproductible pour statistiques et ML.
- [Draft Sessions](docs/17-draft-sessions.md) : sessions tenant, ordre, revisions et audit.
- [Web Authentication](docs/18-web-authentication.md) : OIDC/PKCE et session tenant.
- [Statistical Intelligence](docs/19-statistical-baselines.md) : meta, interactions, comfort et prochaine action.
- [Model Evaluation](docs/20-model-evaluation.md) : splits temporels, calibration et gates.
- [Draft Intelligence](docs/21-draft-intelligence.md) : prochaine action conditionnee et branches Top 3.
- [Full Fearless Series](docs/22-full-fearless-series.md) : capital champion et First Selection.
- [Draft Outcome Model](docs/23-draft-outcome-model.md) : baseline complete-draft et gate de promotion.
- [Draft Search, Series And Gameplans](docs/24-draft-search-series-gameplans.md) : Top 3, BO3/BO5 et items contextuels.
- [Advanced ML Experiments](docs/25-advanced-ml-experiments.md) : gates Phase 7, Transformer, GCN, causal et expectimax.
- [Specialized Agent Reports](docs/26-specialized-agent-reports.md) : agents, preuves, prompts et evaluations.
- [Desktop ARAM Companion](docs/27-desktop-aram-companion.md) : Tauri, LCU/Live Client, SQLite et securite.
- [Operational Readiness](docs/28-operational-readiness.md) : Phase 10, identite locale, preflight et gates production.
- [Tenant Data Operations](docs/29-tenant-data-operations.md) : sources revues, file Match-V5 et droits tenant expirables.
- [Match Data Explorer](docs/30-match-data-explorer.md) : compositions, timelines et quality reports tenant.
- [Configuration de la cle Riot API](docs/31-riot-api-key-setup.md) : recuperation, installation locale et verification sans divulgation.
- [Club-First Automation](docs/32-club-first-automation.md) : onboarding sans configuration staff, roster esports et analytics automatiques.
- [Matchday Intelligence](docs/33-matchday-intelligence.md) : catalogue regional, calendrier pro, Match Center et contrats de direct.
- [Open Esports Data](docs/34-open-esports-data.md) : socle sans fournisseur payant obligatoire, Oracle's Elixir, PandaScore, Riot API et LCU local.
- [Win Scenario Intelligence](docs/35-win-scenario-intelligence.md) : objectif victoire, scenarios, win/lose conditions, fenetres de play et moteur d'items.
- [Registre Public Des Comptes Pro](docs/36-public-pro-account-registry.md) : comptes publics attestes, projection privee et declenchement Riot automatique.

## Sources externes a revalider regulierement

- Riot Developer Portal - LoL APIs: https://developer.riotgames.com/docs/lol
- Riot General Policies: https://developer.riotgames.com/policies/general
- Riot API Terms: https://support-developer.riotgames.com/hc/en-us/articles/22698917218323-API-Terms-and-Conditions
- LoL Esports Fearless Draft 2025: https://lolesports.com/en-GB/news/fearless-draft-takes-over-2025
- LoL Esports 2026 Season Start: https://lolesports.com/news/season-start-2026-lol-esports

Derniere revalidation contextuelle : 2026-07-13.

## Etat De L'implementation

Les phases techniques 0 a 9 de la roadmap sont implementees. La Phase 10 de mise en exploitation est active : l'identite locale et le tenant sont valides, tandis que les donnees Riot/esport autorisees, l'infrastructure de production et le SDK de packaging Windows restent explicitement gates.

La surface web inclut :

- un monorepo `pnpm` ;
- `apps/web`, application React/Vite de Draft Room ;
- routes Draft Room, Champions, Meta Intelligence, Data Explorer, Agents et Administration ;
- `packages/domain`, contrats TypeScript partages pour la draft ;
- un premier workflow interactif desktop, tablette et mobile ;
- les portraits champions officiels Riot Data Dragon `16.13.1` ;
- le catalogue complet de 173 champions avec recherche et filtres ;
- un client HTTP/SWR avec etat de disponibilite API ;
- exploration Match-V5 tenant avec filtres, portraits Riot, inventaires, timeline et qualite ;
- lint, typecheck, tests et build de production.

La fondation backend inclut :

- `services/api`, API Fastify en TypeScript strict ;
- PostgreSQL 17 local via Docker Compose ;
- migrations SQL versionnees et checksumees ;
- modele organization/team/player/account/evidence/audit ;
- isolation tenant RLS et matrice RBAC initiale ;
- verification JWT/OIDC provider-agnostic et refus ferme ;
- Keycloak local loopback avec PKCE S256, audience API et tenant proprietaire valide ;
- routes authentifiees equipes, joueurs, comptes lies et audit ;
- health checks live/ready et tests d'integration PostgreSQL.

La fondation data inclut :

- `services/ingest`, service Python 3.11 gere par `uv` ;
- registre PostgreSQL `riot_static` en lecture seule pour l'API ;
- ingestion Data Dragon versionnee, checksums et manifests ;
- quality gates persistants avant activation des snapshots ;
- snapshots champions/objets par patch et locale ;
- synchronisation officielle `16.13.1/en_US` validee et idempotente ;
- client Riot Match-V5 avec retry et respect de `Retry-After` ;
- stockage brut prive et tables match curatees sans identifiants joueurs ;
- ingestion explicite idempotente et API match organisationnelle ;
- registre tenant de sources autorisees, file bornee et acces match expirable ;
- bans et timelines normalises avec rapports de qualite persistants ;
- API paginee pour achats, combats et autres evenements allowlistes.
- recalcul automatique de Meta apres ingestion de nouvelles parties eligibles ;
- catalogue esports global, historique de roster et liaison tenant du club principal ;
- connecteur PandaScore exploite cote plateforme pour catalogue, rosters et calendrier ;
- ingestion Oracle's Elixir publique avec historique pro, compositions et drafts ordonnees ;
- sessions de draft persistantes, tenant-isolees, revisionnees et auditees ;
- saisie contrainte par l'ordre standard des 20 picks/bans et annulation tracable.
- client web OIDC/PKCE sans secret navigateur et chargement des sessions tenant.
- creation, selection et saisie revisionnee des drafts depuis la War Room.
- rattachement au roster tenant et cycle de vie completion/archivage audite.
- baseline statistique champion/patch/role versionnee et lissee ;
- priorites pick/ban/meta, synergies et counters regularises ;
- comfort pools et styles d'equipe prives sans PUUID analytique ;
- prediction de prochaine action limitee aux drafts manuelles explicites ;
- backtests temporels, calibration, model cards et gates de promotion ;
- API analytique `report:read` et vue Meta sans donnees fictives.
- War Room connectee a la baseline de prochaine action pour les sessions reelles ;
- exclusion et renormalisation des champions deja drafts ;
- Top 3 de branches probabilistes sourcees, sans fausse probabilite de victoire.
- series Full Fearless versionnees, tenant-isolees et auditees ;
- capital champion global avec portraits Riot et blocage serveur ;
- First Selection 2026 separe du side de la carte.
- outcome model logistique L2 avec backtest temporel et anti-leakage ;
- registre de modeles refusant tout serving sans evaluation `passed`.
- recherche Top 3 de drafts completes et strategie BO3/BO5 Full Fearless ;
- gameplans d'item sets finaux contextualises sans ordre d'achat invente ;
- 706 icones items Riot locales et manifeste Data Dragon schema 2.
- registre Phase 7 avec bootstrap temporel, drift, couts et rollback ;
- candidats hierarchique, Transformer, GCN, expectimax, calibration et causal.
- administration web des equipes, joueurs, comptes, membres, invitations et audit ;
- reprise de batch par lease/checkpoint et scheduler de freshness avec alertes dedupliquees ;
- agents Meta, Scout, Draft et Build avec preuves hashees, prompts versionnes et evaluation contractuelle ;
- `apps/desktop`, companion Tauri/React ARAM avec overlay natif `HWND_TOPMOST`, modules deplacables/masquables, bridge local read-only, observation automatique, cache SQLite et mode degrade ;
- 51 migrations appliquees, avec registre officiel de 494 versions Data Dragon, catalogue mondial, calendrier pro, registre de comptes source, couverture SoloQ par joueur, attribution au participant local, resolution Riot Account-V1, decouverte Match-V5 bornee, projection automatique des rosters club/adversaires, watchlist de scouting et donnees pro publiques.
- registre HTTPS des comptes pro explicitement publies, avec attestation, preuve, SHA-256, conflits d'attribution et projection tenant automatique.
- connecteur Leaguepedia ouvert par defaut, limite aux Riot IDs complets et confirmes ensuite par Riot Account-V1.

## Demarrage Local

Creer d'abord `.env` depuis `.env.example`, puis remplacer tous les mots de passe locaux.

```bash
pnpm install
pnpm services:up
pnpm db:migrate
pnpm organization:create
pnpm readiness:local
pnpm dev
```

L'application est alors disponible sur `http://127.0.0.1:4173/`.

Backend local, dans un second terminal :

```bash
pnpm dev:api
```

L'API est disponible sur `http://127.0.0.1:4100/`.

Bootstrap controle d'une premiere organisation, apres avoir renseigne les variables `BOOTSTRAP_*` de `.env.example` :

```bash
pnpm organization:create
```

Reporter l'identifiant retourne dans `VITE_ORGANIZATION_ID`, puis redemarrer le frontend. Le fournisseur local est disponible sur `http://127.0.0.1:8180/`; il est reserve au developpement et ne doit pas etre utilise en production.

Preflight local sans affichage de secrets :

```bash
pnpm readiness:local
```

Le statut attendu avant configuration Riot est `local_ready`. Une cle Riot autorisee fait passer le controle de credential, sans valoir a elle seule validation des sources ou readiness production.

Synchronisation Data Dragon explicite :

```bash
pnpm data:sync:ddragon -- --version 16.13.1 --locale en_US
```

Regeneration du catalogue et des portraits web :

```bash
pnpm data:sync:web-assets -- --version 16.13.1 --locale en_US
```

Controle de freshness Data Dragon :

```bash
pnpm data:check:freshness -- --locale en_US
pnpm data:scheduler:once
```

Worker serveur permanent recommande :

```bash
pnpm platform:automation:watch
```

Ce processus traite le registre et la freshness Data Dragon, la decouverte des clubs, les rosters lies, la file Riot autorisee et les baselines Meta. Les commandes ciblees ci-dessous restent des outils d'exploitation et de diagnostic, jamais des actions demandees au staff.

Ingestion Match-V5 explicite, apres configuration serveur de `RIOT_API_KEY` :

```bash
pnpm riot:key:verify
```

```bash
pnpm data:sync:match -- --region europe --match-id EUW1_7123456789
```

Cette commande directe alimente le catalogue curateur interne sans accorder de droit produit. Pour un acces tenant, enregistrer puis approuver la source dans Administration / Data operations, soumettre les match IDs et executer le worker borne :

```bash
pnpm data:ingest:organization-queue -- --max-jobs 25
```

Ce worker reconstruit aussi les baselines Meta devenues obsoletes ; aucune commande analytique n'est demandee au staff.

Synchronisation ciblee de diagnostic d'un club esports, apres configuration du credential fournisseur serveur :

```bash
pnpm data:sync:esports-team -- --team karmine-corp
```

Backfill borne par manifeste explicite :

```bash
pnpm data:sync:match-batch -- --input docs/examples/match-batch.example.json
```

Export d'un dataset de composition de draft reproductible :

```bash
pnpm data:export:draft-dataset -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2026-07-01T00:00:00Z \
  --patch 16.1
```

Construction d'une baseline statistique bornee :

```bash
pnpm data:build:statistical-baseline -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420
```

Construction des baselines privees et manuelles :

```bash
pnpm data:build:player-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420

pnpm data:build:draft-action-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13
```

Backtests temporels content-addressed :

```bash
pnpm data:backtest:statistical-baseline -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --train-end 2026-07-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420

pnpm data:backtest:draft-action-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --train-end 2026-07-01T00:00:00Z \
  --patch 16.13
```

Commandes de qualite :

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

Companion desktop :

```bash
pnpm dev:desktop
pnpm desktop:dev
pnpm desktop:build
```

Le frontend desktop est testable sans bridge sur `http://127.0.0.1:1420/`. Le binaire Windows est compile localement avec LLVM (`clang-cl`, `llvm-rc`), `cargo-xwin` et WebView2. L'overlay externe exige League en mode fenetre ou fenetre sans bordure pour rester visible au-dessus du jeu.
