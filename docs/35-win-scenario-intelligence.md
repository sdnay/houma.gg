# Win Scenario Intelligence

## Statut

Contrat produit valide pour la prochaine phase club-first. Ce document relie la collecte de donnees, la Draft Room, le scouting, la simulation, les gameplans et les futurs modeles ML autour d'un objectif commun.

## Objectif

Maximiser la probabilite calibree de gagner une Game et une serie en tenant compte :

- du patch et de la region active ;
- des joueurs, roles, champion pools et comptes autorises ;
- du coach, de l'equipe adverse et de leurs adaptations observees ;
- du side, de First Selection, du format et des contraintes Fearless ;
- de toutes les reponses adverses plausibles pendant la draft ;
- des conditions de victoire et de defaite produites par chaque composition ;
- des fenetres de puissance, objectifs, lanes, items et ressources ;
- de l'incertitude et des scenarios hors distribution.

Le produit ne garantit jamais une victoire. Il augmente la qualite de preparation et de decision en classant des scenarios reproductibles, expliques et backtestes.

## Unite De Decision

Une recommandation n'est pas seulement un champion. Elle forme un `WinScenario` versionne contenant :

- etat de draft et reponse adverse probable ;
- probabilite et confiance calibrees ;
- pire branche plausible et robustesse du plan ;
- cinq assignments joueur-role-champion ;
- win conditions et lose conditions ;
- jalons temporels et objectifs contestables ;
- matchups, priorites de lane et besoins de couverture ;
- profils de degats, engage, disengage, scaling et controle de zone ;
- ensembles d'items contextuels et conditions de bascule ;
- preuves, patch, echantillon, version de modele et limites.

## Arbre De Scenarios

Le moteur represente la draft comme un arbre partiellement observable :

1. les noeuds de notre equipe maximisent l'utilite attendue et la robustesse ;
2. les noeuds adverses suivent une politique probabiliste apprise par equipe, coach, joueur et patch ;
3. chaque branche respecte roles, bans, side, ordre, Fearless et capital champion ;
4. les branches rares mais dangereuses restent visibles comme risques ;
5. les Top 3 plans exposent valeur attendue, pire cas, masse couverte et cout d'opportunite.

Les baselines beam et expectimax restent obligatoires. MCTS, Transformer ou reinforcement learning ne sont promus que s'ils battent ces baselines sur des splits temporels reels.

## Win Et Lose Conditions

Les conditions sont des sorties structurees, pas du texte libre genere :

- `lane_state` : priorite attendue, volatilite, besoin de cover et risque de dive ;
- `power_window` : niveaux, objets, transformations et timings de scaling ;
- `objective_window` : dragon, void grubs, herald, baron, siege et soul point ;
- `fight_shape` : front-to-back, pick, dive, split, kite, poke ou disengage ;
- `resource_dependency` : gold, experience, tempo, vision et summoner spells ;
- `failure_trigger` : evenement qui invalide ou degrade fortement le plan ;
- `recovery_branch` : adaptation encore viable apres un etat defavorable.

Une lose condition doit indiquer son signal observable, sa severite, sa probabilite et les actions preventives preparees avant le match.

## Fenetres De Play

Le systeme peut preparer des fenetres de play a partir de donnees autorisees :

- avant la Game : playbook complet et conditions de declenchement ;
- pendant une draft autorisee : reponses pick/ban et branches restantes ;
- pendant un scrim controle : comparaison avec les conditions prevues ;
- apres la Game : evaluation des opportunites, erreurs et hypotheses.

Il ne fournit aucune automation gameplay, information cachee, input automatique ou assistance live interdite par le reglement de la competition. Pour un match officiel, les recommandations disponibles en direct respectent strictement les droits du staff et les regles du tournoi.

## Moteur D'Items Contextuel

Le moteur d'items separe quatre problemes :

1. valeur theorique de l'objet selon les statistiques du patch ;
2. valeur conditionnelle selon champion, role, matchup et compositions ;
3. valeur temporelle selon gold disponible et prochaine fenetre de combat ;
4. valeur adaptative selon les menaces et l'etat de Game observe.

Les premieres versions recommandent des ensembles finaux et points de bascule descriptifs. Un ordre d'achat n'est affiche que si les evenements timeline permettent de le reconstruire sans ambiguite. Les comparaisons utilisent cout, statistiques effectives, uptime, mitigation, degats, survie et probabilite de terminer l'objet avant la prochaine fenetre.

## Donnees Requises

- toutes les versions et assets Data Dragon avec delta entre patches ;
- notes de patch officielles structurees et sourcees ;
- matchs pro, drafts ordonnees et resultats par patch ;
- Match-V5 et timelines des comptes publics ou autorises ;
- rangs SoloQ, roles, champion mastery et activite ;
- rosters historiques, coachs, side, format, tournoi et enjeu ;
- propres scrims et drafts du club avec controle d'acces ;
- annotations staff sur plan, execution, surprise et resultat.

Les comptes volontairement caches ne sont jamais devines ou deanonymises. La couverture des comptes devient une feature d'incertitude du modele.

## Programme De Modeles

Ordre de promotion obligatoire :

1. frequences conditionnelles et heuristiques expertes ;
2. modeles bayesiens hierarchiques et regression logistique ;
3. gradient boosting pour outcome, win conditions et items ;
4. modele sequence pour politique de draft adverse ;
5. graphe champion-joueur-equipe-item-patch ;
6. expectimax ou MCTS pour recherche de scenarios ;
7. apprentissage de politique uniquement dans un simulateur evalue.

L'IA generative explique les sorties, prepare les rapports et interroge les preuves. Elle ne produit ni probabilite, ni win condition, ni recommandation d'item sans resultat structure du moteur.

## Evaluation

Metriques draft : log loss, Brier, ECE, Top-1/3/5, couverture de masse et regret simule.

Metriques outcome : log loss, Brier, calibration par patch, pire sous-groupe et lift contre baseline.

Metriques scenarios : probabilite de serie, worst-case value, robustesse au changement de politique adverse et cout Fearless.

Metriques items : delta de valeur au timing, survie, degats, objectifs, regret face aux alternatives et calibration conditionnelle.

Evaluation produit : adoption staff, temps de preparation, branches correctement anticipees, surprises detectees et decisions revisees. Le resultat victoire/defaite seul ne suffit pas a attribuer causalement la valeur d'une recommandation.

Tous les splits sont temporels et separent series, patches et changements de roster. Toute feature post-draft ou post-timing est interdite pour une prediction anterieure.

## Surfaces Produit Cibles

- `Draft Room` : board visuel, deux rosters, arbre de reponses et Top 3 robustes ;
- `Opponent` : politique du coach, comfort, flex, adaptations et couverture ;
- `Comps` : identites de composition et conditions structurees ;
- `Plans` : playbooks, signaux, preventions et branches de recovery ;
- `Simulations` : arbre interactif et stress tests ;
- `Data Explorer` : preuves pro/SoloQ, timelines et exports reproductibles ;
- `Build` : items contextuels, timing, alternatives et sensibilite.

## Ordre De Construction

1. Patch Intelligence et normalisation des versions : registre officiel, provenance et selecteur Draft Room livres ; backfill de contenu historique encore progressif ;
2. registre des comptes pro publics/autorises et couverture SoloQ : preuves, resolution, attribution Match-V5 et tableau roster livres ; connecteurs documentaires a enrichir sans deanonymisation ;
3. Draft Room visuelle avec adversaire et rosters lies ;
4. features de coach, equipe, joueur et adaptation ;
5. schema WinScenario et moteur win/lose conditions ;
6. moteur d'items temporel ;
7. datasets et backtests reels ;
8. promotion progressive des modeles ;
9. agents LoL au-dessus des preuves et modeles promus.

## Definition De Sortie

La capacite est exploitable quand un staff peut choisir une rencontre, un patch et un adversaire, explorer les Top 3 drafts robustes, consulter les reponses probables, comprendre les win/lose conditions, preparer les fenetres de play et comparer les items, avec couverture, preuves, incertitude et evaluation temporelle visibles.
