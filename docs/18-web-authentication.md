# Authentification Web

## Contrat

Le navigateur utilise OIDC Authorization Code avec PKCE via `oidc-client-ts`. Aucun secret client, mot de passe, role ou identite n'est embarque dans le bundle.

Le jeton est conserve dans `sessionStorage`, transmis uniquement dans l'en-tete `Authorization: Bearer`, puis verifie par l'API. Le role effectif reste derive du membership PostgreSQL.

Le callback est execute en single-flight par URL. Cette protection rend l'echange du code idempotent face au double cycle d'effets React en developpement, sans autoriser la reutilisation d'un code OIDC.

## Configuration Publique

Les variables suivantes sont publiques et peuvent etre exposees par Vite :

- `VITE_OIDC_AUTHORITY`
- `VITE_OIDC_CLIENT_ID`
- `VITE_OIDC_REDIRECT_URI`
- `VITE_OIDC_POST_LOGOUT_REDIRECT_URI`
- `VITE_OIDC_SCOPE`
- `VITE_ORGANIZATION_ID`

Les trois premieres doivent etre configurees ensemble. `VITE_ORGANIZATION_ID` doit correspondre a une organisation dont le sujet OIDC est membre.

## Etats Produit

- `unconfigured` : workspace de demonstration, aucune requete metier authentifiee ;
- `anonymous` : fournisseur configure, connexion disponible ;
- `loading` : restauration de session en cours ;
- `authenticated` : lecture de la derniere session de draft autorisee ;
- `error` : erreur OIDC exposee sans degradation vers une fausse identite.

La route `/auth/callback` finalise le code OIDC. Le renouvellement silencieux et le suivi de session sont actives.

## Fournisseur Local Valide

Le developpement local utilise Keycloak `26.7.0`, publie uniquement sur `127.0.0.1:8180` :

- realm importe depuis `infra/identity/keycloak/lol-intelligence-realm.json` ;
- client navigateur public `lol-intelligence-web` ;
- Authorization Code uniquement, PKCE `S256` obligatoire ;
- Direct Access Grant, implicit flow et service account desactives ;
- audience `lol-intelligence-api` ajoutee au jeton d'acces uniquement ;
- mot de passe du proprietaire injecte par `OIDC_DEV_USER_PASSWORD`, jamais versionne ;
- sujet local stable rattache au membership PostgreSQL par `BOOTSTRAP_OWNER_SUBJECT`.

Demarrage et controle :

```bash
pnpm auth:up
pnpm organization:create
pnpm readiness:local
```

Le mode Keycloak `start-dev` est strictement local. Il ne constitue ni la configuration TLS, ni le stockage, ni le fournisseur retenu pour la production.

## Donnees De Draft

Apres authentification, le frontend charge jusqu'a 50 sessions de l'organisation, permet d'en selectionner ou d'en creer une, puis charge son detail. Picks et bans sont reconstruits depuis les actions persistantes et resolus avec le catalogue officiel Riot.

Le composeur de draft contraint chaque commande au prochain tour standard, exclut les champions deja actifs, transmet `expectedRevision` et recharge la session apres un conflit. L'annulation conserve la trace serveur de la correction. La creation rattache l'equipe du staff au roster tenant et conserve l'adversaire comme equipe externe si necessaire.

Le workspace non authentifie conserve une surface de demonstration explicitement marquee. Des qu'un tenant est authentifie, un tenant vide affiche uniquement un etat vide : aucune composition, recommandation ou probabilite fictive n'est rendue.

## Reste A Faire

- choisir et configurer le fournisseur OIDC de production ;
- permettre la selection d'organisation pour les utilisateurs multi-tenant ;
- permettre le changement d'organisation aux utilisateurs multi-tenant ;
- tester visuellement completion et archivage contre un tenant peuple ;
- valider callback, renouvellement et logout contre le fournisseur de production retenu.
