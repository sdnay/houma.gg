# Index De Documentation

Cette documentation sert a garder le projet aligne entre les sessions Codex.

## Ordre de lecture

1. `../AGENTS.md` - instructions permanentes pour agents.
2. `00-product-charter.md` - vision et garde-fous.
3. `01-product-requirements.md` - modules produit.
4. Document specialise selon la tache.

## Documents

| Fichier | Role |
| --- | --- |
| `00-product-charter.md` | Vision, utilisateurs, principes, non-objectifs. |
| `01-product-requirements.md` | Capacites produit desktop et web. |
| `02-domain-lol-intelligence.md` | Vocabulaire LoL, draft, meta, Fearless Draft, First Selection. |
| `03-data-governance-and-sources.md` | Donnees, sources, privacy, schema conceptuel. |
| `04-ml-research-program.md` | Programme R&D ML, algorithmes, evaluation. |
| `05-agent-system.md` | Agents IA specialises et contrats d'entree/sortie. |
| `06-system-architecture.md` | Architecture cible et boundaries techniques. |
| `07-security-compliance.md` | Securite, Riot policies, anti-cheat boundaries. |
| `08-delivery-standards.md` | Best practices d'engineering et qualite. |
| `09-decision-log.md` | Decisions structurantes prises. |
| `10-open-questions.md` | Questions ouvertes a trancher. |
| `11-web-ui-foundation.md` | Fondation frontend, design system et premier ecran Draft Room. |
| `12-development-roadmap.md` | Phases, dependances, statuts et criteres de sortie. |
| `13-api-data-foundation.md` | API Fastify, PostgreSQL, migrations, RLS, RBAC et execution locale. |
| `14-riot-static-ingestion.md` | Registre Data Dragon, manifests, provenance, idempotence et execution. |
| `15-riot-match-ingestion.md` | Match-V5, stockage brut prive, donnees curatees, idempotence et API authentifiee. |
| `16-draft-dataset.md` | Export JSONL reproductible, manifeste SHA-256 et contrat sans identite joueur. |
| `17-draft-sessions.md` | Sessions de draft tenant, ordre officiel, concurrence optimiste et audit. |
| `18-web-authentication.md` | OIDC web avec PKCE, session navigateur et chargement tenant des drafts. |
| `19-statistical-baselines.md` | Runs champions/patch/role, lissage binomial, incertitude et provenance. |
| `20-model-evaluation.md` | Splits temporels, calibration, backtests, model cards et gates de promotion. |
| `21-draft-intelligence.md` | Prediction de prochaine action, conditionnement legal et branches Top 3. |
| `22-full-fearless-series.md` | Series Full Fearless, capital champion et First Selection 2026. |
| `23-draft-outcome-model.md` | Regression logistique, evaluation temporelle et registre de promotion. |
| `24-draft-search-series-gameplans.md` | Top 3 complet, BO3/BO5 Full Fearless et items contextuels. |
| `25-advanced-ml-experiments.md` | Registre Phase 7, gates, Transformer, GCN, causal et expectimax. |
| `26-specialized-agent-reports.md` | Agents specialises, preuves, prompts versionnes et evaluations contractuelles. |
| `27-desktop-aram-companion.md` | Companion Tauri ARAM, LCU/Live Client, cache local et securite native. |
| `28-operational-readiness.md` | Phase 10, preflight local, identite reelle et gates vers les donnees/production. |
| `29-tenant-data-operations.md` | Sources autorisees, file Match-V5 bornee et droits de lecture tenant expirables. |
| `30-match-data-explorer.md` | Inspection web tenant des compositions, timelines et quality reports Match-V5. |
| `31-riot-api-key-setup.md` | Recuperation, installation et verification securisee de la cle Riot API. |
| `32-club-first-automation.md` | Onboarding club, catalogue esports, roster automatique, Meta et Draft guidees. |
| `33-matchday-intelligence.md` | Catalogue regional, calendrier professionnel, Match Center et niveaux de feed live. |
| `34-open-esports-data.md` | Remplacement du socle GRID par PandaScore, Oracle's Elixir, Riot API et LCU local. |
| `35-win-scenario-intelligence.md` | Objectif victoire, arbres de scenarios, win/lose conditions, fenetres de play et items contextuels. |
| `36-public-pro-account-registry.md` | Registre source des comptes pro publics, projection tenant, preuves et automatisation Riot. |
| `37-desktop-aram-visual-system.md` | Identite Houma.gg, placements overlay, animations, assets generes et QA visuelle. |
| `38-global-aram-corpus.md` | Corpus ARAM multi-regions observe, files 450/2400, agregats autorises et limites Riot. |
| `39-desktop-beta-distribution.md` | Version, installateur Windows signe, publication GitHub et canal de mise a jour. |

## Regle d'evolution

Toute nouvelle fonctionnalite importante doit mettre a jour au moins un de ces documents :

- produit : `01-product-requirements.md`
- data : `03-data-governance-and-sources.md`
- ML/R&D : `04-ml-research-program.md`
- agents : `05-agent-system.md`
- architecture : `06-system-architecture.md`
- securite/compliance : `07-security-compliance.md`

Si une decision est structurante, ajouter une entree dans `09-decision-log.md`.
