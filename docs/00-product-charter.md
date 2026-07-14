# Product Charter

## Vision

Construire une plateforme d'intelligence competitive League of Legends capable d'aider un staff a comprendre la meta, predire les intentions adverses, simuler des drafts, optimiser les compositions et recommander des builds contextuels a partir de donnees fiables.

La plateforme doit combiner :

- data engineering robuste ;
- modeles statistiques, machine learning et deep learning ;
- simulation de draft et de series ;
- agents IA specialises LoL ;
- experience web professionnelle pour coachs et analystes ;
- application desktop locale pour usages personnels ARAM et integration client LoL autorisee.

## Utilisateurs cibles

- Coach principal.
- Strategic coach.
- Analyste data.
- Scout adversaire.
- Joueur professionnel.
- Manager esport ayant besoin de reporting.
- Utilisateur personnel pour le desktop ARAM companion.

## Principes produit

- Produit professionnel des le depart, pas MVP jetable.
- Les predictions sont probabilistes, calibrees et expliquees.
- Les recommandations doivent etre contextualisees : patch, side, format, joueurs, champion pools, draft deja revelee, historique adverse.
- La data sensible reste privee, sourcee, controlee et auditable.
- Les agents IA ne remplacent pas la decision humaine : ils augmentent le staff.
- Le produit doit marcher meme sans magie generative : la couche IA conversationnelle est un bonus d'explication, pas le coeur de la verite.

## Non-objectifs

- Pas de scripting, botting, automatisation gameplay ou input automation.
- Pas d'outil de triche in-game.
- Pas de publication de comptes secondaires de joueurs.
- Pas de promesse de prediction exacte a 100%.
- Pas de scraping sauvage ou contraire aux conditions de plateformes tierces.
- Pas de clone generaliste de site de statistiques.

## Produits dans le scope

### Desktop ARAM Companion

Application desktop locale pour usage personnel :

- detecter le client League of Legends ;
- lire les donnees locales autorisees via LCU/Live Client API quand applicable ;
- suivre les parties ARAM ;
- consolider les statistiques ARAM personnelles ;
- recommander builds/items/runes selon contexte ARAM ;
- servir de laboratoire UX et technique pour certaines briques.

### Web Pro Draft Intelligence

Plateforme web pour organisations :

- gestion equipes, joueurs, comptes connus, roles, champion pools ;
- ingestion de matchs, drafts, patchs, resultats, items, runes ;
- scouting adversaire ;
- prediction picks/bans ;
- simulation de drafts et Fearless Draft ;
- Top N draft plans ;
- recommandations builds/items/runes apres draft ;
- rapports et explications pour staff.

## Positionnement

Le produit doit etre pense comme un "competitive intelligence operating system" pour LoL, pas comme un simple dashboard de statistiques.
