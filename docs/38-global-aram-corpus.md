# Corpus ARAM Global Observe

## Objectif

Construire une base centrale multi-regions pour apprendre la meta ARAM par patch, file,
champion et objets. Cette base ne remplace pas le cache personnel du desktop : elle sert de
source statistique commune pour les recommandations publiees et les futurs modeles.

Le terme `global` signifie que les quatre routes Match-V5 sont supportees : `americas`,
`asia`, `europe` et `sea`. Il ne signifie jamais que chaque partie jouee dans le monde est
connue. Riot ne fournit pas de flux permettant d'enumerer tous les matchs. Match-V5 part
d'identifiants de comptes ou de matchs autorises ; la couverture doit donc toujours afficher
le nombre de matchs, participants, regions et dates reellement observes.

## Files Officielles

Le registre `lol_analytics.aram_queue_registry` active uniquement :

- `450` : ARAM ;
- `2400` : ARAM: Mayhem.

Ces identifiants viennent du catalogue officiel
`https://static.developer.riotgames.com/docs/lol/queues.json` et portent leur provenance dans
la migration. Arena `1700` et `1710` ne font pas partie du corpus ARAM.

## Alimentation

Le pipeline central reutilise les boundaries Match-V5 existantes :

1. des comptes documentes, verifies par une organisation ou relies avec consentement
   permettent une decouverte bornee d'identifiants Match-V5 ;
2. les demandes serveur respectent les routes regionales, `Retry-After`, leases et budgets ;
3. les documents bruts restent dans `riot_match_private` et ne sont jamais lisibles par
   `lol_api` ;
4. `riot_match.matches` deduplique chaque match globalement par `match_id` ;
5. seuls les matchs des files actives dont le dernier quality report vaut `passed` entrent
   dans `lol_analytics.aram_corpus_matches` ;
6. `platform:automation:watch` execute `aram_corpus` apres l'ingestion Match-V5 ;
7. chaque fenetre patch/file produit un run content-addressed par SHA-256.

La collecte publique a grande echelle exige une cle Riot Production conservee uniquement sur
le serveur. Une cle Development ou Personal ne permet pas une beta publique. RSO devient le
chemin normal pour relier les joueurs volontaires lorsque Riot approuve le produit.

## Modele Statistique

Chaque run conserve :

- taille du corpus en matchs et participants ;
- couverture par route, premiere et derniere partie ;
- observations et victoires par champion ;
- observations, selection et victoires par objet pour chaque champion ;
- posterior Beta-Binomial et intervalle de Wilson ;
- SHA-256 du contenu source et version de l'algorithme.

Les objets sont des inventaires finaux non ordonnes. Une association objet-victoire est
descriptive et non causale : elle ne prouve ni l'ordre d'achat ni que l'objet a provoque la
victoire. Les futurs rankings doivent imposer des minimums d'echantillon, des splits temporels
et une evaluation par patch avant d'afficher `OP`, `S` ou une recommandation forte.

## Augments Et Cartes

La politique Riot actuelle interdit d'afficher les win rates d'Augments. Le schema impose donc
`augment_outcome_metrics_enabled = false` et ne contient aucune table de performance
d'augment.

`affinite-kit-v1` reste un moteur mecanique distinct : il relie la description statique d'une
carte au kit du champion, a l'archetype et au contexte visible. Son label `OP/S/A/B/C/D`
signifie compatibilite de kit, pas puissance meta prouvee par un taux de victoire. La surface
doit afficher cette semantique sans ambiguite.

## API

`GET /v1/organizations/:organizationId/analytics/aram-meta` accepte :

- `patch` analytique, par exemple `16.13` ;
- `queueId` egal a `450` ou `2400` ;
- `championId` ;
- `minGames` et `limit` bornes.

La reponse contient la couverture observee, le champion, les objets admissibles, la provenance
et `augmentOutcomeMetrics.available = false`. Elle ne contient aucun PUUID, Riot ID, summoner
name ou payload brut.

## Consommation Desktop

Le webview desktop reste sans permission HTTP et les secrets Riot ne sont jamais embarques. Le
corpus est livre au desktop comme un bundle statique versionne, sans acces reseau ni identifiant.

Note : dans ce repo desktop-only, le pipeline de generation du corpus (ingestion Match-V5 +
export) vit hors du repo. La commande ci-dessous s'execute depuis ce pipeline serveur separe ;
le desktop ne fait que consommer le bundle produit.

L'export lit le dernier run complete en base (Postgres peuple requis) et produit un artefact
JSON `aram-corpus-desktop-v1` :

```text
uv run --env-file ../../.env lol-export-aram-corpus --patch 16.13 --queue-id 2400 --output ./artifacts
# alias racine : pnpm --filter @lol/ingest export:aram-corpus -- --patch 16.13 --queue-id 2400 --output ./artifacts
```

L'export ecrit `aram-corpus-<patch>-q<queue>.json` puis affiche son `sha256` et `byteSize`. Le
bundle contient, par champion : observations, taux de victoire du champion et bornes de Wilson,
puis les objets finaux les plus frequents (selection, observations, bornes de victoire de
l'objet). Les objets sont un classement de frequence non ordonne, jamais un ordre d'achat.
Aucune metrique d'augment n'est exportee (`augment_outcome_metrics_enabled = false`).

Embarquement (par patch) :

1. copier l'artefact vers `apps/desktop/src-tauri/resources/aram-corpus.json` (nom fixe : le
   patch est porte dans le JSON, donc le refresh reste un simple remplacement de fichier) ;
2. mettre a jour l'entree `aram-corpus.json` de `apps/desktop/src-tauri/resources/manifest.json`
   avec le nouveau `sha256` et `byteSize` ;
3. reconstruire le binaire desktop (`include_str!` embarque le bundle a la compilation).

Tant qu'aucun corpus reel n'est genere, un placeholder vide (`champions: []`) est embarque : le
desktop detecte l'absence de couverture globale et retombe sur l'historique personnel, sans
fabriquer de statistiques.

## Exploitation

Indicateurs minimums :

- matchs synchronises et retires par le quality gate ;
- runs crees ou inchanges ;
- matchs et participants par patch, file et route ;
- anciennete du dernier match par route ;
- taux de 429, erreurs globales et temps de refresh ;
- couverture d'objets inconnus bloquee par le registre Data Dragon.

Une region absente ou un echantillon faible produit un etat insuffisant, jamais une tier list
artificielle.
