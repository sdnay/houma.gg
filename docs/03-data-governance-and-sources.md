# Data Governance And Sources

## Principes

- Pas de donnee sans provenance.
- Pas de donnee sensible sans controles d'acces.
- Pas de modele sans dataset versionne.
- Pas de prediction sans contexte temporel.
- Pas de publication de comptes secondaires caches.

## Sources de donnees

### Sources Riot/officielles

- Riot Games API pour match history, account, summoner, league, champion mastery selon disponibilite.
- Data Dragon pour champions, items, spells, assets et donnees statiques.
- League Client API uniquement pour desktop local, avec prudence car service non officiellement supporte pour apps tierces.
- Live Client Data API local pendant game si applicable.
- LoL Esports sources publiques pour calendrier, resultats, formats et contexte competition.

Sources a verifier regulierement :

- https://developer.riotgames.com/docs/lol
- https://developer.riotgames.com/policies/general
- https://support-developer.riotgames.com/hc/en-us/articles/22698917218323-API-Terms-and-Conditions

Version Data Dragon active pour les assets web : `16.13.1`.

Les assets doivent etre stockes dans un chemin versionne par patch. Les noms d'affichage ne doivent pas etre utilises directement comme identifiants sans mapping valide, notamment `Kai'Sa -> Kaisa` et `Wukong -> MonkeyKing`.

Le registre statique implemente conserve les documents `versions`, `champions` et `items` avec URL, date, taille et SHA-256. Les snapshots normalises sont indexes par version Data Dragon et locale. Une version est toujours explicite ; le mot `latest` n'est pas accepte comme identite reproductible.

### Sources organisationnelles

- Comptes joueurs connus par le club.
- Notes de staff.
- Scrim data si le club possede les droits d'utilisation.
- Import manuel de drafts ou rapports internes.

Ces donnees doivent rester privees a l'organisation.

### Sources tierces

Autorisees seulement si :

- licence claire ;
- conditions d'utilisation compatibles ;
- attribution geree ;
- pas de scraping abusif ;
- pas de contournement technique.

## Entites conceptuelles

- Organization
- Team
- Player
- PlayerAccount
- AccountEvidence
- Champion
- Patch
- Match
- Game
- Draft
- DraftAction
- Ban
- Pick
- RoleAssignment
- ItemBuild
- RunePage
- TeamComposition
- PredictionRun
- ModelVersion
- FeatureSnapshot
- Recommendation
- HumanFeedback
- AuditEvent

## Player account linking

Chaque compte lie a un joueur doit contenir :

- identifiant Riot public quand disponible ;
- region ;
- PUUID si obtenu legalement ;
- statut : verified, likely, possible, rejected ;
- confidence score ;
- source ;
- date d'ajout ;
- auteur ;
- justification courte ;
- derniere verification ;
- visibilite : organization-private par defaut.

La liaison produit persiste maintenant une preuve pour chaque creation de compte, avec auteur, source, confiance, reference et note. Une source `public_documentation` exige une reference documentaire et devient eligible au pipeline automatique uniquement apres statut `verified`. La provenance match conserve aussi quel compte interne a decouvert chaque requete Match-V5, sans exposer son PUUID au role API.

Riot Account-V1 resout un Riot ID connu vers un PUUID mais ne fournit pas d'annuaire reliant identite esports et comptes de jeu. La couverture manquante reste donc explicite. Le systeme ne devine jamais un compte a partir du handle pro et n'identifie pas les joueurs volontairement caches, conformement a la policy Riot.

Interdictions :

- exposer publiquement les comptes secondaires ;
- pretendre une certitude sans preuve ;
- utiliser ce module pour harceler, doxxer ou deanonymiser publiquement ;
- ignorer les modes de confidentialite ou protections introduites par Riot.

## Qualite data

Chaque pipeline doit mesurer :

- fraicheur ;
- completude ;
- doublons ;
- erreurs de mapping champion/item/patch ;
- drift de distribution ;
- taux de donnees manuelles non verifiees ;
- impact d'une source sur les predictions.

Le pipeline Data Dragon mesure actuellement les volumes champion/objet, les objets sans nom, les champions sans classe, les references de recette pendantes et les noms de fichiers assets dangereux. Les checks critiques bloquent l'activation ; les avertissements sont conserves par run.

## Versioning

Les datasets d'entrainement doivent etre versionnes par :

- date de generation ;
- fenetre temporelle ;
- patchs inclus ;
- sources incluses ;
- filtres appliques ;
- schema version ;
- hash ou manifest.

## Schema Transactionnel Implemente

La premiere migration PostgreSQL versionne :

- organisations et memberships ;
- equipes et joueurs ;
- comptes joueurs et preuves de liaison ;
- audit events.

Chaque table organisationnelle porte `organization_id`, des contraintes de domaine, les index de foreign keys et une policy RLS forcee. Les comptes secondaires restent organisation-private et chaque preuve conserve sa source, sa confiance, son auteur et sa date.

Le schema global `riot_static` porte maintenant les patchs Data Dragon, runs d'ingestion, documents source dedupliques, champions, objets et variantes localisees. Le role API est en lecture seule ; le role d'ingestion est separe.

Les donnees Match-V5 suivent une separation supplementaire : `riot_match_private` garde les payloads bruts susceptibles de contenir des PUUID, tandis que `riot_match` ne porte que le contexte de partie, les equipes et des participants sans identite joueur. Le role API ne peut pas utiliser le schema prive.

Le catalogue `riot_match` est global pour dedupliquer les octets et la normalisation, mais il n'est plus un catalogue public entre tenants. `app.data_sources` documente l'autorisation et la retention, `app.match_ingestion_requests` borne les commandes et `app.organization_matches` accorde un acces expirable. Les routes produit exigent simultanement une source active et ce droit tenant ; suspendre ou revoquer la source masque immediatement les matchs associes.

Les timelines sont normalisees sans payload libre : frames, progression, achats, combats et objectifs utilisent uniquement des colonnes autorisees. Les rapports de couverture restent attaches a chaque job afin qu'un futur dataset puisse exclure ou ponderer les sources partielles.

Le dataset draft schema 1 est content-addressed par le SHA-256 du JSONL et de son manifeste. Ses filtres de date, patch, queue, plateforme et qualite sont canoniques. Il porte uniquement des identifiants locaux a la game et bloque les champs d'identite joueur.
