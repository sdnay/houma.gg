# Draft Intelligence

## Statut

La phase 6 est active. La premiere tranche verticale relie la War Room aux sorties statistiques de phase 5 pour la prochaine action d'une session manuelle.

Cette tranche ne produit pas encore de probabilite de victoire de draft complete. La simulation et les recommandations multi-picks restent bloquees tant qu'un outcome model n'a pas passe son gate temporel.

## Contrat De Prediction

Pour une session connectee, le web derive le prochain tour depuis `STANDARD_DRAFT_SEQUENCE`, puis appelle :

`GET /v1/organizations/:organizationId/analytics/draft-actions/next?patch=<patch>&sequence=<turn>&limit=200`

La reponse Zod-validee doit conserver :

- `source: manual_completed_sessions` ;
- `pickOrderAvailable: true` ;
- version, statut, taille et hash du run ;
- cote et type d'action du contexte ;
- probabilite de Dirichlet des champions observes ;
- probabilite commune des champions non observes ;
- taille de l'univers champion.

Le client refuse un patch, une sequence ou une taille d'univers incoherents.

## Conditionnement Sur La Draft Active

La baseline est calculee sur l'univers Riot complet. Avant affichage, la War Room :

1. retire tous les champions deja picks ou bans ;
2. reconstitue les champions non observes avec `unseenChampionProbability` ;
3. calcule la masse probabiliste encore legale ;
4. renormalise chaque candidat legal par cette masse ;
5. classe deterministement par probabilite, puis par nom ;
6. affiche les trois premieres branches.

La probabilite affichee est donc conditionnelle aux actions deja enregistrees. Elle reste une posterior de recherche, pas une confiance calibree en production.

## Etats Produit

- `loading` : baseline ou registre en chargement ;
- `available` : distribution legale et Top 3 disponibles ;
- `insufficient_data` : run vide ou baseline absente ;
- `complete` : les 20 actions sont enregistrees ;
- `error` : contrat, univers ou service incoherent.

Un `404` de baseline devient `insufficient_data`, pas une panne. L'UI connectee n'utilise jamais les fixtures de demonstration comme fallback silencieux.

## Branches Top 3

Les cartes connectees sont nommees `next-action branches`. Elles exposent :

- champion et portrait Riot ;
- action pick ou ban ;
- probabilite posterieure conditionnelle ;
- nombre d'actions historiques observant ce champion ;
- source manuelle et tour courant.

Elles ne portent ni `winProbability`, ni win condition generee, ni score composite invente. Le bouton `Track` ne modifie pas la draft ; il marque uniquement la branche suivie par l'analyste.

## Garde-Fous

- aucune reconstruction d'ordre depuis Match-V5 ;
- aucun champion deja utilise propose ;
- aucune renormalisation si la masse legale est nulle ;
- aucun fallback vers les donnees demo en session connectee ;
- simulation desactivee tant que l'outcome model n'est pas valide ;
- agent generatif affiche comme non connecte tant qu'il ne peut pas citer les preuves versionnees.

## Verification

Les tests couvrent le contrat HTTP, le chargement des 173 candidats possibles, l'exclusion des champions deja drafts, la renormalisation, les univers incompatibles et les runs vides.

Le rendu a ete controle sans overflow a 1844 px et 390 px, avec quatre destinations dans la navigation mobile et aucune erreur console.
