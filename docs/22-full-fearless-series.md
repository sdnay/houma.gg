# Full Fearless Series Et First Selection

## Statut

La deuxieme tranche de phase 6 est implementee. Elle introduit une entite de serie tenant-isolee, un capital champion Full Fearless et un ordre de draft First Selection independant du cote de la carte.

## Regle Full Fearless

Le ruleset versionne est `full_fearless_global_v1` :

- seuls les champions picks dans une partie precedente completee sont consommes ;
- un champion consomme devient indisponible pour les deux equipes ;
- les bans standards de la partie courante restent au nombre de 10 ;
- les actions annulees, parties archivees et parties non completees ne consomment rien ;
- chaque nouvelle partie exige que toutes les parties precedentes de la serie soient completees dans l'ordre.

Le serveur refuse un champion consomme pour toute nouvelle action pick ou ban avec `FEARLESS_CHAMPION_UNAVAILABLE`. L'interface retire aussi ces champions du selecteur et de la distribution predictive, mais l'API reste la frontiere d'autorite.

Sources Riot :

- https://lolesports.com/fr-FR/news/fst-2025-primer
- https://lolesports.com/en-GB/news/season-start-2026-lol-esports

## Modele De Donnees

`app.draft_series` conserve :

- organisation et equipes ;
- patch et format BO3/BO5 ;
- ruleset versionne ;
- statut et revision ;
- createur, mise a jour et timestamps.

`app.draft_sessions.series_id` rattache chaque Game a sa serie. Un index unique interdit deux sessions actives pour le meme numero de Game. RLS est activee et forcee sur la serie.

La migration `0024_full_fearless_series.sql` est appliquee et immuable.

## Capital Champion

Endpoint :

`GET /v1/organizations/:organizationId/draft-series/:seriesId/capital?beforeGame=<n>`

La reponse contient :

- univers champion et nombre restant ;
- champions consommes, premiere Game et side d'origine ;
- sessions de la serie et nombre de picks ;
- provenance de la regle ;
- portee globale aux deux equipes.

Le web valide cette reponse avec Zod et affiche les portraits Riot officiels dans une bande dense au-dessus de la draft.

## Gestion Des Series

Endpoints :

- `GET /v1/organizations/:organizationId/draft-series`
- `POST /v1/organizations/:organizationId/draft-series`

La creation exige `draft:manage` et produit l'audit `draft_series.created`. Le formulaire de session permet de creer une nouvelle serie Full Fearless ou de selectionner une serie active existante.

## First Selection 2026

First Selection permet a l'equipe qui possede le choix initial de choisir soit son side, soit son ordre de draft. Le produit ne deduit donc plus le premier pick depuis la couleur de la carte.

Deux champs distincts sont conserves :

- `activeSide` : side de l'equipe de l'organisation ;
- `firstPickSide` : side qui execute la premiere action de draft.

`standardDraftSequence("red")` miroir les 20 tours tout en conservant exactement 10 bans et 10 picks. La migration `0025_first_selection_draft_order.sql` ajoute ce choix avec `blue` comme valeur compatible pour les sessions historiques.

Source Riot 2026 :

- https://lolesports.com/en-GB/news/season-start-2026-lol-esports

## Verification

Les tests PostgreSQL couvrent :

- creation et audit d'une serie ;
- Game 1 complete de 20 actions ;
- capital de 10 picks avant la Game 2 ;
- inversion des sides entre les Games ;
- refus d'un champion consomme pour les deux equipes ;
- isolation tenant ;
- red side premier dans la draft alors que l'organisation joue blue side.

Le frontend couvre les contrats de serie/capital, l'exclusion Fearless dans la prediction et le build responsive. Le rendu reste sans overflow a 390 px et sans erreur console.
