# Open Questions

## Produit

- Nom du produit.
- Besoin multi-langue des l'ouverture ou francais/anglais plus tard.
- Type de clients vises en premier : club amateur, academy, pro staff, analyste solo.

## Data

- Sources pro match/draft autorisees et licences disponibles.
- Volume cible de matchs historiques.
- Strategie d'import scrim data.
- Politique de retention des comptes lies.
- Besoin d'un data sharing entre organisations ou isolation stricte uniquement.

## ML/R&D

- Niveau GPU disponible.
- Choix experiment tracking : MLflow ou alternative.
- Niveau d'interpretabilite exige pour staff.

## Produit pro / compliance

- Process de declaration Riot Developer Portal.
- Conditions commerciales si le produit devient payant.
- Mentions legales necessaires pour organisations.
- Politique vis-a-vis de streamer mode et changements Riot privacy.

## Architecture

- Choix du fournisseur OIDC/JWT de production pour l'authentification organisationnelle ; Keycloak local est valide uniquement pour le developpement.
- Choix infra : cloud provider, region, isolation tenant.

## Desktop

- OS cible initial : Windows seulement ou Windows/macOS.
- Distribution : installer signe ou usage local dev.
- Installation du SDK Windows et strategie de signature du binaire.
- Capture ARAM manuelle uniquement ou opt-in automatique dans une version distribuee.

## Decisions Closes

- Web pro prioritaire puis desktop ARAM sur packages partages.
- War Room professionnelle avec contrats API reels et gates explicites.
- Routing React charge par feature et routes privees fail-closed.
- Premiers modeles industrialises : next action, outcome, search, Fearless et items contextuels.
- Cache desktop SQLite local sans identite joueur.
- LCU limitee a la phase gameflow ; Live Client limite a `allgamedata`, en lecture seule.
