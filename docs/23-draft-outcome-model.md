# Draft Outcome Model

## Statut

La baseline outcome de phase 6 est implementee et backtestee. Son run local est `insufficient_data` car aucun match autorise ne couvre la fenetre demandee. Elle n'est donc pas utilisable pour produire une probabilite de victoire dans la War Room.

Artefact local :

`a13dc35b3699d4b67b0a2f03e670cbc0876b8b1fc42e79cdfc3a0e33c9837af8`

## Estimator

`draft-outcome-logistic-v1` utilise `sklearn.linear_model.LogisticRegression` avec :

- regularisation L2 ;
- matrice CSR sparse ;
- solveur `liblinear` ;
- `C = 1.0` versionne ;
- graine deterministe ;
- maximum de 1 000 iterations.

Features pre-draft uniquement :

- champion-role signe `+1` cote blue et `-1` cote red ;
- identite major.minor du patch.

Exclusions anti-leakage : duree, kills, objectifs, items, timeline et toute information produite apres la draft.

Documentation primaire :

- https://scikit-learn.org/stable/modules/generated/sklearn.linear_model.LogisticRegression.html
- https://scikit-learn.org/stable/modules/calibration.html

## Evaluation

Le split est strictement temporel. La baseline de comparaison est le taux de victoire blue sur le train.

Metriques : Brier, log loss et ECE. La promotion exige que Brier et log loss soient tous deux strictement inferieurs a la baseline globale, avec au moins 200 matchs train et 100 matchs test.

Commande :

```bash
pnpm data:backtest:draft-outcome -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --train-end 2026-07-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420
```

## Registre De Modeles

La migration `0026_draft_outcome_model_registry.sql` persiste :

- specification et contenu sources hashes ;
- artefact content-addressed ;
- tailles train/test ;
- statut d'evaluation ;
- metriques modele et baseline ;
- raison d'echec ;
- intercept et coefficients uniquement pour un run `passed`.

Endpoint :

`GET /v1/organizations/:organizationId/analytics/draft-outcome/status?patch=16.13`

L'endpoint exige `report:read` et n'expose pas de coefficients. Il indique seulement la provenance, les metriques et `modelAvailable`.

## Garde-Fous

- le resultat de match est uniquement la cible ;
- aucune identite joueur ;
- aucune reconstruction de pick order ;
- aucune evaluation partielle sans politique explicite de features manquantes ;
- aucun serving depuis un run `failed` ou `insufficient_data` ;
- model card et coefficients versionnes dans le meme artefact.
