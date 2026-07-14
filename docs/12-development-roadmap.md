# Development Roadmap

## Regle De Pilotage

Le produit avance par capacites verticales utilisables. Une phase peut commencer en recherche avant la fin de la precedente, mais aucune capacite ne passe en production sans ses contrats, tests, observabilite, documentation et controles de securite.

Statuts :

- `done` : criteres de sortie atteints ;
- `active` : implementation principale en cours ;
- `next` : prochaine phase engagee ;
- `planned` : scope cadre mais non commence ;
- `research` : travaux exploratoires sans engagement produit.
- `gated` : implementation terminee mais promotion bloquee par un critere externe mesure.

## Phase 0 - Cadrage Et Gouvernance

Statut : `done`.

Livrables :

- charte produit ;
- exigences produit ;
- architecture cible ;
- programme ML/R&D ;
- limites Riot, privacy et securite ;
- standards de livraison et memoire agent.

Critere de sortie : les responsabilites web, desktop, data, ML et agents sont separees et documentees.

## Phase 1 - Fondation Web Draft Room

Statut : `done`.

Livrables realises :

- monorepo `pnpm` ;
- application React/Vite en TypeScript strict ;
- Draft Room responsive ;
- routing `/draft` et `/champions` ;
- catalogue Champions complet avec assets Riot locaux ;
- contrats domaine de draft ;
- Top 3 de plans et panneau intelligence avec fixtures typees ;
- assets champions Data Dragon versionnes ;
- client HTTP/SWR et signal de disponibilite API ;
- lint, tests, typecheck et build.

Livrables de sortie ajoutes :

- alimentation connectee de la Draft Room par contrats API reels ;
- gates d'identite et session OIDC frontend ;
- etats loading, error, empty, demo et connected explicites ;
- tests Playwright du flow Draft Room, routes privees et assets Riot sur desktop/mobile.

## Phase 2 - Fondation API Et Donnees

Statut : `done`.

Livrables :

- API TypeScript/Fastify ;
- PostgreSQL local et migrations versionnees ;
- organizations, memberships, teams, players, player accounts et account evidence ;
- RBAC initial et isolation tenant par RLS ;
- audit events ;
- health/readiness endpoints ;
- configuration sans secret en dur ;
- migrations checksumees, role runtime limite et politiques RLS forcees ;
- bootstrap controle d'une organisation et de son owner.

Critere de sortie : une organisation peut etre creee et isolee, ses equipes/joueurs peuvent etre geres par API authentifiee et chaque mutation sensible produit un audit event.

Verification : critere couvert par les tests d'integration PostgreSQL, dont isolation tenant, RBAC, pagination et atomicite mutation/audit.

## Phase 3 - Authentification Et Administration Organisationnelle

Statut : `done` pour l'implementation et la validation locale ; fournisseur production `gated`.

Dependances : Phase 2.

Livrables realises :

- verification JWT/OIDC provider-agnostic cote API ;
- validation issuer, audience, JWKS et algorithmes asymetriques ;
- refus ferme si le service d'identite n'est pas configure ;
- identite derivee du token et role derive du membership PostgreSQL ;
- matrice de permissions testee sur les routes metier ;
- API equipes, joueurs, comptes lies et journal d'audit ;
- pagination keyset et erreurs API normalisees.
- sessions de draft persistantes avec RLS, RBAC, audit et concurrence optimiste ;
- ordre standard partage et actions de draft reversibles sans suppression d'historique.
- client web OIDC Authorization Code avec PKCE et stockage de session ;
- chargement authentifie de la derniere session de draft et resolution des champions Riot.
- selection et creation web de sessions de draft ;
- composeur pick/ban contraint, resolution Riot, annulation et reprise sur conflit de revision.
- roster tenant charge en parallele et rattache a la session creee ;
- completion et archivage irreversibles exposes dans la War Room.
- invitations expirees avec token SHA-256 non stocke en clair et secret retourne une seule fois ;
- gestion des memberships, roles, revocation et protections owner/self-removal ;
- administration web equipes, joueurs, comptes connus, membres et invitations ;
- consultation web du journal d'audit.
- Keycloak local loopback avec Authorization Code, PKCE S256 et audience API ;
- callback single-flight valide contre un vrai fournisseur et cycle login/logout teste ;
- etat tenant vide sans composition, statistique ou recommandation fictive.

Gate operationnel restant :

- choisir et configurer le fournisseur d'identite de production ;
- valider callback, renouvellement et logout contre ce fournisseur de production ;

Critere de sortie : aucun endpoint metier n'accepte une identite ou un role fourni librement par le frontend.

## Phase 4 - Ingestion Riot Et Match Data

Statut : `done` pour l'implementation ; alimentation reelle `gated`.

Dependances : Phase 2, sources et licences validees.

Livrables realises :

- registry patch/champions/items Data Dragon ;
- service Python/uv integre au monorepo ;
- manifests SHA-256 et documents source dedupliques ;
- ingestion idempotente avec remplacement atomique ;
- role `lol_ingest` distinct et API en lecture seule ;
- tests unitaires et integration PostgreSQL ;
- synchronisation de reference `16.13.1/en_US`.
- quality checks persistants, bloquants et exposes par API.
- monitor de freshness persistant `current/stale/missing/ahead`.
- ingestion idempotente d'un match et de sa timeline Match-V5 ;
- documents bruts prives separes des tables curatees sans identifiants joueurs ;
- API authentifiee de liste et detail des matchs curates ;
- index temporels, file et plateforme pour la lecture historique.
- backfills bornes par manifeste versionne, budget explicite et arret sur panne globale.
- bans, frames, etats participants et evenements timeline normalises ;
- quality reports Match-V5 persistants et exposes dans le detail ;
- API timeline paginee et indexee par type, participant et objet.
- generateur JSONL streaming et manifeste content-addressed pour datasets de composition ;
- filtres temporels, patch, queue, plateforme et qualite canoniques ;
- garde-fou dataset sans identifiant joueur et `pickOrderAvailable: false`.
- leases worker, heartbeat et checkpoints par entree de batch ;
- reprise `--resume-run` sans rejouer les entrees finalisees ;
- scheduler PostgreSQL avec claim `SKIP LOCKED`, retry borne et execution `--once` ;
- alertes freshness dedupliquees `warning`, `critical`, `recovery` ;
- premier passage scheduler local `current` persiste.

Gates operationnels restants :

- integration d'une source autorisee pour l'ordre reel des picks de draft ;
- backfill reel et premier dataset non vide sur donnees Riot autorisees.

Critere de sortie technique : couvert par le generateur et les tests PostgreSQL. La sortie operationnelle exige encore un backfill Riot autorise et un dataset reel non vide.

## Phase 5 - Intelligence Statistique De Reference

Statut : `done` pour l'implementation ; promotion operationnelle `gated` par les donnees reelles.

Dependances : Phase 4.

Livrables realises :

- schema analytique global en lecture seule pour l'API ;
- runs immuables et idempotents par specification et contenu source ;
- presence pick/ban par champion et patch ;
- pick rate et victoire lissee par champion, role et patch ;
- prior de Jeffreys, intervalle de Wilson et tailles d'echantillon exposes ;
- priorites picks, bans, presence et role par borne basse Wilson ;
- synergies et counters regularises, role-aware, avec lift observe/attendu ;
- comfort pools joueurs et styles d'equipe tenant-isoles sans PUUID analytique ;
- baseline probabiliste de prochaine action limitee aux sequences manuelles explicites ;
- API authentifiee `report:read` pour chaque famille de resultats ;
- vue web `/meta` avec portraits Riot, echantillons, intervalles et provenance ;
- splits temporels, Brier, log loss, ECE et comparaisons heuristiques ;
- model cards et rapports content-addressed ;
- tests synthetiques des gates et runs locaux vides explicites.

Gate operationnel restant : obtenir des matchs Riot/esport autorises et des drafts manuelles completes, puis observer une evaluation `passed`. Les runs actuels sont `insufficient_data`; aucun modele n'est promu ni presente comme superieur avant ce resultat.

Critere de sortie technique : toutes les capacites, controles et evaluations sont implementes et testes. Critere de promotion modele : battre les heuristiques simples sur donnees temporelles reelles autorisees.

## Phase 6 - Draft Intelligence Et Fearless

Statut : `done` pour l'implementation ; promotion operationnelle `gated` par les donnees reelles.

Dependances : Phases 4 et 5.

Livrables realises :

- War Room connectee a `manual-draft-action-v2` conditionne par First Selection ;
- prochain tour derive du contrat domaine partage ;
- distribution reconstruite sur l'univers Riot, champions deja drafts exclus et probabilites renormalisees ;
- Top 3 de branches next-action avec probabilite, observations et provenance ;
- etats loading, insufficient data, complete et error sans fallback demo silencieux ;
- simulation et agent generatif explicitement gates en session connectee ;
- contrats Zod, tests de conditionnement et controle responsive.
- series BO3/BO5 tenant-isolees avec ruleset `full_fearless_global_v1` ;
- capital champion global calcule depuis les picks des Games precedentes completees ;
- exclusion Fearless transactionnelle dans l'API, le composeur et la prediction ;
- creation/selection de serie et portraits Riot des champions consommes ;
- First Selection 2026 avec side de carte et premier pick modeles separement.
- baseline outcome complete-draft par regression logistique L2 sparse ;
- anti-leakage explicite, split temporel, Brier, log loss et ECE ;
- model card content-addressed et registre PostgreSQL de promotion ;
- endpoint de statut qui refuse implicitement tout modele non `passed`.
- recherche beam de drafts completes avec roles et contraintes legales ;
- Top 3 avec probabilite attendue, pire scenario, confiance, masse et facteurs ;
- API et vue connectee sans fallback demo silencieux ;
- resultats de Games immuables, score et cloture de serie ;
- programmation dynamique BO3/BO5 avec continuations victoire/defaite ;
- configuration explicite side/First Selection des Games futures ;
- baseline d'item sets finaux contextualisee par composition ;
- posterior de Jeffreys, Wilson, similarite et tailles d'echantillon ;
- 706 icones items Riot locales avec manifeste SHA-256.

Gate operationnel restant : backfill autorise, baseline actions v2 complete, outcome `passed` et gameplan non vide. Tant que ces conditions ne sont pas satisfaites, les surfaces connectees expliquent le blocage et ne montrent aucun score fabrique.

Critere de sortie : chaque recommandation est reproductible, expliquee et rattachee a une version de donnees et de modele.

## Phase 7 - ML Avance Et Programme Recherche

Statut : `done` pour l'implementation de recherche ; promotion produit `gated`.

Dependances : datasets fiables et baselines Phase 5.

Livrables realises :

- registre PostgreSQL d'experiences avancees et API de lecture ;
- CLI d'evaluation et rapports content-addressed ;
- comparaison appariee par moving-block bootstrap ;
- gates Brier, log loss, ECE, drift, latence, cout et rollback ;
- `hierarchical-beta-binomial-v1` executable ;
- `draft-sequence-transformer-v1` PyTorch optionnel a deux tetes ;
- `champion-composition-gcn-v1` PyTorch optionnel ;
- `draft-expectimax-v1` avec horizon, memoisation et budget ;
- calibration `temperature-scaling-v1` et drift Jensen-Shannon ;
- `draft-adaptation-aipw-v1` doublement robuste ;
- politique de serie Fearless par programmation dynamique.

Gate operationnel restant : produire des predictions out-of-time sur datasets autorises, installer l'extra neural en environnement de recherche et observer un run `passed`. Le run local est `insufficient_data/hold`.

Critere de promotion produit : gain mesure contre baseline, model card, cout serving acceptable et rollback disponible.

## Phase 8 - Agents LoL Specialises

Statut : `done`.

Dependances : sorties data/modeles structurees.

Livrables :

- agent scouting ;
- agent draft ;
- agent meta ;
- agent build/gameplan ;
- citations de sources et separation fait/inference/hypothese ;
- prompts/versioning/evaluations.

Livrables realises :

- agents `meta`, `scout`, `draft` et `build` au-dessus des baselines structurees ;
- contrat `lol-agent-report-v1` et prompts specialises hashes/versionnes ;
- separation obligatoire fait, inference et hypothese ;
- preuves content-addressed avec fraicheur, locator et model version ;
- evaluation `agent-contract-eval-v1` des citations, provenance et donnees sensibles ;
- runs immuables/idempotents, RLS, audit, API et workspace web `/agents`.

Critere de sortie : les agents expliquent les resultats sans devenir la source de verite predictive.

## Phase 9 - Desktop ARAM Companion

Statut : `done` pour l'implementation ; packaging Windows `gated` par le SDK local.

Dependances : packages domaine et registry assets reutilisables.

Livrables :

- Tauri/React ;
- detection locale du client ;
- integration LCU/Live Client isolee ;
- historique ARAM personnel ;
- builds contextuels ;
- cache local et mode degrade.

Livrables realises :

- application Tauri 2/React et frontend desktop operationnel ;
- detection lockfile LCU et lecture de phase locale HTTPS ;
- Live Client Data ARAM assainie sans identites joueur ;
- commandes Rust read-only, URLs allowlistees et permissions Tauri minimales ;
- historique SQLite/WAL local avec deduplication par session ;
- item sets personnels descriptifs, seuil d'echantillon et provenance ;
- assets Riot locaux partages et disclaimer visible ;
- tests frontend, securite statique, e2e et formatage Rust.

Gate environnement restant : installer Microsoft C++ Build Tools, Windows SDK et WebView2 pour compiler/tester le binaire natif sur Windows. La machine actuelle ne possede ni `link.exe` ni `kernel32.lib`.

Critere de sortie : fonctionnement local, aucune automation gameplay et aucun secret distribue.

## Phase 10 - Mise En Exploitation

Statut : `active`.

Dependances : Phases 0 a 9.

Livrables realises :

- fournisseur OIDC local reproductible et limite au loopback ;
- premier tenant proprietaire bootstrappe et verifie ;
- login, logout, callback PKCE et route administration valides de bout en bout ;
- preflight `local-readiness-v1` pour configuration, OIDC, JWKS, API, web, tenant et gate Riot ;
- suppression des donnees de demonstration dans tout tenant authentifie vide ;
- runbook d'exploitation locale et sequence d'activation des donnees ;
- registre tenant de sources Match-V5 avec revue, suspension, revocation et retention ;
- file d'ingestion bornee, idempotente, leased et operable depuis le web ;
- droits de lecture match expirables qui ferment l'acces inter-tenant au catalogue global.
- Data Explorer tenant avec portraits Riot, compositions, timeline paginee et quality reports.
- worker Match-V5 prolonge par un recalcul automatique des baselines Meta obsoletes ;
- Meta peuplee par le premier match live avec couverture, fraicheur et confiance explicites ;
- Draft Room recentree sur adversaire/format, reglages avances replies et board prioritaire ;
- catalogue esports global, historique des rosters et projection tenant automatique ;
- API d'onboarding club et administration ouverte sur le profil synchronise ;
- adaptateur PandaScore serveur pour catalogue, rosters et calendrier.
- file de decouverte club asynchrone avec retry borne, lease et polling staff ;
- worker plateforme unifie pour Data Dragon, clubs, rosters, Riot et Meta ;
- ingestion Oracle's Elixir publique avec SHA-256, 6 083 games pro et 121 480 actions de draft ordonnees ;
- Meta et prochaine action branchees sur les baselines professionnelles ouvertes quand elles sont disponibles ;
- capture LCU desktop read-only du champ select pour les propres drafts controlees par le club.

Prochaines capacites :

- executer le plan `Win Scenario Intelligence` documente dans `35-win-scenario-intelligence.md` ;
- normaliser toutes les versions de patch et construire le registre de comptes pro publics/autorises ;
- [partiel] adversaire relie au catalogue, watchlist automatique, deux rosters, historique pro par patch et acces Data Explorer par joueur ; restent la couverture publique des Riot IDs et l'arbre de scenarios ;
- structurer win conditions, lose conditions, fenetres de play et moteur d'items temporel ;
- stabiliser le refresh continu Oracle's Elixir et PandaScore avec metriques et alertes ;
- relier la capture LCU a une Draft Room preparee pour scrims et matchs propres ;
- enrichir le fournisseur contractuel seulement si un club veut un flux officiel tiers plus fin ;
- produire les premiers datasets reels, backtests et decisions de promotion ;
- choisir OIDC, cloud, region, observabilite et politique de secrets de production ;
- compiler, signer et tester le binaire desktop Windows.

Critere de sortie : une organisation pilote execute le parcours complet avec sources autorisees, modeles mesures et exploitation observable, sans gate implicite.

References : `docs/28-operational-readiness.md`, `docs/29-tenant-data-operations.md`, `docs/30-match-data-explorer.md`.

## Validation Globale - 2026-07-13

- 270 tests unitaires/integration passes sur tous les workspaces ;
- 7 tests e2e desktop/mobile passes ;
- 1 test neural optionnel saute faute de PyTorch ;
- lint et typecheck verts sur tous les workspaces ;
- builds web, desktop frontend, API, domaine et ingest verts ;
- 45 migrations appliquees et testees ;
- registre officiel Data Dragon automatise : 494 versions sourcees, identites analytiques et selecteur Draft Room ;
- couverture SoloQ par joueur, preuves de liaison et attribution des matchs decouverts livrees ;
- scheduler Data Dragon execute avec statut `current` ;
- API du build courant redemarree et readiness `ok` ;
- routes agents refusees sans token avec `401` ;
- Keycloak local, callback PKCE et administration tenant valides ;
- Data operations tenant validees : sources revues, file bornee, worker leased et isolation des matchs ;
- Data Explorer authentifie valide : filtres, pagination, assets Riot locaux et etats vides sans fixture ;
- Meta authentifiee alimentee par les donnees pro publiques quand disponibles, avec fallback tenant marque `Early signal` si l'echantillon est faible ;
- onboarding club teste du catalogue regional a la projection du roster tenant ;
- Match Center livre avec vues club/live/global et capacite de feed explicite ;
- catalogue club et Match Center valides visuellement sur desktop/mobile sans overflow ni erreur console ;
- cycle d'automatisation reel execute : Data Dragon `current`, PandaScore serveur, Oracle's Elixir importe, Riot/Meta isoles ;
- preflight `local-readiness-v1` en `local_ready` avec Riot pret et secrets fournisseur serveur uniquement ;
- `cargo fmt --check` vert ; crate Tauri bloque par la toolchain C++/SDK Windows absente.

Gates externes consolides : fournisseur OIDC de production, sources Riot/esport autorisees pour donnees privees, promotion mesuree des modeles, SDK/signature du binaire Windows, infrastructure production. GRID n'est pas un prequis du socle produit ; il reste un enrichissement contractuel optionnel.

## Gates Transverses

Chaque phase doit satisfaire :

- security/privacy review ;
- conformite Riot revalidee si surface concernee ;
- migrations et rollback documentes ;
- observabilite et erreurs exploitables ;
- tests proportionnes au risque ;
- documentation mise a jour ;
- donnees et predictions sourcees/versionnees.
