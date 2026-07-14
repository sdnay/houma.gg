# ML Avance Et Registre D'Experiences

## Statut

Implementation de recherche terminee. Promotion produit `gated` par les datasets autorises, l'extra PyTorch et les evaluations temporelles.

## Registre

La table `lol_analytics.advanced_model_experiments` enregistre :

- famille et versions candidat/baseline ;
- dataset et split temporel ;
- hashes source, specification, artefact et rollback ;
- metriques candidat/baseline ;
- intervalles apparies ;
- drift, calibration et couts ;
- decision `promote`, `reject` ou `hold`.

Une promotion exige `evaluation_status = passed` et un artefact de rollback. Les poids ne sont jamais exposes par l'API.

Endpoint : `GET /v1/organizations/:organizationId/analytics/advanced-experiments`.

## Gate Commun

`AdvancedModelEvaluator` impose :

- au moins 500 observations futures par defaut ;
- Brier et log loss avec intervalle superieur strictement sous zero contre la baseline ;
- moving-block bootstrap pour conserver la dependance temporelle locale ;
- regression ECE maximale de 0,01 ;
- drift Jensen-Shannon maximal de 0,10 ;
- serving p95 maximal de 100 ms ;
- cout entrainement et taille artefact traces.

## Candidats

### Hierarchique

`hierarchical-beta-binomial-v1` effectue un partial pooling global, patch, role puis champion-role. Les petits echantillons reviennent vers leur parent plutot que de produire un taux extreme.

### Sequence Transformer

`draft-sequence-transformer-v1` est une architecture PyTorch optionnelle avec embeddings champion, side, action, role et position, encodeur Transformer, tete prochaine action et tete outcome. Elle exige les vraies sequences manuelles, jamais un ordre reconstruit depuis Match-V5.

Source primaire : https://proceedings.neurips.cc/paper/7181-attention-is-all-you-need

### Champion GCN

`champion-composition-gcn-v1` propage les embeddings sur une adjacence champion-role normalisee avant de scorer la composition signee.

Source primaire : https://arxiv.org/abs/1609.02907

### Expectimax

`draft-expectimax-v1` maximise les tours de l'equipe active et integre les tours adverses selon leur politique predite. Horizon, cache, budget de noeuds et troncature sont explicites. Il reste candidat face au beam Phase 6.

Recherche de reference sur politiques/value networks et tree search : https://doi.org/10.1038/nature16961

### Calibration Et Drift

`temperature-scaling-v1` calibre sur une fenetre separee. Le drift des distributions de prediction est mesure par divergence Jensen-Shannon.

Source primaire : https://proceedings.mlr.press/v70/guo17a.html

### Adaptation Causale

`draft-adaptation-aipw-v1` utilise propensity et modeles outcome, entraines sur le passe puis evalues sur le futur. Il expose effet moyen, intervalle bootstrap et fraction de propensities clippees. Le resultat reste observationnel et depend de l'hypothese d'absence de confondeur non mesure.

## Execution

```bash
pnpm data:evaluate:advanced-model -- \
  --input ../../docs/examples/advanced-experiment-empty.json \
  --output-root ../../artifacts/datasets
```

Run local du 2026-07-13 : artefact `7b1504d1426d9cfe4a2e4f15694231bc6d52e7f998d106d1e5855e37e9f814ce`, `insufficient_data`, decision `hold`, raison `minimum_observations_not_met`.

L'extra neural s'installe uniquement dans un environnement de recherche : `uv sync --extra research`. Il ne fait pas partie du runtime API.
