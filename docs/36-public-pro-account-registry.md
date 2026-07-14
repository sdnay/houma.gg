# Registre Public Des Comptes Pro

## Objectif

Alimenter automatiquement les comptes SoloQ explicitement publies ou attestes pour les joueurs des rosters club et adversaires surveilles. Le staff ne saisit ni URL, ni cle, ni pipeline. La configuration appartient a l'operateur de la plateforme.

Le registre ne recherche pas un compte par ressemblance de pseudo. Il ne tente pas de retrouver un compte secondaire cache. Un compte absent reste une couverture manquante.

## Contrat De Source

Par defaut, le worker interroge le champ public `Players.SoloqueueIds` de Leaguepedia Cargo pour les seuls joueurs deja projetes. Il accepte uniquement les Riot IDs complets `gameName#tagLine`, les regions disposant d'une route Riot publique et une correspondance exacte non ambigue du handle fournisseur.

`PRO_ACCOUNT_REGISTRY_URL` peut remplacer cette source par un manifeste HTTPS JSON operateur conforme au schema 1. Chaque entree contient obligatoirement :

- `provider` et `externalPlayerId` pour joindre exactement le joueur esports deja synchronise ;
- `platformRegion`, `gameName` et `tagLine` pour Account-V1 ;
- `accountType` parmi `official`, `soloq` et `bootcamp` ;
- `attestation` parmi `player_published`, `team_published`, `tournament_published` et `community_documented` ;
- `sourceUrl` HTTPS vers la preuve publique ;
- `observedAt` pour dater cette preuve.

Un exemple non executable est disponible dans `docs/examples/public-pro-accounts-v1.example.json`.

Le connecteur refuse :

- les champs inconnus ;
- les doublons insensibles a la casse ;
- les dates futures ;
- les preuves non HTTPS ;
- les joueurs absents du catalogue fournisseur ;
- les documents de plus de 5 Mo.

## Stockage Et Confidentialite

Les migrations `0046` a `0050` ajoutent et securisent :

- `esports_reference.pro_account_registry_schedules` pour la lease, le backoff et la fraicheur ;
- `esports_reference.pro_account_registry_runs` pour le SHA-256, les volumes et les conflits ;
- `esports_reference.pro_player_accounts` pour les identites publiques sourcees.

`lol_api` ne peut pas lire `pro_player_accounts`. Seul `lol_ingest` les projette vers `app.player_accounts`, deja protege par tenant. Data Explorer continue de filtrer par `playerId` prive et ne transmet ni Riot ID, ni PUUID.

Une identite deja attribuee a un autre joueur dans la meme organisation produit un conflit. Le worker ne la reattribue jamais silencieusement.

## Automatisation

Le composant `pro_account_registry` s'execute avant `riot_accounts` dans `platform:automation:watch` :

1. claim du schedule avec lease ;
2. telechargement et validation stricte ;
3. calcul SHA-256 et upsert du registre global ;
4. projection vers tous les `player_esports_links` concernes ;
5. creation idempotente de la preuve et de l'audit tenant ;
6. mise en file Account-V1 ;
7. apres resolution, decouverte Match-V5 et ingestion existantes.

Administration expose seulement l'etat operationnel du feed, les compteurs de couverture et l'attribution Leaguepedia CC BY-SA. Une source operateur reste une configuration serveur optionnelle :

```env
LEAGUEPEDIA_API_URL=https://lol.fandom.com/api.php
# PRO_ACCOUNT_REGISTRY_URL=https://data.example.com/lol/public-pro-accounts-v1.json
PRO_ACCOUNT_REGISTRY_REFRESH_SECONDS=21600
```

## Gate De Mise En Production

Leaguepedia est active par defaut avec une cadence de six heures et une attribution de chaque page sous CC BY-SA 3.0. L'operateur doit monitorer les erreurs, conserver cette attribution, verifier les changements de conditions d'utilisation et permettre la correction d'une association obsolete. Une source directe du joueur ou de son equipe reste preferable lorsqu'elle existe.

References Riot revalidees le 2026-07-13 :

- https://developer.riotgames.com/docs/lol
- https://developer.riotgames.com/policies/general
- https://support-developer.riotgames.com/hc/en-us/articles/22698917218323-API-Terms-and-Conditions
- https://www.fandom.com/licensing
