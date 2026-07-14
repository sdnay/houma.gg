# Tenant Data Operations

## Objectif

La plateforme doit pouvoir dedupliquer un match Riot dans le catalogue curateur global sans le rendre visible a toutes les organisations. Chaque acces produit vient d'une source organisationnelle revue, d'une demande explicite et d'un droit tenant expirable.

## Registre De Sources

`app.data_sources` conserve :

- le type `riot_match_v5` ;
- la base d'autorisation declaree : organisation proprietaire, documentation publique ou permission contractuelle ;
- une reference de preuve et une finalite ;
- une retention de 30 a 3650 jours ;
- le createur, le reviewer, les dates et le motif de statut.

Le cycle est `pending_review -> active -> suspended -> active` ou `revoked`. Une source revoquee est terminale. Seuls `owner` et `admin` disposent de `data:manage`. Activer une source constitue une attestation organisationnelle, pas une validation legale automatique par le produit.

## File Bornee

`app.match_ingestion_requests` accepte au plus 25 identifiants par commande et 500 demandes `queued` ou `processing` par organisation. L'identite `(organization, source, regional_route, match_id)` rend la creation idempotente.

Etats :

- `queued` : eligible au claim ;
- `processing` : lease worker active ;
- `completed` ou `unchanged` : match curateur disponible et droit accorde ;
- `failed` : erreur normalisee, retry explicite possible ;
- `cancelled` : retire de la file, retry explicite possible.

Les analystes et coachs ont `data:read` et `data:request`, sans pouvoir approuver une source. Les retries sont limites a dix tentatives. Les commandes sont auditees.

## Worker

`pnpm data:ingest:organization-queue -- --max-jobs 25` execute le worker serveur. Il exige `INGEST_DATABASE_URL` et `RIOT_API_KEY`, claim avec `FOR UPDATE SKIP LOCKED`, lease chaque demande et continue apres un echec isole.

Le pipeline Match-V5 existant reste responsable des retries HTTP, checksums, documents bruts prives, normalisation et quality checks. Le worker ne duplique pas ces responsabilites ; il lie seulement le resultat a la demande autorisee.

## Droit D'Acces

`app.organization_matches` relie organisation, match, source et demande avec une expiration calculee depuis la retention. Les trois tables de gouvernance forcent RLS pour `lol_api`. `lol_ingest` possede une policy worker explicite et ne recoit aucun droit de lecture par le navigateur.

Une route match ne retourne une ligne que si :

1. le membership possede `report:read` ;
2. un droit `organization_matches` existe pour le tenant courant ;
3. ce droit n'est pas expire ;
4. sa source est encore `active`.

Suspendre ou revoquer une source retire donc immediatement la lecture, sans supprimer le catalogue global ni les documents de provenance. Une autre source active peut conserver un droit independant sur le meme match.

## Surface Web Et API

L'onglet Administration / Data operations permet de revoir les sources, saisir jusqu'a 25 match IDs, suivre la file, annuler et relancer. La cle Riot n'est jamais demandee ni transportee par le frontend.

Routes :

- `GET|POST /v1/organizations/:organizationId/data-sources` ;
- `PATCH /v1/organizations/:organizationId/data-sources/:dataSourceId/status` ;
- `GET|POST /v1/organizations/:organizationId/ingestion-requests` ;
- `POST /v1/organizations/:organizationId/ingestion-requests/:requestId/retry` ;
- `DELETE /v1/organizations/:organizationId/ingestion-requests/:requestId`.

`GET /v1/organizations/:organizationId/account-coverage` expose une vue identity-free de la couverture du roster : comptes connus, comptes Riot-ready, joueurs scannes, matchs decouverts et matchs effectivement accessibles. `app.player_account_match_discoveries` attribue chaque requete automatique au compte interne qui l'a trouve. Cette relation reste tenant-isolee et ne contient aucun PUUID.

## Gate Externe

Le flux a ete valide en live le 2026-07-13 avec une source publique documentee, une demande tenant bornee et le match `EUW1_7914634843`. Le worker a accorde le droit tenant apres normalisation de 21 frames et 998 evenements. Une source professionnelle de sequences de draft reste distincte : Match-V5 ne revele pas l'ordre reel des picks.
