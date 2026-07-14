# Product Requirements

## Surfaces produit

### 1. Desktop ARAM Companion

Capacites attendues :

- Detection du client LoL ouvert.
- Lecture du lockfile local uniquement sur la machine de l'utilisateur.
- Connexion aux endpoints locaux autorises.
- Detection lobby/champ select/game pour ARAM.
- Historique ARAM personnel.
- Stats par champion, role ARAM implicite, type de build, duree, patch.
- Recommandations items/runes contextuelles.
- Cache local d'assets Data Dragon.
- Mode strictement local par defaut.

Critere de qualite :

- aucun secret Riot dans le client distribue ;
- aucun comportement automatisant le gameplay ;
- logs utiles mais sans fuite de donnees sensibles ;
- fonctionnement degrade si LoL n'est pas ouvert.

### 2. Web Pro Draft Intelligence

Capacites attendues :

- Organisations multi-equipes.
- Roles et permissions.
- Fiches joueurs et comptes lies.
- Import et synchronisation de donnees match/draft.
- Analyse par patch, region, ligue, tournoi et side.
- War Room Draft en temps reel ou quasi temps reel.
- Scenario planner pour BO1, BO3, BO5 et Fearless.
- Prediction des picks/bans adverses.
- Generation de Top 3 draft plans.
- Evaluation de draft finale.
- Recommandations items/runes/build paths contextualisees.
- Rapports exportables pour staff.

### 3. Intelligence Layer

Capacites attendues :

- Score de meta par champion/role/patch.
- Score de comfort joueur.
- Score de synergie composition.
- Score de counter et vulnerabilite.
- Score de style d'equipe.
- Detection de pocket pick.
- Detection de preparation recente via comptes connus.
- Simulation de reponses adverses.
- Explication des facteurs qui poussent chaque prediction.

## Modules fonctionnels

### Player Intelligence

- Fiche joueur.
- Role principal et roles secondaires.
- Comptes connus : officiels, soloQ, bootcamp, secondaires.
- Niveau de confiance par compte.
- Source et audit trail.
- Champion pool consolidee.
- Tendances recentes.
- Alertes pocket picks.

### Team Intelligence

- Tendances de draft.
- Priorites de bans.
- Picks comfort.
- Patterns blue/red side.
- Adaptation selon adversaire.
- Historique en BO series.
- Styles de jeu preferes : dive, poke, scaling, front-to-back, pick, split, skirmish.

### Draft Intelligence

- Prediction pick/ban next step.
- Simulation de draft complete.
- Evaluation des flex picks.
- Gestion des contraintes Fearless.
- Gestion de First Selection quand applicable.
- Top 3 plans avec risques et alternatives.

### Build Intelligence

- Items et runes recommandes par champion, role, patch, matchup, draft alliee, draft ennemie.
- Comparaison de builds gagnes dans des contextes similaires.
- Adaptation selon menace : burst AP, double tank, poke, hard engage, sustain, anti-heal.
- Timing des power spikes.

## Qualite attendue

- Chaque recommandation doit exposer "pourquoi".
- Chaque prediction doit exposer probabilite et confiance.
- Les utilisateurs doivent pouvoir contester/corriger les donnees.
- Les corrections humaines doivent devenir des signaux de qualite, pas des hacks.
- Les rapports doivent distinguer fait, inference et hypothese.
