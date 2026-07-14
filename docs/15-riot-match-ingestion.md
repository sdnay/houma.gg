# Riot Match-V5 Ingestion

## Statut

Fondation Match-V5 executable, validee avec fixtures contractuelles et PostgreSQL local, puis avec un appel Riot live le 2026-07-13. Le match autorise `EUW1_7914634843` a produit 10 participants, 21 frames, 998 evenements et quatre controles qualite passes.

## Source Officielle

Le pipeline utilise uniquement les endpoints Match-V5 serveur :

- `/lol/match/v5/matches/{matchId}` ;
- `/lol/match/v5/matches/{matchId}/timeline`.

La resolution prealable des comptes verifies utilise Account-V1 :

- `/riot/account/v1/accounts/by-riot-id/{gameName}/{tagLine}`.

La route regionale est explicite : `americas`, `asia`, `europe` ou `sea`. La cle Riot est envoyee dans `X-Riot-Token`, jamais dans l'URL, le frontend ou les logs. Les reponses `429` respectent `Retry-After`; les erreurs non `200` sont converties en codes locaux sans recopier le body amont.

Sources revalidees :

- https://developer.riotgames.com/docs/lol
- https://developer.riotgames.com/docs/portal

## Scope De Collecte

La commande unitaire ingere un seul `match_id` explicite. Elle ne decouvre pas de comptes et ne collecte pas automatiquement un historique complet. Les backfills passent par des manifests bornes, budgetes selon les rate limits et auditables.

Le contrat courant accepte les matchs LoL standards a deux equipes `100` et `200`, couvrant notamment les parties 5v5 et ARAM. Arena et les formats multi-equipes sont hors scope de ce schema.

Match-V5 fournit les bans avec `pickTurn` et la composition finale via les participants. Il ne fournit pas l'ordre reel des picks. Le produit conserve donc les bans ordonnes et les picks finaux, mais ne fabrique jamais une sequence de picks absente de la source.

## Separation Privacy

Deux schemas PostgreSQL ont des responsabilites distinctes :

- `riot_match_private` conserve les documents Match-V5 et timeline bruts, content-addressed par SHA-256. Ils peuvent contenir PUUID, Riot ID et autres identifiants source. Seul `lol_ingest` y accede.
- `riot_match` conserve les lignes curatees `matches`, `teams` et `participants`. Aucun champ PUUID, summoner name, Riot ID ou tournament code n'y existe. `lol_api` dispose uniquement de `SELECT` sur ces trois tables.

Ce grant technique ne constitue pas un droit produit global. Les services API ajoutent obligatoirement le filtre `app.organization_matches` avec source active et expiration future. Le flux produit cree ces droits uniquement apres une demande tenant autorisee terminee par le worker documente dans `29-tenant-data-operations.md`.

La normalisation analytique ajoute :

- `draft_bans` : bans ordonnes et bans passes explicitement ;
- `timeline_frames` : index et timestamp des frames ;
- `participant_frames` : niveau, XP, gold, farm et position par joueur de game ;
- `timeline_events` : champs autorises pour achats, combats, objectifs, skills, wards et batiments ;
- `normalization_reports` et `normalization_checks` : qualite persistante par job.

Les evenements Riot a `timestamp=0` peuvent utiliser `participantId=0` pour une action systeme non attribuee. Ils sont conserves avec une reference participant `null`, sans inventer de joueur. La regression live couvre aussi les `killerId=0` et `creatorId=0` systeme.

Les identifiants de participant sont locaux a la partie, entre 1 et 20. Aucun identifiant de compte n'entre dans ces tables.

Les jobs d'ingestion restent internes et ne sont pas lisibles par le role API. La relation `(match_id, team_id)` est protegee par foreign key jusque dans PostgreSQL.

## Idempotence Et Provenance

Chaque tentative cree une ligne `riot_match.ingestion_jobs` avec un statut `running`, `completed`, `unchanged` ou `failed`.

- Les octets Match-V5 et timeline sont hashes separement en SHA-256.
- Les blobs identiques sont dedupliques par type et checksum.
- Chaque job garde ses deux liens de provenance, meme lorsqu'il est `unchanged`.
- Un advisory lock serialise les ecritures concurrentes d'un meme match et d'une meme route.
- Une correction source remplace equipes et participants dans une transaction.
- Un echec rollbacke les donnees et laisse un resume sans secret sur le job.

La duree curatee est derivee de `gameStartTimestamp` et `gameEndTimestamp` lorsqu'ils existent. Pour les anciens payloads sans ces timestamps, une valeur `gameDuration` superieure a 24 heures est interpretee comme millisecondes.

## Execution

Configurer `RIOT_API_KEY` uniquement dans l'environnement serveur, puis :

```bash
pnpm data:sync:match -- --region europe --match-id EUW1_7123456789
```

La sortie est un evenement JSON contenant le job, le match, le statut et les volumes normalises. La cle et les bodies d'erreur Riot ne sont jamais imprimes.

## Backfills Bornes

Un lot explicite utilise un manifeste JSON schema 1 :

```json
{
  "schemaVersion": 1,
  "requests": [
    { "regionalRoute": "europe", "matchId": "EUW1_7123456789" },
    { "regionalRoute": "americas", "matchId": "NA1_5123456789" }
  ]
}
```

L'exemple versionne est `docs/examples/match-batch.example.json`. Les couples route/match doivent etre uniques. Le fichier est limite a 1 Mo et 1 000 requetes ; l'execution applique en plus un budget explicite de 100 matchs par defaut.

```bash
pnpm data:sync:match-batch -- --input docs/examples/match-batch.example.json
```

Un budget superieur doit etre confirme :

```bash
pnpm data:sync:match-batch -- --input path/to/batch.json --max-matches 500
```

Chaque lot conserve son manifeste canonique, son SHA-256, ses entrees et les jobs individuels. Un `404` ne bloque pas les requetes suivantes. Une erreur d'authentification, un rate limit epuise, une panne transport ou un contrat Riot invalide arrete les appels suivants et les marque `not_attempted`. Relancer le meme manifeste ne duplique pas les snapshots grace aux checksums des matchs.

## API Curatee

Les routes suivantes exigent une identite verifiee, un membership organisationnel et la permission `report:read` :

- `GET /v1/organizations/:organizationId/matches` ;
- `GET /v1/organizations/:organizationId/matches/:matchId`.

La liste accepte `queueId`, `platformId`, `gameMode`, `championId`, `dateFrom`, `dateTo`, `limit` et un curseur opaque. Elle est triee par creation descendante avec des index couvrant le curseur et les filtres file/plateforme.

Le detail expose le contexte de partie, les deux equipes, bans, champions, roles, KDA, objets et checksums de provenance. Il n'expose ni document brut ni identifiant joueur.

Les evenements normalises sont disponibles par :

- `GET /v1/organizations/:organizationId/matches/:matchId/timeline/events`.

Cette route accepte `eventType`, `participantId`, `itemOnly`, `timestampFrom`, `timestampTo`, `limit` et un curseur opaque. Les parcours par type, participant et objet possedent des index dedies.

## Qualite Timeline

Chaque run `completed` ou `unchanged` persiste quatre checks :

- presence d'au moins une frame ;
- couverture des participants par frame superieure ou egale a 95 % ;
- derniere frame couvrant au moins 90 % de la duree annoncee ;
- aucun evenement au-dela de la duree plus un intervalle de frame.

Une couverture partielle produit `warning` sans perdre le match. Une reference vers un participant inconnu, un timestamp de frame non monotone, un type invalide ou un tour de ban incoherent bloque la normalisation et marque le job `failed`.

## Verification

Les tests couvrent :

- retries `429` et `Retry-After` ;
- cle presente uniquement dans `X-Riot-Token` ;
- erreurs amont sans fuite de body ou secret ;
- validation match/timeline et coherence des identifiants ;
- ingestion `completed`, `unchanged` et correction atomique ;
- deux blobs pour quatre liens de provenance sur deux runs identiques ;
- lecture curatee par `lol_api` et refus `InsufficientPrivilege` sur le brut ;
- authentification, membership, filtres, curseur et detail HTTP ;
- absence de PUUID dans les contrats API ;
- manifests batch canoniques, budget maximal et doublons refuses ;
- continuation apres `404` et arret des appels suivants apres erreur globale ;
- provenance entre lot, entree et job individuel protegee par foreign key ;
- normalisation relationnelle des bans, frames, etats joueur et evenements ;
- rapports qualite persistants pour les runs `completed` et `unchanged` ;
- plans PostgreSQL utilisant les index pour filtres type, participant et objet.

## Prochaines Extensions

- resolution Account-V1 et decouverte bornee des IDs Match-V5 livrees pour les Riot IDs verifies ;
- scheduler avec budgets par cle et metriques de rate limit ;
- orchestration asynchrone des lots longs avec leasing de worker ;
- agregation des quality checks par queue, patch et taux de completude ;
- attribution compte vers requete Match-V5 et couverture SoloQ par joueur livrees dans la migration `0043_pro_account_coverage.sql` ;
- mapping prive entre PUUID source et comptes organisationnels autorises ;
- generation de datasets versionnes sans identifiants joueurs bruts.
