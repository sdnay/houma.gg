# Draft Dataset Schema 1

## Statut

Generateur reproductible implemente et valide le 2026-07-12 sur fixtures PostgreSQL. La commande locale a aussi ete executee deux fois sur une fenetre sans match : premier statut `created`, second statut `unchanged`, avec le meme manifeste.

Aucun dataset Riot reel n'est encore rempli sans `RIOT_API_KEY` et sans backfill autorise.

## Objectif

Produire une source stable pour les baselines statistiques et ML sans identifiant joueur brut. Une ligne JSONL represente un match et contient :

- patch, plateforme, route, queue, map, mode et date ;
- deux equipes et leur resultat ;
- bans ordonnes avec bans passes ;
- composition finale, champion et role par participant de game ;
- statut et compteurs de qualite timeline ;
- checksums Match-V5 et timeline ;
- `pickOrderAvailable: false`.

Le schema n'affirme jamais disposer de l'ordre des picks. Une future source autorisee de draft actions produira un dataset distinct ou une evolution versionnee du contrat.

## Filtres Obligatoires

Chaque export exige :

- une date de debut inclusive avec timezone ;
- une date de fin exclusive avec timezone ;
- au moins un patch explicite au format `major.minor`.

Filtres optionnels :

- queue IDs ;
- plateformes ;
- qualite `passed` ou `warning`.

La qualite par defaut est `passed`. Inclure `warning` demande une option explicite afin de ne pas entrainer silencieusement un modele sur des timelines partielles.

## Execution

```bash
pnpm data:export:draft-dataset -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2026-07-01T00:00:00Z \
  --patch 16.1 \
  --patch 16.2 \
  --queue-id 420
```

Pour inclure les rapports avec warning :

```bash
pnpm data:export:draft-dataset -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2026-07-01T00:00:00Z \
  --patch 16.1 \
  --quality passed \
  --quality warning
```

## Reproductibilite

L'export :

- normalise les dates en UTC ;
- trie les filtres semantiques ;
- lit PostgreSQL en streaming par blocs de 500 ;
- trie les matchs par date puis `match_id` ;
- serialise chaque ligne en JSON canonique ;
- calcule le SHA-256 du JSONL ;
- calcule un manifeste schema 1 ;
- place l'artefact sous `artifacts/datasets/draft/{manifestSha256}/` ;
- verifie tout artefact deja present avant de retourner `unchanged`.

Le manifeste contient les filtres, volumes, distribution de qualite, taille et checksum du fichier. Il ne contient aucun timestamp de generation non deterministe.

## Securite

Le generateur lit uniquement `riot_match`. Une validation recursive bloque toute cle contenant :

- PUUID ;
- summoner name ;
- Riot ID ;
- tournament code ;
- payload brut.

Les `participantId` exportes sont des positions locales a la game, pas des identifiants de compte. Les tests injectent volontairement un champ `puuid` et exigent le refus et le nettoyage du repertoire temporaire.

## Resultat Local De Reference

Fenetre `2025-01-01` a `2026-01-01`, patch `16.13`, qualite `warning`, sans match persiste :

- lignes : `0` ;
- data SHA-256 vide : `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` ;
- manifeste : `1198662e2ab213b1109b59302152d4fc4c690eb752e4cf154ee0486c01257648` ;
- seconde execution : `unchanged`.

Ce resultat valide la reproductibilite de la commande, pas la valeur scientifique d'un dataset vide. Le test d'integration PostgreSQL valide separement un export contenant un match, deux equipes, deux bans et dix picks.

## Prochaines Extensions

- ingestion de matchs reels avec une cle Riot serveur approuvee ;
- source autorisee pour la sequence complete de draft ;
- export Parquet derive du meme manifeste ;
- split temporel train/validation/test versionne ;
- statistiques de couverture par patch, queue et plateforme ;
- enregistrement des datasets et model runs dans un experiment tracker.
