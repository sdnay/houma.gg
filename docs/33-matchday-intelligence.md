# Matchday Intelligence

## Decision Produit

La plateforme ne cherche pas a reproduire une page publique de statistiques. Elle doit aider un staff professionnel a prendre une decision avant, pendant et apres un match, avec une source, une fraicheur et une limite explicites.

Le workflow de reference est :

1. `Prepare` : calendrier, adversaire, roster, comptes connus, historique et tendances de draft.
2. `Draft` : board, probabilites de prochaine action, Top 3 de branches et capital Fearless.
3. `Live` : etat officiel disponible, alertes bornees et comparaison avec le plan prepare.
4. `Review` : resultat, deviations, timings, items et apprentissages versionnes.

## Trois Niveaux De Direct

Les termes suivants ne sont jamais interchangeables :

| Niveau | Contenu | Affichage autorise |
| --- | --- | --- |
| Calendrier live | statut `running`, score, equipes, competition | `Live match` |
| Etat de jeu | champions selectionnes et statistiques en jeu transmis par le flux | `Champion state` ou `In-game feed` |
| Draft ordonnee | sequence horodatee de picks, bans et skips | `Ordered pick / ban live` |

Un flux PandaScore marque `live.supported` fournit une capacite `champion_state`. Il ne devient jamais `ordered_actions` sans contrat de source documentant la sequence de draft. La sequence ordonnee peut venir d'une capture LCU locale controlee par l'organisation, d'une integration tournoi autorisee ou d'un fournisseur contractuel.

## Sources Et Responsabilites

- Riot Data Dragon : assets champions et objets officiels, versionnes par patch.
- Riot Developer API : comptes autorises, ladder et Match-V5. Cette API ne fournit pas un catalogue esports mondial ni une draft professionnelle en direct.
- PandaScore fixtures : equipes, rosters, rencontres `upcoming` et `running`, resultats et capacite live selon le plan.
- PandaScore live WebSocket : etat en jeu selon le plan ; connexion serveur uniquement, jamais directement depuis le navigateur.
- Oracle's Elixir : historique professionnel public, stats, compositions et actions pick/ban ordonnees pour entrainement et preparation, sans compte fournisseur.
- LCU local desktop : capture read-only du champ select propre au club, utile pour scrim ou match controle, sans exporter les identifiants joueurs.
- GRID ou autre fournisseur contractuel : enrichissement optionnel pour flux tournoi/scrim officiels lorsque disponible.
- Donnees internes club : comptes secondaires, scrims, notes et plans, avec droits tenant, preuve et audit.

References primaires :

- https://developer.riotgames.com/docs/lol
- https://developers.pandascore.co/reference/get_lol_matches_upcoming
- https://developers.pandascore.co/reference/get_lol_matches_running
- https://developers.pandascore.co/docs/websockets-overview
- https://oracleselixir.com/tools/downloads
- https://grid.gg/get-league-of-legends/

## Architecture Livree

Les migrations `0037_esports_team_catalog.sql`, `0038_esports_match_catalog.sql` et `0039_open_esports_intelligence.sql` ajoutent :

- une region competitive normalisee pour naviguer sans recherche obligatoire ;
- un curseur persistant et une lease pour parcourir le catalogue mondial ;
- les rencontres professionnelles partagees et leurs deux equipes normalisees ;
- deux schedules independants, `running` et `upcoming` ;
- la capacite de feed `none`, `champion_state` ou `ordered_actions` par match ;
- des index calendrier, region, equipe et statut ;
- des credentials exclusivement serveur ;
- un dataset public Oracle's Elixir importe avec SHA-256 ;
- des tables pro games, teams, players et draft actions ordonnees accessibles en lecture API.

`Match Center` expose trois vues tenant :

- `My club` : uniquement les matchs contenant le club lie ;
- `Live now` : toutes les rencontres professionnelles en cours ;
- `Global` : calendrier professionnel sur trente jours, filtrable par region.

Le frontend rafraichit le direct toutes les 15 secondes et le calendrier toutes les 60 secondes. Le worker reste la seule couche qui contacte les fournisseurs.

## Automatisation

`platform:automation:watch` isole maintenant douze composants :

1. Data Dragon ;
2. registre officiel des versions Data Dragon ;
3. catalogue mondial des clubs ;
4. decouverte ciblee d'un club absent ;
5. rosters du club et adversaires surveilles ;
6. calendrier professionnel `running/upcoming` ;
7. datasets publics Oracle's Elixir ;
8. registre documente des comptes pro publics ;
9. resolution Account-V1 des Riot IDs verifies ;
10. decouverte bornee des IDs Match-V5 par PUUID verifie ;
11. ingestion Match-V5 tenant ;
12. reconstruction Meta.

Chaque composant peut etre `idle`, `completed`, `unconfigured`, `partial` ou `failed` sans bloquer les autres. Une page terminee avance le curseur ; une panne libere la lease et applique un backoff borne.

La decouverte Match-V5 conserve l'attribution entre compte interne et requete d'ingestion. Administration affiche ainsi la couverture SoloQ par joueur sans transmettre PUUID, Riot ID ou documents bruts dans les vues analytiques.

## Configuration Operateur

Le staff ne saisit aucun secret. L'operateur installe une seule fois le credential du connecteur dans le secret manager :

```env
PANDASCORE_API_TOKEN=server-side-only
```

Sans ce secret, l'application reste utilisable avec les donnees Riot statiques et les datasets publics deja importes, sans fixture inventee. En production, un fournisseur contractuel peut enrichir les flux, mais il ne remplace pas le socle ouvert.

## Etapes Suivantes

1. Continuer le refresh PandaScore pour remplir catalogue, rosters et calendrier.
2. Monitorer les corrections Leaguepedia et ajouter les attestations directes club/joueur lorsqu'elles sont disponibles.
3. Ajouter le bridge WebSocket serveur pour les etats PandaScore live.
4. Relier la capture LCU desktop a une Draft Room preparee pour les propres scrims/matchs.
5. Persister les actions live avec sequence, horodatage, provenance et controle de concurrence.
6. Relier une rencontre a une Draft Room preparee et comparer plan, prediction et actions observees.
7. Ajouter le mode scrim prive avec retention contractuelle, RBAC et audit.
8. Ajouter un fournisseur contractuel seulement si un club veut des flux officiels tiers plus fins.

## Contexte Adversaire Draft

Une Draft Room enregistree peut maintenant relier chaque side a `esports_reference.teams`. Le selecteur charge automatiquement le catalogue regional du club et le contexte par patch expose roster actif, bilan par side, top picks et top bans issus des donnees pro publiques disponibles. Cette couche prepare la future comparaison plan/prediction/actions sans inventer un ordre live lorsque la source ne le fournit pas.
