# Open Esports Data

## Decision

Le produit ne depend pas d'un compte fournisseur payant pour son socle competitive intelligence. GRID reste un enrichissement possible, mais la plateforme doit fonctionner par defaut avec des sources ouvertes, autorisees ou controlees par l'organisation.

## Matrice Des Sources

| Besoin | Source par defaut | Usage produit | Limite |
| --- | --- | --- | --- |
| Assets champions/items | Riot Data Dragon | portraits, icones, catalogue patch | statique, pas de resultat match |
| SoloQ et Match-V5 | Riot Developer API | comptes autorises, parties connues, timelines | pas de catalogue pro mondial, pas d'ordre de draft |
| Equipes, rosters, calendrier | PandaScore | onboarding club, Match Center, running/upcoming | depend du plan et ne garantit pas la draft ordonnee |
| Historique pro, stats, drafts | Oracle's Elixir | Meta pro, entrainement ML, next-action baseline | historique/daily, pas live garanti |
| Comptes SoloQ pro publics | Leaguepedia Cargo + Riot Account-V1 | couverture automatique roster et adversaires | communautaire, comptes perimes possibles, aucun compte sans tag |
| Own scrim/match draft | LCU local desktop | sequence exacte pick/ban du client controle | seulement sur machine autorisee du club |
| Flux tournoi/scrim tiers | Fournisseur contractuel | ordered live externe, telemetry officielle | optionnel, contrat et droits requis |

## Architecture Livree

La migration `0039_open_esports_intelligence.sql` ajoute :

- `esports_reference.open_dataset_schedules` pour planifier le refresh public ;
- `esports_reference.pro_games` pour les parties professionnelles ;
- `esports_reference.pro_game_teams` pour side, resultat, bans et picks ;
- `esports_reference.pro_game_players` pour roles, champions et statistiques ;
- `esports_reference.pro_game_draft_actions` pour la sequence pick/ban ordonnee.

Le service `services/ingest/src/lol_ingest/open_esports.py` telecharge le fichier public Oracle's Elixir, calcule un SHA-256, reconstruit les actions de draft et merge les donnees transactionnellement.

Le service API consomme ces tables pour :

- alimenter la Meta pro quand le tenant n'a qu'un echantillon interne faible ;
- produire une baseline de prochaine action `open_professional_drafts` ;
- exposer le Match Center avec une couverture `public_no_account`.

## Regles De Produit

- Ne jamais annoncer une draft live ordonnee pour une rencontre tierce sans source qui fournit explicitement sequence, side, action type et champion.
- Ne jamais deduire l'ordre de draft depuis la composition finale Match-V5.
- Les predictions restent probabilistes : probabilite, taille d'echantillon, patch et provenance doivent rester disponibles.
- Les donnees publiques servent de baseline globale ; les donnees privees club peuvent personnaliser la prediction avec RBAC, preuve et audit.
- Les comptes Leaguepedia sont joints uniquement par handle esports exact, attribues a leur page source puis confirmes par Account-V1. Une entree introuvable reste rejetee.
- Une panne PandaScore ne doit pas vider Meta si Oracle's Elixir est disponible.

## Verification Locale 2026-07-13

Import Oracle's Elixir realise :

- 6 083 parties professionnelles ;
- 12 166 lignes equipes ;
- 60 830 lignes joueurs ;
- 121 480 actions de draft ordonnees ;
- patch `16.13` : 206 parties.

PandaScore est configure cote serveur et alimente progressivement le catalogue, les rosters et le calendrier. Aucun secret fournisseur ne doit traverser le navigateur.

## Sources

- Riot Developer Portal : https://developer.riotgames.com/docs/lol
- PandaScore upcoming LoL matches : https://developers.pandascore.co/reference/get_lol_matches_upcoming
- PandaScore running LoL matches : https://developers.pandascore.co/reference/get_lol_matches_running
- Oracle's Elixir downloads : https://oracleselixir.com/tools/downloads
- Leaguepedia Players Cargo : https://lol.fandom.com/wiki/Module:CargoDeclare/Players
- Fandom licensing : https://www.fandom.com/licensing
- GRID League of Legends Data Portal : https://grid.gg/get-league-of-legends/
