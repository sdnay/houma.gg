# LoL Domain Intelligence

## Concepts fondamentaux

- Patch : contexte temporel principal. Une statistique sans patch est dangereuse.
- Side : blue/red side de la carte, distinct de l'ordre de draft en 2026.
- First Selection : mecanique competitive 2026 permettant de choisir le side ou l'ordre de selection ; le premier pick n'est plus deduit automatiquement du blue side.
- Pick/ban phase : sequence contrainte ou l'ordre d'information compte.
- Flex pick : champion pouvant aller sur plusieurs roles, augmentant l'incertitude.
- Comfort pick : champion que le joueur maitrise particulierement.
- Pocket pick : pick rare ou cache, souvent prepare pour contexte precis.
- Meta pick : champion fort dans le patch ou tres priorise par les pros.
- Counter pick : reponse forte a un champion, une lane ou une composition.
- Synergie : interaction positive entre champions, timings, engage, damage profile ou win condition.

## Fearless Draft

Reference initiale verifiee : Riot a introduit Fearless Draft en 2025 et l'a etendu sur la saison competitive. Dans ce format, les champions selectionnes dans les manches precedentes d'une serie deviennent indisponibles pour les deux equipes dans les manches suivantes.

Implications produit :

- Le moteur ne doit pas optimiser une game isolee quand le format est BO3/BO5.
- Chaque pick consomme une ressource de champion pool pour la suite.
- Le systeme doit simuler la serie entiere.
- Les comfort picks doivent etre geres comme capital strategique.
- Une draft Game 1 peut etre volontairement sous-optimale si elle force de meilleures positions Game 2/3/4/5.

Sources :

- https://lolesports.com/en-GB/news/looking-ahead-lol-esports-2025
- https://lolesports.com/en-GB/news/fearless-draft-takes-over-2025
- https://lolesports.com/news/season-start-2026-lol-esports

## Meta Intelligence

La meta doit etre modelee comme une combinaison :

- patch notes et changements champions/items/runes ;
- priorite pro play ;
- performance elite soloQ ;
- tendances regionales ;
- strategies dominantes ;
- adaptation des equipes ;
- biais de disponibilite et sample size.

Ne jamais reduire la meta a un winrate global.

## Draft comme probleme de prediction

Une draft est une sequence partiellement observable :

- informations connues : picks/bans visibles, side, patch, equipe, joueurs, historique ;
- informations cachees : preparation scrim, intention strategique, champion pool reel ;
- contraintes : roles, bans, champions deja pris, Fearless, first pick/side ;
- objectif : maximiser la probabilite de gagner la game ou la serie, pas seulement gagner la lane.

## Gameplan apres draft

Apres la draft, le produit doit produire :

- win condition principale ;
- conditions d'echec ;
- early plan ;
- mid game plan ;
- teamfight setup ;
- side lane plan ;
- objectifs prioritaires ;
- builds/items/runes contextuels ;
- alertes de timing.
