# Agent System

## Principe

Les agents IA ne sont pas une source de verite autonome. Ils lisent les sorties du data platform, des modeles, des simulations et des regles metier, puis les transforment en actions, explications et rapports.

Chaque agent doit declarer :

- ses entrees ;
- ses sorties ;
- ses limites ;
- ses dependances data/modeles ;
- son niveau de confiance ;
- les sources utilisees.

## Agents specialises

### Meta Agent

Role :

- comprendre le patch ;
- suivre la meta pro et elite soloQ ;
- detecter les champions/items/runes en hausse ou baisse ;
- separer winrate brut et priorite strategique.

Sorties :

- meta report ;
- champion priority matrix ;
- patch risk notes.

### Opponent Scout Agent

Role :

- analyser l'equipe adverse ;
- detecter patterns de draft ;
- consolider comptes connus ;
- signaler pocket picks et preparation recente.

Sorties :

- opponent dossier ;
- player risk cards ;
- predicted bans/picks.

### Player Pool Agent

Role :

- modeler les champion pools de notre equipe ;
- mesurer comfort, recence, performance et disponibilite Fearless ;
- identifier gaps d'entrainement.

Sorties :

- champion pool matrix ;
- practice priorities ;
- risk warnings.

### Draft Agent

Role :

- proposer picks/bans ;
- expliquer les compromis ;
- evaluer flex, counters, synergies ;
- produire Top 3 draft plans.

Sorties :

- draft recommendations ;
- probability table ;
- scenario tree.

### Fearless Agent

Role :

- optimiser la serie entiere ;
- gerer champions consommes ;
- proposer plans Game 1/2/3/4/5 ;
- eviter de bruler inutilement les picks critiques.

Sorties :

- series plan ;
- champion budget ;
- adaptation map.

### Build Agent

Role :

- recommander items/runes/build paths apres draft ;
- justifier selon menaces et win conditions ;
- comparer avec games similaires gagnees.

Sorties :

- build plan by champion ;
- adaptation triggers ;
- power spike timeline.

### Research Agent

Role :

- lire papiers et experimentations ;
- proposer nouveaux modeles ;
- suivre resultats offline ;
- empecher le produit d'adopter des modeles non prouves.

Sorties :

- research notes ;
- experiment plans ;
- model evaluation summaries.

### Coach Agent

Role :

- transformer l'analyse en langage staff ;
- preparer briefs ;
- generer questions utiles ;
- expliquer risques et alternatives sans surpromettre.

Sorties :

- pre-match brief ;
- draft room summary ;
- post-draft gameplan.

### Compliance Agent

Role :

- verifier les limites Riot, privacy et anti-cheat ;
- signaler les donnees ou features a risque ;
- exiger sources et consentement quand necessaire.

Sorties :

- compliance review ;
- risk flags ;
- launch blockers.

## Contrat de sortie standard

Toute recommandation agent doit contenir :

- recommendation ;
- confidence ;
- evidence ;
- assumptions ;
- risks ;
- alternatives ;
- data freshness ;
- model version si applicable.

## Interdictions agents

- Inventer une statistique.
- Cacher l'incertitude.
- Exposer des comptes prives sans permission.
- Donner des instructions de contournement.
- Transformer une hypothese en fait.
