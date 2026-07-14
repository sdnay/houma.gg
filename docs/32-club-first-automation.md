# Club-First Automation

## Decision Produit

La plateforme est exploitee pour des clubs professionnels. Un coach ou analyste ne configure ni cle API, ni pipeline, ni patch courant, ni source de donnees. Le staff choisit son club une fois, puis consomme les vues Meta, Scouting, Draft et Review.

La configuration technique appartient a l'operateur de la plateforme. Les exceptions manuelles restent accessibles pour les informations privees connues du club, notamment les comptes secondaires d'un joueur, mais ne constituent jamais le parcours principal.

## Repartition Des Sources

- Riot Developer API : Riot ID, PUUID, ladder, Match-V5 et timelines autorisees.
- Riot Data Dragon : champions, objets et assets officiels versionnes.
- PandaScore : catalogue equipes, joueurs, rosters, calendrier, rencontres `running/upcoming` et resultats selon le plan disponible.
- Oracle's Elixir : historique professionnel public, statistiques, compositions, picks/bans ordonnes reconstruits et datasets d'entrainement sans compte fournisseur.
- LCU local desktop : etat de champ select controle par le club pour ses propres scrims ou matchs, avec capture read-only et suppression des identifiants joueurs.
- GRID ou autre fournisseur contractuel : enrichissement possible pour flux tournoi/scrim officiels, mais pas une dependance du socle produit.

Match-V5 ne remplace pas un fournisseur esports : il ne fournit pas un catalogue complet des equipes professionnelles, leur roster contractuel ou l'ordre reel d'une draft esport.

References officielles :

- https://developer.riotgames.com/docs/lol
- https://developers.pandascore.co/reference/get_lol_matches_upcoming
- https://oracleselixir.com/tools/downloads

## Contrat D'Onboarding

1. Un administrateur parcourt les clubs par region ou utilise la recherche comme raccourci.
2. Le catalogue partage est parcouru automatiquement par pages, sans action du staff.
3. Si une recherche ne trouve pas un club, l'API cree automatiquement une demande de decouverte ciblee.
4. Le worker interroge le fournisseur, valide l'equipe et son roster, puis alimente le cache.
5. L'administrateur selectionne l'organisation professionnelle correspondante.
6. L'API cree `app.organization_club_links` avec `auto_sync=true` et projette le roster.
7. Les synchronisations suivantes mettent a jour noms, roles, pays et changements de roster.
8. Les comptes Riot prives ajoutes par le staff restent independants et ne sont jamais supprimes par la synchronisation esports.
9. Un administrateur peut corriger le club lie depuis le meme catalogue regional ; la nouvelle selection reprojette le roster et actualise les vues Match Center sans intervention operateur.

L'interface Administration s'ouvre sur `Club`. `Team overrides` et `Player overrides` sont des voies d'exception.

## Modele De Donnees

Les migrations `0035` a `0050` separent :

- `esports_reference.teams` et `players` : catalogue partage par fournisseur ;
- `esports_reference.roster_memberships` : historique temporel sans ecrasement ;
- `esports_reference.sync_runs` : provenance, statut et hash de contenu ;
- `app.organization_club_links` : choix tenant du club principal ;
- `app.team_esports_links` et `player_esports_links` : projection stable vers les entites privees.
- `app.club_discovery_requests` : recherches tenant asynchrones, leased, bornees et reprises apres panne.
- `app.riot_account_resolution_jobs` : resolution asynchrone des Riot IDs verifies avec lease, backoff et erreurs normalisees.
- `app.riot_match_discovery_jobs` : scan Match-V5 recurrent, borne et repris par compte verifie.
- `esports_reference.catalog_schedules` : progression du catalogue mondial par pages.
- `esports_reference.matches` et `match_teams` : calendrier pro, equipes, scores et capacite live.
- `esports_reference.match_catalog_schedules` : refresh independant des rencontres `running` et `upcoming`.
- `esports_reference.open_dataset_schedules` : refresh des datasets publics Oracle's Elixir.
- `esports_reference.pro_games`, `pro_game_teams`, `pro_game_players` et `pro_game_draft_actions` : historique pro public, compositions et actions pick/ban ordonnees.
- `app.organization_scouting_teams` : adversaires surveilles par tenant, alimentes automatiquement par les drafts et rafraichis par le worker.
- `esports_reference.pro_player_accounts` : Riot IDs pro explicitement publies, prives pour l'API et projetes par le worker avec preuve.

Aucun token fournisseur n'est stocke dans ces tables. Les secrets restent serveur uniquement.

## Synchronisation

Configuration operateur optionnelle :

```env
PANDASCORE_API_TOKEN=server-side-only
PANDASCORE_API_BASE_URL=https://api.pandascore.co
ESPORTS_API_HTTP_TIMEOUT_SECONDS=20
```

Synchronisation ciblee exploitee par la plateforme :

```bash
pnpm data:sync:esports-team -- --team karmine-corp
```

Processus d'automatisation permanent :

```bash
pnpm platform:automation:watch
```

Un cycle isole les composants suivants : Data Dragon, registre officiel des patches, catalogue mondial, decouverte ciblee, rosters lies, calendrier pro, datasets publics Oracle's Elixir, registre public des comptes pro, resolution des Riot IDs verifies, decouverte bornee des matchs, demandes Riot et Meta. Un fournisseur esports indisponible ne bloque pas les autres composants. Les connecteurs valident la reponse, calculent un SHA-256, upsert les donnees partagees et reprojettent tous les tenants lies. GRID ou un autre flux contractuel pourra utiliser les memes contrats si le club obtient un acces dedie.

La resolution Account-V1 part uniquement d'un Riot ID exact marque `verified` et ajoute par l'organisation ou confirme par le joueur. Les comptes `likely` ou `possible` ne declenchent aucun appel. La plateforme ne recherche ni ne devine les comptes volontairement caches.

Le connecteur `pro_account_registry` accepte aussi un Riot ID exact lorsque le manifeste operateur contient une attestation publique du joueur, de son equipe ou du tournoi, une URL de preuve et la jointure fournisseur exacte. Les conflits sont comptes et bloques. Le contrat complet est dans `docs/36-public-pro-account-registry.md`.

Apres resolution, le worker consulte au plus cinq comptes par cycle et vingt IDs par compte sur une fenetre initiale de trente jours. Il cree une source tenant `organization_owned`, ajoute uniquement les IDs absents a la file existante, puis reprogramme le compte six heures plus tard. Authentification, rate limit et panne Riot arretent les appels suivants du composant et appliquent un backoff borne.

Le calendrier et le direct sont cadres dans `docs/33-matchday-intelligence.md`. PandaScore live ne doit jamais etre presente comme une draft ordonnee tant que la source ne fournit pas explicitement les actions pick/ban.

## Meta Auto-Alimentee

Le worker tenant Match-V5 detecte les patches dont les matchs `passed` sont plus recents que la derniere baseline `champion-baseline-v3`. Il reconstruit uniquement ces fenetres apres le traitement de la file. Une execution sans travail peut aussi reparer une baseline manquante.

L'ecran Meta affiche la couverture, la fraicheur et un niveau de confiance lie a la taille d'echantillon. Une seule partie est presentee comme `Early signal`, jamais comme une meta fiable.

Le profil club distingue les rencontres professionnelles des trente prochains jours et les parties Riot effectivement ingerees et autorisees pour le tenant. Ces volumes ne doivent jamais etre fusionnes sous un compteur ambigu.

## Draft Guidee

La creation standard demande seulement :

- l'adversaire ;
- le format BO1/BO3/BO5 ;
- l'activation eventuelle de Full Fearless.

Equipe principale, patch, Game 1, side bleu et First Selection bleu sont preselectionnes. L'adversaire est choisi dans le catalogue professionnel de la region du club, jamais saisi comme une simple etiquette libre. La session conserve les identifiants esports des deux equipes. Avant validation, le staff voit le roster adverse et la couverture des matchs professionnels sur le patch choisi.

Apres ouverture, les deux rosters restent visibles au-dessus du board avec les images fournisseur disponibles, le volume de matchs pro et le taux de victoire sur le patch. L'API `scouting-context` expose aussi les picks et bans les plus frequents. La jointure historique utilise actuellement le nom d'equipe normalise et publie explicitement cette qualite de couverture ; elle ne pretend pas a une identite fournisseur inter-operable.

La creation d'une draft place automatiquement l'adversaire dans la watchlist tenant et projette son roster dans `app.teams` / `app.players`. Les changements de roster suivants sont repris par `platform:automation:watch`. Les joueurs projetes reutilisent le registre de comptes, les preuves, Account-V1, la decouverte Match-V5 et l'attribution existants. Un Riot ID absent reste une couverture manquante et n'est jamais devine.

Les changements rares sont regroupes dans `Advanced setup`. La Draft Room montre le board et les recommandations avant les panneaux de recherche ou de provenance.

Une draft en setup, en cours ou terminee peut etre retiree du workspace avec confirmation. Cette suppression reste logique : la session passe a `archived`, disparait des listes actives et conserve son audit trail.

## Gates Operationnels

- token PandaScore a gerer par le secret manager de la plateforme si ce connecteur est active ;
- validation de la cadence d'import Oracle's Elixir et monitoring des fichiers publics ;
- deploiement supervise du worker permanent avec logs, metriques et alertes ;
- validation juridique des droits scrim/tournoi et de la retention par contrat avant toute capture privee ou flux fournisseur.

Ces gates ne sont jamais demandes au coach dans l'application.
