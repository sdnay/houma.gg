# API And Data Foundation

## Statut

Fondation executable creee le 2026-07-12 et revalidee globalement le 2026-07-13.

## Stack

- Fastify 5 et TypeScript strict.
- PostgreSQL 17.
- `postgres.js` avec pool borne.
- Zod pour la configuration d'environnement.
- SQL explicite pour les migrations.
- Vitest et ESLint type-aware.

## Boundaries

`services/api` porte :

- configuration runtime ;
- health/readiness ;
- verification OIDC/JWT ;
- RBAC organisationnel ;
- orchestration CRUD et audit ;
- acces PostgreSQL transactionnel.

Il ne porte pas :

- ingestion Riot ;
- calcul ML lourd ;
- scraping ;
- logique generative ;
- integration LCU locale.

## Authentification

La verification est provider-agnostic et configuree par trois variables obligatoirement presentes ensemble :

- `OIDC_ISSUER` ;
- `OIDC_AUDIENCE` ;
- `OIDC_JWKS_URL`.

`jose` verifie la signature JWKS, l'issuer, l'audience et limite les algorithmes a `RS256` et `ES256`. Le `sub` verifie devient l'identite applicative. Le role et les permissions proviennent ensuite du membership PostgreSQL ; ils ne sont jamais acceptes depuis un header ou un payload frontend libre.

Le runtime refuse fermement les acces metier :

- `401` si le Bearer token manque ou est invalide ;
- `503` si le service d'identite n'est pas configure ou indisponible.

Les tests injectent un verifier d'identite explicite. Il n'existe aucun bypass d'authentification dans le serveur de production.

## Endpoints Disponibles

- `GET /health/live` : processus API vivant, sans dependance externe.
- `GET /health/ready` : API et connexion PostgreSQL disponibles.
- `GET /v1/organizations/:organizationId/context` : contexte et membership courant.
- `GET|POST /v1/organizations/:organizationId/teams` : equipes paginees et creation auditee.
- `GET|POST /v1/organizations/:organizationId/players` : joueurs pagines et creation auditee.
- `GET|POST /v1/organizations/:organizationId/players/:playerId/accounts` : comptes Riot lies, prives et audites.
- `GET /v1/organizations/:organizationId/audit-events` : journal append-only pagine.
- `GET|PATCH|DELETE /v1/organizations/:organizationId/memberships` : lecture, role et retrait proteges.
- `GET|POST|DELETE /v1/organizations/:organizationId/invitations` : invitation expiree, revocation et token retourne une fois.
- `GET /v1/organizations/:organizationId/reference/patches` : patchs disponibles, tri semantique et curseur opaque.
- `GET /v1/organizations/:organizationId/reference/patches/:version/champions` : catalogue champions filtre et pagine.
- `GET /v1/organizations/:organizationId/reference/patches/:version/items` : objets affichables, recettes, stats et filtres.
- `GET /v1/organizations/:organizationId/reference/patches/:version/quality` : statut et checks du snapshot actif.
- `GET /v1/organizations/:organizationId/reference/freshness` : dernier ecart entre registry officiel et version ingeree.
- `GET /v1/organizations/:organizationId/matches` : matchs curates, filtres et pagination temporelle.
- `GET /v1/organizations/:organizationId/matches/:matchId` : equipes, bans, participants, KDA, objets et provenance curatee.
- `GET /v1/organizations/:organizationId/matches/:matchId/timeline/events` : evenements curates, filtres et curseur composite.
- `GET /v1/organizations/:organizationId/analytics/champions` : priorites meta et role regularisees.
- `GET /v1/organizations/:organizationId/analytics/champion-interactions` : synergies et counters role-aware.
- `GET /v1/organizations/:organizationId/analytics/players/:playerId/champions` : comfort pool prive.
- `GET /v1/organizations/:organizationId/analytics/teams/:teamId/style` : style d'equipe prive.
- `GET /v1/organizations/:organizationId/analytics/draft-actions/next` : distribution de prochaine action manuelle.
- `GET|POST /v1/organizations/:organizationId/draft-series` : series Full Fearless tenant-isolees.
- `GET /v1/organizations/:organizationId/draft-series/:seriesId/capital` : champions consommes avant une Game.
- `GET /v1/organizations/:organizationId/analytics/draft-outcome/status` : gate et provenance du modele outcome.
- `GET /v1/organizations/:organizationId/draft-sessions/:draftSessionId/plans` : Top 3 de drafts completes.
- `GET /v1/organizations/:organizationId/draft-sessions/:draftSessionId/gameplan` : item sets finaux contextuels.
- `POST /v1/organizations/:organizationId/draft-series/:seriesId/results` : resultat de Game immuable.
- `POST /v1/organizations/:organizationId/draft-series/:seriesId/strategy` : politique BO3/BO5 Full Fearless.
- `GET /v1/organizations/:organizationId/analytics/advanced-experiments` : evaluations, couts et decisions Phase 7.
- `POST /v1/organizations/:organizationId/agents/reports` : run agent specialise source et evalue.
- `GET /v1/organizations/:organizationId/agents/runs` : historique immuable tenant-isole.

Les listes utilisent une pagination keyset par curseur et une limite maximale de 100 elements. Les reponses de comptes lies n'exposent pas le PUUID brut et les listes de joueurs n'exposent pas le nom legal.

Les routes reference exigent une identite verifiee et un membership organisationnel avec `organization:read`. Elles ne retournent ni document source brut ni `description_markup`. L'API ne sert donc pas de miroir public Data Dragon.

Les routes match exigent `report:read`. Elles ne retournent un match global que si `app.organization_matches` accorde au tenant un droit non expire rattache a une `data_source` active. Elles n'exposent aucun PUUID, Riot ID, summoner name, document brut ou job d'ingestion. Le schema `riot_match_private` n'est pas accessible au role API. Le detail inclut le dernier rapport de qualite timeline ; les evenements sont allowlistes et pagines.

Les routes Data operations utilisent `data:read`, `data:request` et `data:manage`. Elles enregistrent les preuves d'autorisation, gerent le cycle de vie des sources et acceptent des lots de 25 match IDs au maximum. La file active est bornee a 500 demandes par tenant et les transitions sont auditees.

Les tables internes `riot_match.batch_runs` et `batch_entries` tracent les backfills bornes et leurs budgets. Elles sont accessibles au role d'ingestion uniquement et ne constituent pas une surface API produit.

## Modele PostgreSQL Initial

Schema `app` :

- `organizations` ;
- `organization_memberships` ;
- `teams` ;
- `players` ;
- `player_accounts` ;
- `account_evidence` ;
- `audit_events` ;
- `data_sources` ;
- `match_ingestion_requests` ;
- `organization_matches` ;
- `organization_invitations` ;
- `agent_runs`.

Principes appliques :

- primary keys `bigint identity` ;
- noms PostgreSQL en `lowercase_snake_case` ;
- `timestamptz` pour le temps ;
- contraintes de domaine en base ;
- index sur chaque foreign key ;
- index partiels pour les entites actives ;
- audit append-only pour le role API ;
- archivage plutot que suppression des equipes, joueurs et comptes.

## Isolation Tenant

Toutes les tables organisationnelles activent et forcent Row Level Security.

Le role runtime `lol_api` ne voit aucune ligne sans le contexte :

```sql
select set_config('app.current_organization_id', '123', true);
```

Ce contexte est applique avec une transaction courte apres verification de l'identite et du membership. Chaque transaction tenant fixe aussi un `statement_timeout` local de cinq secondes. RLS protege contre les oublis de filtre tenant ; elle ne remplace pas la validation OIDC, le RBAC applicatif ou la protection contre les injections SQL.

## Roles Base De Donnees

- `lol_admin` : administration locale et migrations uniquement.
- `lol_api` : role runtime limite, soumis a RLS.
- `lol_ingest` : ecriture limitee aux registres globaux `riot_static`, `riot_match` et `riot_match_private`.

Les URL de migration et runtime sont distinctes. Aucun mot de passe n'est versionne ; `.env.example` ne contient que des valeurs de remplacement locales.

Le role API possede uniquement `SELECT` sur `riot_static` et sur les trois tables curatees de `riot_match`. Les pipelines data ne reutilisent ni le compte de migration ni le compte runtime de l'API.

## Migrations

La table `app_meta.schema_migrations` conserve le nom, le checksum SHA-256 et la date d'application.

Le runner :

- prend un advisory lock ;
- refuse une migration deja appliquee dont le checksum a change ;
- execute chaque migration dans une transaction ;
- peut etre relance sans dupliquer le schema.

## RBAC Initial

Roles :

- owner ;
- admin ;
- coach ;
- analyst ;
- player ;
- viewer.

Permissions versionnees dans `services/api/src/auth/rbac.ts`. La matrice est appliquee par route apres chargement du membership depuis PostgreSQL. Les operations de compte lie restent reservees aux roles autorises et produisent un audit dans la meme transaction que la mutation.

## Bootstrap Organisationnel

La creation initiale d'une organisation et de son owner passe par une commande controlee utilisant le role de migration :

```bash
pnpm organization:create
```

Les variables `BOOTSTRAP_ORGANIZATION_NAME`, `BOOTSTRAP_ORGANIZATION_SLUG` et `BOOTSTRAP_OWNER_SUBJECT` sont requises. La commande est idempotente sur le slug et ajoute un audit event `organization.bootstrapped`.

## Developpement Local

```bash
pnpm db:up
pnpm db:migrate
pnpm dev:api
```

Les scripts API chargent explicitement le `.env` situe a la racine du monorepo. Les URLs `TEST_DATABASE_*` doivent cibler une base dediee en CI ; elles peuvent viser la stack locale jetable pendant le developpement.

URLs locales :

- web : `http://127.0.0.1:4173/` ;
- API : `http://127.0.0.1:4100/` ;
- PostgreSQL : `127.0.0.1:5432`.

## Verifications Executees

- migration initiale appliquee sur PostgreSQL 17 ;
- seconde execution idempotente ;
- zero ligne visible sans contexte tenant ;
- Alpha ne voit que les donnees Alpha ;
- Beta ne voit que les donnees Beta ;
- ecriture cross-tenant bloquee par RLS ;
- liveness et readiness HTTP valides avec le role runtime ;
- routes metier protegees sans token et sans configuration OIDC ;
- verification locale de signatures JWKS, issuer et audience ;
- creation equipe/joueur/compte et audit atomique ;
- refus RBAC d'un analyste sur la gestion des comptes lies ;
- pagination par curseur et isolation inter-organisations ;
- lecture reference refusee sans membership, pagination patch/champion et filtres objet ;
- plans PostgreSQL indexes sous 0,3 ms localement sur `16.13.1/en_US` ;
- 228 tests unitaires/integration monorepo et 7 tests e2e, soit 235 passes ;
- 1 test neural optionnel saute faute de PyTorch ;
- 33 migrations appliquees, checksumees et testees ;
- lint, typecheck, builds de production, scheduler reel et readiness du build courant valides ;
- frontend desktop et formatage Rust valides ; packaging Tauri natif gate par le SDK Windows absent.
