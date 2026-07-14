# Evaluation Des Baselines

## Principe

Aucun modele statistique n'est promu parce qu'il produit des nombres plausibles. La promotion exige une evaluation temporelle reproductible, une comparaison avec une heuristique simple, des metriques de calibration et une model card content-addressed.

## Champion Role

La coupure temporelle est stricte : les observations avant `train_end` entrainent la baseline champion-role ; les observations posterieures forment le test.

Metriques :

- Brier score binaire ;
- log loss ;
- expected calibration error sur 10 bins ;
- memes metriques pour la baseline du taux global d'entrainement.

Gate : le Brier du modele doit etre strictement inferieur au Brier de la baseline globale. Des minimums separes de 100 observations train et test empechent toute conclusion sur un echantillon insuffisant.

Commande :

```bash
pnpm data:backtest:statistical-baseline -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --train-end 2026-07-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420
```

## Prochaine Action

Le split temporel porte uniquement sur les actions de sessions manuelles terminees. La distribution conditionnelle par sequence est estimee sur le train et evaluee sur les actions futures.

Metriques :

- log loss multiclasses ;
- Brier multiclasses ;
- top-1 accuracy ;
- expected calibration error ;
- comparaison a une distribution uniforme sur l'univers champion.

Gate : log loss et Brier doivent tous deux battre la baseline uniforme. Des minimums de 100 actions train et test s'appliquent.

Commande :

```bash
pnpm data:backtest:draft-action-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --train-end 2026-07-01T00:00:00Z \
  --patch 16.13
```

## Artefacts Locaux

Chaque rapport est ecrit dans `artifacts/datasets/evaluations/<artifact_sha256>/report.json`. Le hash couvre la specification et le resultat ; une relance identique retourne le meme artefact.

Etat local au 2026-07-12 :

- champion-role : `508e89cc7755e617343946d6870dc6fe4544b2dde0922e196df6956b0a8b245e`, `insufficient_data`, 0 train / 0 test ;
- prochaine action : `141625bd025ce38a71cb9350539ee343e131b992734d7e8f547573dd030107bd`, `insufficient_data`, 0 train / 0 test.

Les tests synthetiques prouvent le calcul des metriques, la separation temporelle, l'idempotence et le fonctionnement du gate lorsqu'un signal stable bat l'heuristique. Ils ne remplacent jamais une evaluation sur donnees Riot ou esport autorisees.

## Model Cards

Les rapports portent au minimum :

- usage prevu et usages interdits ;
- algorithme et parametres ;
- filtres et frontiere des donnees ;
- disponibilite ou non de l'ordre des picks ;
- metriques modele et baseline ;
- decision de promotion et raison explicite.

Une evaluation `insufficient_data` ou `failed` bloque toute revendication de performance et toute promotion produit.

## Outcome De Draft

La regression logistique complete-draft utilise un split temporel strict, des features champion-role signees et le patch. Le gate exige que Brier et log loss battent tous deux le taux global d'entrainement. Le score n'est applique qu'a dix picks avec roles explicites.

## Recherche Et Gameplans

La recherche beam n'est pas un modele promu autonome : elle orchestre uniquement des baselines et un outcome deja gates. La confiance affichee derive de l'ECE outcome ; la masse de scenarios reste exposee separement.

Les item sets sont descriptifs. Ils exposent posterior, Wilson et similarite, mais ne sont jamais presentes comme un effet causal des items sur la victoire ni comme un ordre d'achat.
