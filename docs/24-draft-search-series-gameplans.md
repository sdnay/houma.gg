# Recherche De Draft, Series Et Gameplans

## Statut

Implementation Phase 6 terminee. Promotion operationnelle bloquee par les donnees autorisees : les runs locaux outcome, actions et gameplan ne sont pas promus avec un echantillon reel suffisant.

## Recherche De Draft Complete

- algorithme `draft-beam-expectation-v1` ;
- expansion des 20 tours selon First Selection ;
- distributions de prochaine action conditionnees par `firstPickSide` ;
- picks generes avec role explicite ;
- exclusions draft courante et capital Full Fearless ;
- score outcome applique uniquement aux feuilles completes de dix picks ;
- Top 3 agrege par plan de l'equipe active ;
- probabilite attendue, pire scenario, masse de scenarios, confiance calibree et facteurs ;
- provenance separee outcome/actions/champion-role.

Endpoint : `GET /v1/organizations/:organizationId/draft-sessions/:draftSessionId/plans`.

Le dernier modele outcome doit etre `passed`. Aucun ancien modele passe n'est repris silencieusement si la derniere evaluation echoue.

## Series Full Fearless

- resultats de Game immuables et tenant-isoles ;
- score BO3/BO5 et cloture automatique au score cible ;
- algorithme `full-fearless-series-dp-v1` ;
- programmation dynamique selon score, victoire/defaite et capital consomme ;
- continuations distinctes apres victoire ou defaite ;
- configuration explicite du side Team A et de First Selection pour chaque Game restante.

Endpoints :

- `POST /v1/organizations/:organizationId/draft-series/:seriesId/results` ;
- `POST /v1/organizations/:organizationId/draft-series/:seriesId/strategy`.

## Gameplans D'Items

Le pipeline `contextual-final-items-v1` agrege uniquement des inventaires finaux : il ne pretend pas reconstruire l'ordre d'achat.

Contexte : patch, champion, role, quatre allies et cinq adversaires. Les recommandations exposent item set, similarite sur neuf champions, matchs, victoires, posterior de Jeffreys et intervalle de Wilson. Un minimum agrege de trois parties est impose.

Les items retenus sont achetables sur la carte 11, avec un cout total d'au moins 1600 gold ou le tag Boots, hors consommables et trinkets. Les 706 icones et le catalogue Data Dragon `16.13.1/en_US` sont servis localement avec manifeste SHA-256 schema 2.

Endpoint : `GET /v1/organizations/:organizationId/draft-sessions/:draftSessionId/gameplan`.

Run local du 2026-07-13 : `contextual-final-items-v1`, run `1`, `empty`, 0 match / 0 observation / 0 metrique, source SHA-256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`.

## Gates

- outcome `passed` sur split temporel ;
- baseline actions v2 `completed` pour chaque First Selection utilisee ;
- baseline champion-role `completed` ;
- gameplan `completed` avec echantillons suffisants ;
- roles explicites pour tous les picks ;
- aucune simulation apres le debut d'une Game de serie : la recherche de session courante prend alors le relais.
