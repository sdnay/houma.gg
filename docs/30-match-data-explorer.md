# Match Data Explorer

Le catalogue peut etre filtre par `playerId` prive. Ce filtre suit uniquement `player_account_match_discoveries` puis `organization_matches` et ne transmet aucun PUUID, Riot ID ou nom de compte dans les tables curatees ou la reponse. Les rosters surveilles depuis Draft pointent vers `/data?playerId=...` pour ouvrir directement les parties SoloQ attribuees au joueur.

Chaque decouverte conserve aussi le `participantId` local de la partie, resolu cote ingestion par comparaison du PUUID prive avec le document Riot brut. L'API ne recoit ensuite que ce numero local et projette le handle esport, le role et l'equipe deja autorises dans le tenant. Le staff voit ainsi quel champion est joue par le professionnel et de quel cote il se trouve, sans recevoir le PUUID ni le Riot ID du compte.

## Objectif

`/data` est la surface d'inspection des matchs Match-V5 autorises pour l'organisation courante. Elle ne lit ni le catalogue global sans droit tenant, ni les documents bruts, ni une fixture de demonstration dans une session authentifiee.

## Contrat D'Acces

Le navigateur envoie le bearer OIDC vers les routes organisationnelles existantes. Le backend exige `report:read`, une ligne `app.organization_matches` non expiree et une `app.data_sources` active. Un `404` sur le detail est traite comme une indisponibilite possible du droit, sans tenter de lire une autre organisation.

Le client `apps/web/src/api/matches.ts` valide avec Zod :

- les pages de matchs curatees ;
- le detail, les equipes, les bans, les participants et inventaires finaux ;
- le resume timeline et le dernier rapport de normalisation ;
- les evenements timeline allowlistes uniquement.

## Experience

La navigation `Data Explorer` est active et charge la route paresseusement. La page contient :

- filtres joueur attribue, queue, champion, plateforme et date minimale ;
- liste de 50 matchs par page avec curseur serveur ;
- compositions Blue/Red avec portraits officiels Riot locaux ;
- joueur professionnel mis en evidence dans la liste, la composition, le KDA et la timeline ;
- detail des KDA, bans et inventaires finaux avec objets Data Dragon ;
- timeline de 100 evenements par page, filtre de type et mode objets ;
- rapport de qualite, compteurs et checks de normalisation.

Les panneaux ont des dimensions stables, les listes paginent explicitement et les vues mobiles s'empilent sans overflow horizontal. Les images viennent de `public/assets/ddragon/16.13.1` et aucun appel d'asset externe n'est necessaire.

## Etats

- sans OIDC : gate d'identite ferme ;
- tenant sans match : `No authorized matches`, sans statistiques plausibles ;
- filtres sans resultat : etat vide distinct ;
- erreur liste/detail/timeline : etat localise sans masquer les autres panneaux ;
- rapport qualite absent : absence explicite, jamais assimilee a `passed`.

## Limites Source

L'inventaire expose est l'inventaire final. La timeline permet d'observer des evenements d'objets lorsqu'ils existent, mais la page ne deduit pas un ordre d'achat depuis l'inventaire final. Match-V5 ne fournit toujours pas l'ordre reel des picks.

## Validation

- tests de contrat HTTP pour filtres, detail, timeline et erreurs ;
- e2e desktop/mobile du gate prive et de l'absence d'overflow ;
- verification navigateur authentifiee du catalogue Riot, des filtres et de l'etat tenant vide ;
- verification live de `EUW1_7914634843` : compositions, portraits, bans, objets, 998 evenements et quatre checks qualite passes ;
- lint, typecheck et build Vite sans erreur.
