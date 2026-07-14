# Operational Readiness

## Objectif

La Phase 10 transforme les capacites techniques terminees en parcours exploitables avec identite, donnees autorisees, modeles promus et infrastructure de production. Aucun gate externe ne doit etre masque par une fixture ou une valeur plausible.

## Etat Courant

| Capacite | Statut | Preuve |
| --- | --- | --- |
| Identite locale OIDC/PKCE | ready | Keycloak loopback, discovery, S256 et JWKS valides |
| Tenant proprietaire | ready | organisation bootstrappee et membership owner verifie |
| Web/API authentifies | ready | callback, logout, route administration et RLS valides |
| Data Dragon | ready | snapshot `16.13.1/en_US`, portraits et items locaux |
| Gouvernance Match-V5 tenant | ready | sources revues, file bornee, worker lease et droits expirables |
| Match-V5 live | ready | cle verifiee, source tenant active et match reel visible avec timeline/quality |
| Drafts esport historiques | gated | source/licence a choisir |
| Modeles produits | hold | datasets reels insuffisants, aucune promotion autorisee |
| Desktop Windows natif | gated | Build Tools, SDK et signature absents |
| Infrastructure production | gated | cloud, region, TLS, OIDC et observabilite a choisir |

## Preflight Local

`pnpm readiness:local` emet `local-readiness-v1` sous forme JSON et retourne un code non nul si un controle local critique echoue.

Controles :

- coherence des variables OIDC navigateur/API et du tenant ;
- discovery OIDC, issuer, JWKS et PKCE S256 ;
- disponibilite API et web ;
- membership owner du sujet bootstrap ;
- presence de la cle Riot sans jamais afficher sa valeur.

Le statut `local_ready` signifie que le parcours local est utilisable et que Riot live reste gate. `ready` exige aussi une cle Riot configuree. Ce statut ne vaut pas autorisation legale de collecte ni readiness production.

Premiere preuve live le 2026-07-13 : `EUW1_7914634843`, patch 16.13, 21 frames, 998 evenements, 210 participant-frames et quatre controles qualite passes. La cle de developpement reste soumise a sa rotation Riot et ne constitue pas une credential de production.

## Parcours Local Reproductible

1. Creer `.env` depuis `.env.example` et remplacer tous les mots de passe locaux.
2. Executer `pnpm services:up`, puis `pnpm db:migrate`.
3. Executer `pnpm organization:create` avec le sujet OIDC configure.
4. Reporter l'identifiant retourne dans `VITE_ORGANIZATION_ID`.
5. Demarrer API et web, puis executer `pnpm readiness:local`.
6. Se connecter avec l'utilisateur local configure et verifier `/admin` puis `/draft`.

## Prochaine Sequence Data

1. Obtenir une cle Riot conforme au Developer Portal et documenter son proprietaire, son usage et sa rotation.
2. Enregistrer et approuver sa source dans Administration / Data operations.
3. Soumettre le `match_id` dans la file tenant, jamais par decouverte implicite de comptes.
4. Executer `pnpm data:ingest:organization-queue -- --max-jobs 25` et verifier le droit tenant.
5. Verifier checksums, stockage brut prive, tables curatees sans identites et rapports timeline.
6. Construire un manifeste borne de matchs pertinents et mesurer qualite, couverture et biais.
7. Produire les datasets temporels puis les baselines et backtests.
8. Garder les modeles en `hold` jusqu'au passage des gates de calibration, drift et provenance.

Les vraies sequences de picks/bans professionnelles exigent une source esport autorisee : Match-V5 ne permet pas de reconstruire cet ordre.

## Production

Le fournisseur local ne doit pas etre promu tel quel. La production exige au minimum :

- OIDC en HTTPS avec cycle de vie utilisateurs et MFA adapte au client cible ;
- PostgreSQL gere ou opere avec sauvegardes, restauration testee et chiffrement ;
- secrets dans un gestionnaire dedie ;
- CI/CD, staging, migrations controlees et rollback ;
- logs, metriques, traces, alertes et budgets de disponibilite ;
- revue Riot/compliance et politique de retention ;
- test de charge, audit de securite et exercice de restauration.

## Critere De Sortie

Une premiere organisation pilote peut se connecter, administrer son roster, ingerer uniquement ses sources autorisees, creer une draft et obtenir des sorties versionnees sans donnee inventee. Chaque gate externe restant est visible dans le produit et dans le preflight.
