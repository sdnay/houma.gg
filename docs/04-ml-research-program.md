# ML Research Program

## Dataset De Reference Disponible

Le generateur `draft_match_composition` schema 1 produit des JSONL reproductibles par fenetre temporelle, patch, queue, plateforme et qualite. Il fournit bans ordonnes, composition finale, resultat et provenance, mais expose explicitement `pickOrderAvailable: false`.

Ce dataset peut alimenter les premieres baselines de valeur de composition, synergies et counters. Il ne doit pas etre utilise pour entrainer une prediction de prochaine action tant qu'une source autorisee de sequence de draft n'est pas integree.

## Objectif

Developper un moteur scientifique de prediction et recommandation pour League of Legends, en combinant modeles probabilistes, machine learning, deep learning, simulation et expertise metier.

L'IA generative n'est pas le modele de verite. Elle explique, orchestre et transforme les sorties modeles en langage coachable.

## Taches de prediction

### Pick/Ban Next Action

Predire la prochaine action probable dans une draft.

Sortie minimale :

- distribution de probabilite top K ;
- calibration ;
- explication des features principales ;
- alternatives plausibles ;
- incertitude.

### Draft Outcome Evaluation

Estimer la force d'une draft complete ou partielle.

Variables importantes :

- champions ;
- roles ;
- side ;
- patch ;
- joueurs ;
- champion comfort ;
- synergies ;
- counters ;
- damage profile ;
- engage/disengage ;
- scaling ;
- objective control ;
- historique equipe/adversaire.

### Series Optimization

Optimiser une serie BO3/BO5, surtout en Fearless.

Le modele doit considerer :

- champions consommes ;
- profondeur champion pool ;
- ordre des games ;
- probabilite d'adaptation adverse ;
- valeur de garder un comfort pick pour plus tard ;
- scenario de score dans la serie.

### Item And Rune Recommendation

Recommander items/runes/build paths selon draft et contexte.

Sources d'apprentissage :

- games gagnees similaires ;
- patch ;
- champion role ;
- matchup ;
- duree ;
- menaces adverses ;
- style de composition ;
- niveau de jeu.

## Familles d'algorithmes candidates

### Baselines obligatoires

- frequences conditionnelles par patch/equipe/joueur ;
- regression logistique ;
- Elo/Glicko-like team strength ;
- heuristiques expertes explicites.

Ces baselines sont necessaires pour verifier que les modeles complexes apportent une vraie valeur.

### Modeles probabilistes

- Bayesian hierarchical models pour combiner meta globale, equipe et joueur ;
- Plackett-Luce / ranking models pour priorites de picks ;
- calibration isotonic/Platt pour probabilites exploitables.

### Machine learning tabulaire

- XGBoost et LightGBM pour features tabulaires riches ;
- Random Forest comme baseline robuste ;
- SHAP ou equivalent pour interpretabilite.

References primaires :

- XGBoost: https://arxiv.org/abs/1603.02754
- LightGBM: https://papers.nips.cc/paper/6907-lightgbm-a-highly-efficient-gradient-boosting-decision-tree

### Sequence models

- Transformers pour modeler la draft comme sequence de tokens picks/bans/roles/side/patch ;
- RNN/GRU/LSTM comme baselines sequence ;
- masked modeling pour estimer les picks caches ou probables.

Reference primaire :

- Attention Is All You Need: https://arxiv.org/abs/1706.03762

### Graph models

Representer le domaine comme graphe :

- champion-champion synergy ;
- champion-counter ;
- player-champion ;
- team-style ;
- item-champion ;
- patch-change.

Options :

- graph embeddings ;
- graph neural networks ;
- link prediction pour synergies/counters rares.

### Simulation et decision

- Monte Carlo Tree Search pour explorer les arbres de draft ;
- minimax / expectimax pour adversaire rationnel mais incertain ;
- contextual bandits pour apprendre la valeur de recommandations ;
- reinforcement learning en environnement simule, seulement apres baselines solides.

Reference primaire :

- UCT / Monte Carlo planning: https://ggp.stanford.edu/readings/uct.pdf

### Recherches MOBA/esport utiles

- Champion Recommendation in League of Legends Using Machine Learning: https://www.iccs-meeting.org/archive/iccs2023/papers/140760152.pdf
- Predicting Draft Picks in DotA 2 using Machine Learning: https://ojs.aaai.org/index.php/AIIDE/article/view/12899
- League of Legends Real-Time Result Prediction: https://arxiv.org/abs/2309.02449
- Sequential Item Recommendation in the MOBA Game Dota 2: https://arxiv.org/pdf/2201.08724

## Evaluation

Les evaluations doivent utiliser des splits temporels :

- entrainer sur le passe ;
- valider sur une periode posterieure ;
- tester sur une periode encore posterieure ;
- separer par patch quand necessaire.

Metriques :

- log loss ;
- Brier score ;
- top-1/top-3/top-5 accuracy ;
- expected calibration error ;
- lift vs baseline ;
- regret de draft simule ;
- win probability delta ;
- precision des alertes pocket pick ;
- feedback humain staff.

## Anti-leakage

Interdit :

- entrainer avec des informations disponibles seulement apres la draft pour predire la draft ;
- melanger matchs du futur dans training ;
- evaluer sur memes series ou memes patchs sans controle ;
- utiliser resultats de game comme feature pre-draft.

## Model cards

Chaque modele promu doit avoir :

- objectif ;
- donnees d'entrainement ;
- fenetre temporelle ;
- features ;
- metriques ;
- limites ;
- biais connus ;
- date de validite ;
- proprietaire ;
- statut : research, staging, production.
