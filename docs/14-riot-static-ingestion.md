# Riot Static Data Ingestion

## Statut

Pipeline Data Dragon executable et valide le 2026-07-12 sur la version `16.13.1` en locale `en_US`. Le registre officiel complet est synchronise automatiquement depuis le 2026-07-13.

## Source Officielle

Data Dragon est la source Riot des donnees statiques et assets League of Legends. Riot precise que sa mise a jour est manuelle et peut etre decalee du patch client. Le pipeline ne deduit donc jamais qu'une version Data Dragon represente automatiquement tous les shards.

Sources revalidees :

- https://developer.riotgames.com/docs/lol#data-dragon
- https://ddragon.leagueoflegends.com/api/versions.json

Data Dragon ne demande pas de cle API. Les catalogues utilises sont :

- `/api/versions.json` ;
- `/cdn/{version}/data/{locale}/champion.json` ;
- `/cdn/{version}/data/{locale}/item.json`.

## Service

`services/ingest` est un package Python 3.11 gere par `uv` et integre au workspace `pnpm`. Il porte :

- validation Pydantic des catalogues ;
- client HTTP avec timeout, taille maximale et retries bornes ;
- checksums SHA-256 sur les octets recus ;
- manifeste canonique et idempotent ;
- quality report deterministe et bloquant ;
- normalisation PostgreSQL transactionnelle ;
- logs JSON sans secret.

Python reste la boundary data. L'API Fastify ne telecharge pas les sources Riot et ne possede pas les droits d'ecriture du registre.

## Schema PostgreSQL

Le schema global `riot_static` contient :

- `patches` : identite de version Data Dragon ;
- `ingestion_runs` : historique `running`, `completed`, `unchanged` ou `failed` ;
- `source_documents` : blobs JSON dedupliques par SHA-256 ;
- `ingestion_run_documents` : provenance URL/date de chaque run ;
- `champions` et `items` : identites numeriques stables ;
- `champion_versions` et `item_versions` : snapshot par patch et locale ;
- `patch_locales` : pointeur vers le snapshot actif et ses compteurs.
- `quality_checks` : checks detailles par run ;
- `source_freshness_checks` : historique des comparaisons au registry officiel.
- `patch_registry_syncs` : executions sourcees du registre officiel complet ;
- `patch_registry_entries` : versions brutes, famille, position officielle, identite analytique et disponibilite ;
- `patch_registry_schedules` : lease et cadence de six heures du worker plateforme.

Le registre conserve les libelles historiques Riot sans les forcer dans un format moderne. Les versions a trois composantes comme `16.13.1` sont classees `semantic` et exposees comme patch analytique `16.13`; les libelles anciens restent `legacy`. Le lien vers `patches` indique separement si un snapshot champions/items est deja active.

`lol_ingest` peut ecrire les tables necessaires au pipeline. `lol_api` a uniquement `USAGE` et `SELECT` sur ce schema. Les donnees statiques sont globales et ne portent pas de RLS tenant.

## Semantique D'Idempotence

Le checksum du manifeste depend de la version, de la locale, du schema de manifeste, des URLs, tailles et checksums des trois documents, ainsi que des compteurs valides. Les timestamps ne participent pas au hash.

Le schema de manifeste actif est `2`. Il inclut aussi les checks de qualite et leurs seuils observes ; une evolution du contrat de qualite produit donc volontairement un nouveau manifeste.

- Premier contenu valide : run `completed` et remplacement atomique du snapshot.
- Meme contenu : run `unchanged`, sans duplication des blobs ou lignes normalisees.
- Source Riot corrigee sous la meme version : nouveau manifeste et remplacement atomique.
- Erreur apres creation du run : rollback du snapshot et run marque `failed`.

Un advisory lock PostgreSQL serialise les synchronisations concurrentes d'une meme version et locale.

## Quality Gates

Six checks sont calcules avant toute ecriture du snapshot :

- minimum 150 champions ;
- minimum 500 objets ;
- ratio d'objets sans nom inferieur ou egal a 2 % ;
- ratio de champions sans classe inferieur ou egal a 1 % ;
- ratio de references de recette pendantes inferieur ou egal a 1 % ;
- tous les noms d'assets sont des basenames PNG surs.

Un depassement de seuil ou un asset dangereux produit `failed` et bloque le repository, meme si celui-ci est appele hors CLI. Une anomalie presente mais sous le seuil produit `warning`. Chaque run, y compris `unchanged`, conserve ses six lignes dans `riot_static.quality_checks`.

## Donnees Non Affichables

Data Dragon `16.13.1` contient deux objets internes avec un nom vide. Ils sont conserves sans invention sous `is_displayable = false`. Les consommateurs UI doivent filtrer ce champ.

`description_markup` conserve le balisage source Riot pour la provenance, mais il est non fiable pour un rendu HTML direct. Toute future surface doit le nettoyer avec une allowlist stricte ou utiliser `plain_text`.

## Execution

Apres `pnpm db:up` et `pnpm db:migrate` :

```bash
pnpm data:sync:ddragon -- --version 16.13.1 --locale en_US
```

Validation sans ecriture PostgreSQL :

```bash
pnpm data:sync:ddragon -- --version 16.13.1 --locale en_US --manifest-only
```

Controle de freshness officiel :

```bash
pnpm data:check:freshness -- --locale en_US
```

Le checker selectionne numeriquement la plus haute version moderne du registry Riot et la compare au plus haut snapshot actif de la locale. Il persiste `current`, `stale`, `missing` ou `ahead`, le nombre de versions de retard et le SHA-256 du registry. Il retourne un code non nul lorsque le statut n'est pas `current`, afin d'etre exploitable plus tard par un scheduler et l'alerting.

`platform:automation:watch` synchronise aussi toutes les entrees du registre officiel toutes les six heures. L'API authentifiee `GET /v1/organizations/:organizationId/reference/patch-registry` fournit une pagination par position, un filtre `semantic` ou `legacy` et l'etat `hasSnapshot`. La Draft Room consomme ce registre et ne demande plus au staff de saisir un patch librement.

Les manifests locaux sont ecrits sous `artifacts/manifests/data-dragon/{version}/{locale}/` et ignores par Git. PostgreSQL conserve le document brut, son hash, son URL et la date de collecte.

Synchronisation des assets web officiels et de leur manifeste :

```bash
pnpm data:sync:web-assets -- --version 16.13.1 --locale en_US
```

La commande refuse les versions implicites, valide le catalogue, les noms de fichier, la signature PNG et calcule un SHA-256 par portrait. Elle alimente le chemin versionne `apps/web/public/assets/ddragon/{version}/`.

## Resultat De Reference

Execution officielle du 2026-07-12 :

- version : `16.13.1` ;
- locale : `en_US` ;
- champions : `173` ;
- objets : `706` ;
- manifeste schema 2 : `b9ec556f244d8cf31c544293001f49ad2ed85e5a1c63ea774277fbd26ff4aa43` ;
- qualite : `warning`, uniquement `unnamed_items` avec 2/706, soit 0,28 % ;
- freshness : `current`, retard `0` ;
- seconde execution : `unchanged`.
- registre officiel : `494` versions, dont `396` semantiques et `98` historiques ;
- registre SHA-256 : `2e4bb4824675081544f431671995e25e30da9f3c66d56634247a72f5467a476b`.

Ce resultat est une observation sourcee, pas une constante codee. Une correction Riot peut produire un nouveau manifeste pour la meme version.

## Prochaines Extensions

- ingestion `fr_FR` sans dupliquer les identites globales ;
- snapshots progressifs champions/items des versions historiques utiles ;
- registry sorts, runes et queues ;
- alerting automatise sur la qualite et la freshness ;
- stockage objet des manifests en staging/production ;
- autres locales selon besoin produit.

L'ingestion Match-V5 separee est documentee dans `15-riot-match-ingestion.md`.
