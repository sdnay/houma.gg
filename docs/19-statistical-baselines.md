# Intelligence Statistique De Reference

## Statut

L'implementation technique de la phase 5 est terminee. Les calculs, migrations, API, backtests, model cards, controles privacy et vue web Meta sont livres.

Les runs locaux sont volontairement `empty` et les evaluations `insufficient_data` : aucune donnee reelle autorisee n'est encore disponible dans la fenetre configuree. Aucun resultat n'est promu en production et aucune metrique n'est inventee pour contourner cette limite.

## Runs Immuables

Chaque famille de calcul porte une version d'algorithme, une specification canonique, le SHA-256 des sources, la taille d'echantillon et un statut explicite. Une contrainte d'unicite sur version, specification et contenu rend les relances idempotentes.

Familles actuellement disponibles :

- `champion-baseline-v3` pour meta globale, roles, synergies et counters ;
- `player-comfort-v1` pour comfort pools et styles d'equipe prives ;
- `manual-draft-action-v2` pour la prochaine action conditionnee par First Selection et sequence explicite.
- `contextual-final-items-v1` pour les inventaires finaux par champion-role et composition.

## Meta Champion

Le denominateur patch est le nombre d'opportunites equipe, soit deux equipes par match valide.

- `pick_rate = picks / team_opportunities`
- `ban_rate = bans / team_opportunities`
- `presence_rate = min((picks + bans) / team_opportunities, 1)`
- `posterior_win_rate = (wins + 0.5) / (picks + 1)`

Le taux de victoire utilise le prior de Jeffreys `Beta(0.5, 0.5)`. Les intervalles d'incertitude sont des intervalles de Wilson a 95 %. Pour un champion sans pick mais banni, l'intervalle de victoire reste `[0, 1]`.

Les scores publies ne combinent pas arbitrairement victoire, picks et bans :

- priorite pick = borne basse Wilson du pick rate, multipliee par 100 ;
- priorite ban = borne basse Wilson du ban rate, multipliee par 100 ;
- priorite meta = borne basse Wilson de la presence, multipliee par 100 ;
- priorite role = borne basse Wilson du pick rate dans le role, multipliee par 100.

Cette definition conservatrice penalise automatiquement les petits echantillons. Elle ne pretend pas mesurer une causalite ni une force intrinseque du champion.

Les positions Riot sont normalisees en `TOP`, `JGL`, `MID`, `BOT`, `SUP`. Une position absente ou inconnue n'est jamais inventee.

## Synergies Et Counters

Les synergies utilisent des paires canoniques champion-role au sein d'une meme equipe. Les counters sont directionnels entre adversaires et conservent les roles.

Chaque sortie expose :

- games et wins ;
- victoire posterieure Jeffreys ;
- intervalle Wilson ;
- victoire attendue depuis les baselines individuelles ;
- lift observe moins attendu.

Le lift est un signal descriptif regularise. Il ne doit pas etre interprete comme un effet causal sans controle de la force des equipes, des joueurs et du contexte de draft.

## Comfort Et Style Prives

Les liens entre comptes Riot et joueurs sont lus via une fonction `SECURITY DEFINER` reservee au role d'ingestion. Seuls les comptes `verified` et les correspondances PUUID non ambigues dans une organisation sont utilises.

Les tables analytiques finales ne contiennent aucun PUUID. Elles sont tenant-isolees par RLS et exposent :

- selection, victoire lissee et intervalles par joueur/champion/role ;
- comfort score = borne basse Wilson du taux de selection, multipliee par 100 ;
- diversite de champions, flex picks, concentration HHI et distribution des roles par equipe.

## Prochaine Action

La baseline de prochaine action n'utilise que les sessions manuelles :

- statut `completed` ;
- ordre explicite disponible ;
- sequence standard de 1 a 20 ;
- patch et horodatage connus.

Match-V5 n'est jamais utilise pour reconstruire un ordre de pick absent. La distribution par tour emploie un lissage de Dirichlet symetrique `alpha = 0.5` sur l'univers champion Riot versionne. La probabilite des champions non observes reste explicite.

## API Et Web

Routes `report:read` :

- `GET /v1/organizations/:organizationId/analytics/champions`
- `GET /v1/organizations/:organizationId/analytics/champion-interactions`
- `GET /v1/organizations/:organizationId/analytics/players/:playerId/champions`
- `GET /v1/organizations/:organizationId/analytics/teams/:teamId/style`
- `GET /v1/organizations/:organizationId/analytics/draft-actions/next`

La route web `/meta` valide la reponse avec Zod, affiche les portraits Riot, les echantillons, les intervalles et la provenance. Sans identite configuree, elle affiche un verrou explicite et aucune fixture statistique.

## Execution

```bash
pnpm data:build:statistical-baseline -- \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420

pnpm data:build:player-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13 \
  --queue-id 420

pnpm data:build:draft-action-baseline -- \
  --organization-id 3 \
  --date-from 2026-01-01T00:00:00Z \
  --date-to 2027-01-01T00:00:00Z \
  --patch 16.13
```

Les backtests et leur gate de promotion sont decrits dans `20-model-evaluation.md`.

## References

- Edwin B. Wilson, *Probable Inference, the Law of Succession, and Statistical Inference*, JASA 1927 : https://doi.org/10.1080/01621459.1927.10502953
- Ming-Hui Chen, Joseph G. Ibrahim, Sungduk Kim, *Properties and Implementation of Jeffreys's Prior in Binomial Regression Models*, JASA 2008 : https://doi.org/10.1198/016214508000000779
