# Decision Log

### 2026-07-14 - Beta desktop signee et mise a jour GitHub

Decision:
La premiere distribution desktop porte la version `1.0.0-beta.1`, utilise uniquement un
installateur NSIS Windows et genere les artefacts Tauri Updater signes. `latest.json` et les
signatures sont publies avec la prerelease GitHub `desktop-v1.0.0-beta.1`.

Contexte:
Les testeurs doivent installer Houma.gg puis recevoir les versions suivantes depuis
l'application. Une mise a jour non signee ou une cle privee embarquee rendrait ce canal
inacceptable.

Consequences:
La cle publique est compilee dans l'application. La cle privee et son mot de passe vivent hors
du repository et dans les secrets GitHub. Les versions `package.json`, `Cargo.toml` et
`tauri.conf.json` doivent rester identiques, et le workflow refuse un tag divergent.

Statut:
Accepte.

### 2026-07-14 - Corpus ARAM global observe et sans outcome d'augment

Decision:
Les matchs ARAM autorises convergent dans un corpus Match-V5 deduplique couvrant les routes
`americas`, `asia`, `europe` et `sea`, les files officielles `450` et `2400`, et des runs
content-addressed par patch. Le produit affiche toujours la couverture observee et ne pretend
jamais enumerer toutes les parties mondiales. Les performances d'augment sont bloquees dans le
schema ; seules les metriques champion et objets standards sont agregees.

Contexte:
Les recommandations ne peuvent pas apprendre uniquement de l'historique local. Match-V5 ne
fournit toutefois aucun flux global exhaustif et la politique Riot interdit l'affichage de win
rates d'Augments.

Consequences:
`platform:automation:watch` rafraichit le corpus apres l'ingestion, l'API expose provenance,
echantillon et incertitude, et une beta publique exige une cle Production serveur. Les cartes
`OP/S/A/B/C/D` restent une affinite mecanique explicable, jamais un win rate deguise.

Statut:
Accepte.

### 2026-07-14 - Overlay cale sur le rectangle client League

Decision:
En partie, la WebView transparente lit uniquement la geometrie de la fenetre
`RiotWindowClass`, se place sur son rectangle client et rend une scene logique 1920x1080 mise a
l'echelle. Si la fenetre ne peut pas etre identifiee, le plein ecran du moniteur reste un fallback
degrade.

Contexte:
Un overlay fixe au moniteur se decale lorsque League tourne en 720p, 1440p, fenetre sans bordure,
sur un second ecran ou dans un format large.

Consequences:
Le calage utilise seulement `EnumWindows`, `GetClientRect` et `ClientToScreen`. Aucun acces
memoire processus, hook graphique, OCR, injection ou input n'est introduit. Les cartes restent
centrees avec des offsets logiques stables et tous les panneaux suivent la resolution du jeu.

Statut:
Accepte.

### 2026-07-14 - Overlay precharge invisible sous Windows

Decision:
La WebView de l'overlay est declaree dans la configuration Tauri, chargee au lancement mais invisible, hors barre des taches et inactive. Les commandes natives ne la creent plus dynamiquement : elles changent son mode `hidden`, `preview` ou `live`, puis l'affichent ou la masquent. Le polling frontend est desactive en mode `hidden`.

Contexte:
Le build Windows actuel laisse une WebView creee dynamiquement sur `about:blank`, meme avec une `WebviewUrl::App` explicite. Le prechargement par la configuration Tauri garantit que les assets embarques sont resolus, sans refaire apparaitre plusieurs surfaces visibles ni une console.

Consequences:
L'apercu manuel reste visible lorsque le moniteur principal constate qu'aucune partie n'est en cours. Une partie live prend la priorite ; a sa fin, l'overlay est masque. La fermeture de l'apercu masque la WebView et arrete son polling au lieu de la detruire.

Statut:
Accepte.

### 2026-07-14 - Conseils ARAM live a choix multiples

Decision:
Le companion desktop peut analyser la composition, les objets visibles et la phase locale, mais retourne toujours trois plans explicables. Il ne produit aucun input, achat, rune ou action automatisee. Le score d'impact passe a `houma-aram-impact-v5` et reserve 8 % a l'issue de la partie.

Contexte:
L'utilisateur veut adapter Seraphine entre support, burst et brulure sans risque Vanguard et sans surcharge CPU. Les politiques Riot distinguent l'aide a la decision de l'application qui supprime la decision du joueur.

Consequences:
Le moteur initial `houma-live-context-v1` tourne uniquement sur changement de signature utile, ne recoit aucune identite joueur et conserve une intention par champion. Les augments utilisent `affinite-kit-v1`, pas des win rates interdits ou non sources. Cette version est ensuite remplacee par `houma-live-context-v2`.

Statut:
Accepte.

### 2026-07-14 - Impact ARAM adapte au build et apercu overlay

Decision:
Le score local passe a `houma-aram-impact-v4`. Les participants sont classes par archetype de build observe, puis evalues selon trois composantes separees : offense, durabilite et utilite. Les statistiques de combat Riot disponibles sont conservees dans un JSON allowliste et exposees dans un detail par joueur. Un apercu overlay manuel utilise la derniere partie reelle du cache. Les icones Riot des partenaires recurrents sont chargees uniquement pour les cinq premiers et restent ephemeres.

Contexte:
Un score unique centre sur le DPM penalise les tanks et supports. L'utilisateur veut aussi inspecter l'overlay hors partie, lire les statistiques de controle et de mitigation, et reconnaitre ses amis par leur icone Riot.

Consequences:
La base locale recoit trois colonnes additives sans reinitialisation. `timeCCingOthers` reste un temps de controle et ne devient pas un faux compteur de stuns. L'apercu est explicitement distingue du live. Aucun nom, PUUID ou fichier image d'ami n'est persiste.

Statut:
Accepte.

### 2026-07-14 - Identite Houma.gg et profil ARAM local

Decision:
Le nom produit visible devient `Houma.gg`. Le desktop synchronise un profil ARAM assaini depuis l'historique LCU local, enrichit les parties avec leurs dix participants et calcule un score descriptif `houma-aram-impact-v3`. Le produit n'imite plus les grades S+ a D de Riot : il affiche un score sur 100, un rang dans la partie et les metriques observables. Les composantes collectives absentes du payload local ne sont jamais inventees.

Contexte:
L'utilisateur veut retrouver ses parties, statistiques et notes sans configuration manuelle. La cle Riot ne peut pas etre distribuee dans le binaire, tandis que le client local connait deja le compte actif.

Consequences:
Le PUUID reste exclusivement dans Rust le temps d'identifier le participant local et n'entre ni dans le webview ni dans le cache. Les partenaires recurrents sont relies par une empreinte SHA-256 salee propre a l'installation ; leurs noms restent ephemeres. Le score n'est ni le grade de maitrise Riot, ni un MMR, ni une prediction de victoire. Le design utilise des assets Data Dragon et des reperes cyan/or, mais reste distinct du client officiel. L'identifiant Tauri produit est `gg.houma.aram`; une migration locale non destructive reprend une fois le cache de l'ancien dossier, sans conserver cette ancienne identite dans la distribution.

Statut:
Accepte.

### 2026-07-15 - Overlay topmost, modules persistants et contexte live v2

Decision:
La fenetre overlay est repassee explicitement en `HWND_TOPMOST` apres chaque affichage et recalage sur `RiotWindowClass`. Les modules possedent une position et un etat visible persistants, modifiables uniquement dans l'apercu interactif. Le moteur `houma-live-context-v2` reevalue les plans lors des changements de minute, or, vie, KDA, niveau, composition ou inventaire.

Contexte:
Le drapeau Tauri `alwaysOnTop` ne garantit pas seul le z-order apres la creation de la fenetre League. Les besoins d'items changent aussi avant les trois grandes phases initiales. Les choix d'augment proposes et les rerolls ne figurent pas dans le contrat public Live Client Data.

Consequences:
Le mode jeu reste sans focus et click-through. Aucun hook, injection, OCR, acces memoire ou input n'est ajoute. Le plein ecran exclusif reste non supporte; League doit utiliser fenetre ou fenetre sans bordure. Les tiers de cartes historiques ne sont jamais presentes comme les choix live courants et aucun rafraichissement de reroll n'est simule sans source Riot autorisee.

Statut:
Accepte.

## 2026-07-13 - Attribuer le joueur pro au participant local Match-V5

### Decision

`app.player_account_match_discoveries` conserve un `participant_id` local optionnel, calcule uniquement par `lol_ingest` depuis le PUUID du compte et le document Match-V5 prive. L'API joint ce numero aux participants curates et expose seulement le handle esport, le role et l'equipe tenant.

### Consequence

Data Explorer peut montrer ou joue le professionnel, son champion, son cote, son KDA, ses objets et ses evenements. Aucun PUUID, Riot ID ou summoner name ne quitte les boundaries privees de l'ingestion.

## 2026-07-13 - Leaguepedia Comme Registre Ouvert De Comptes Pro

Decision : utiliser Leaguepedia Cargo comme source ouverte par defaut pour `Players.SoloqueueIds`, avec jointure exacte au handle fournisseur, rejet des identites ambigues ou sans `#tag`, attribution CC BY-SA par page et confirmation obligatoire via Riot Account-V1.

Raison : Riot ne fournit pas de relation officielle entre identite esports et compte SoloQ. Leaguepedia documente publiquement cette relation sans abonnement payant, mais reste une source communautaire potentiellement perimee. Account-V1 confirme l'existence du Riot ID ; les entrees introuvables sont conservees comme erreurs de source et ne deviennent jamais Riot-ready.

Consequence : le staff ne configure rien. Le worker alimente club et adversaires surveilles toutes les six heures. Une correspondance ambigue, un ancien summoner name ou une region sans route Riot publique est ignore. Les comptes caches ne sont pas recherches.

Ce fichier garde les decisions structurantes. Format :

```text
YYYY-MM-DD - Titre
Decision:
Contexte:
Consequences:
Statut:
```

## Decisions

### 2026-07-13 - Optimisation par scenarios de victoire

Decision:
La plateforme optimise des scenarios de victoire robustes couvrant draft, reponses adverses, win/lose conditions, fenetres de play et items contextuels. Une recommandation porte probabilite calibree, pire branche plausible, preuves et limites.

Contexte:
Une prediction de prochain pick ou un score de composition isole ne suffit pas a preparer un staff. La valeur vient de la capacite a imposer une branche, anticiper les adaptations et relier la draft a un plan executable.

Consequences:
Le schema `WinScenario` devient la cible commune des pipelines data, modeles, simulations et agents. Les modeles progressent des baselines aux methodes avancees, avec splits temporels et sans garantie de victoire. Les outils live respectent les regles de competition et n'automatisent jamais le gameplay.

Statut:
Accepte.

### 2026-07-13 - Overlay ARAM cree a la demande

Decision:
Decision remplacee le 2026-07-14 par l'overlay precharge invisible. Le desktop conserve une seule fenetre visible au demarrage ; la WebView overlay existe en arriere-plan sans polling et reste masquee hors partie ou apercu.

Contexte:
La creation systematique de la fenetre principale, de l'overlay et d'une console donnait trois surfaces au lancement, augmentait le cout au repos et rendait la fermeture de l'overlay confuse.

Consequences:
Le build Release utilise le sous-systeme Windows sans console. Fermer la fenetre principale termine toute l'application. L'overlay est masque et reactive selon son mode sans creation dynamique.

Statut:
Remplace.

### 2026-07-13 - Watchlist adverse tenant et projection roster

Decision:
Selectionner un adversaire dans une draft cree une watchlist organisationnelle et projette son roster professionnel dans les entites privees du tenant.

Contexte:
La resolution Account-V1, la decouverte Match-V5 et l'attribution Data Explorer travaillent deja avec `app.players` et `app.player_accounts`. Un second pipeline specifique aux adversaires dupliquerait les controles de preuve, de privacy et de reprise.

Consequences:
Le club et les adversaires reutilisent le meme registre prive sans partager leurs comptes entre tenants. Le worker rafraichit les rosters surveilles. Data Explorer filtre par attribution interne `playerId` sans exposer d'identite Riot. Aucun Riot ID ne peut etre deduit du handle esport.

Statut:
Accepte.

### 2026-07-13 - Catalogue match global, acces produit tenant

Decision:
Les lignes curatees Match-V5 restent dedupliquees globalement, mais aucune route produit ne peut les lire sans un droit `organization_matches` non expire rattache a une source tenant active et revue.

Contexte:
Le membership protegeait la route mais la requete portait encore sur tout `riot_match.matches`, ce qui aurait rendu un match ingere visible a toute organisation membre.

Consequences:
Les sources portent autorisation, finalite et retention ; les demandes sont explicites, bornees et leased ; suspendre ou revoquer une source retire immediatement l'acces. Le brut prive et le secret Riot restent reserves au worker.

Statut:
Accepte.

### 2026-07-13 - OIDC local reproductible et production separee

Decision:
Le parcours local utilise Keycloak `26.7.0` en loopback avec Authorization Code, PKCE S256 et audience API. Cette configuration ne peut pas etre promue telle quelle en production.

Contexte:
Les routes tenant etaient fail-closed mais aucun fournisseur ne permettait encore de valider le parcours navigateur reel. Une identite locale deterministe est necessaire sans introduire de faux token ni de secret versionne.

Consequences:
Le realm est versionne, les mots de passe sont injectes par environnement, le callback React est single-flight et `pnpm readiness:local` controle discovery, JWKS, tenant et services. La production reste gatee par un choix OIDC HTTPS distinct.

Statut:
Accepte.

### 2026-07-13 - Agents contraints par preuves

Decision:
Les agents produit utilisent `lol-agent-report-v1` et ne peuvent persister qu'un rapport passant l'evaluation de citations, provenance et donnees sensibles.

Contexte:
Une reformulation generative ne doit jamais devenir la source de verite predictive ni inventer une statistique.

Consequences:
Les agents Meta, Scout, Draft et Build lisent les baselines existantes, classent faits/inferences/hypotheses et versionnent prompt, entree et preuves par SHA-256.

Statut:
Accepte.

### 2026-07-13 - Desktop local read-only et sans identite

Decision:
Le companion ARAM expose seulement des commandes Tauri read-only vers des URLs loopback compilees dans Rust et conserve un cache SQLite assaini.

Contexte:
La LCU n'est pas officiellement supportee et les outils tiers ne doivent ni automatiser le gameplay ni creer un avantage injuste.

Consequences:
Le mot de passe lockfile reste natif, les Riot IDs sont retires avant le webview, aucune permission shell/HTTP n'est accordee et les builds personnels exigent trois sessions tardives.

Statut:
Accepte.

### 2026-07-13 - Orchestration d'ingestion par leases

Decision:
Les schedulers et backfills utilisent des claims PostgreSQL, des leases expires, des checkpoints et une reprise explicite.

Contexte:
Les lots longs doivent survivre a un crash sans double ingestion ni concurrence entre workers.

Consequences:
`--resume-run` traite uniquement les entrees pending ; la freshness utilise `SKIP LOCKED`, retry borne et alertes dedupliquees warning/critical/recovery.

Statut:
Accepte.

### 2026-07-12 - Ne pas inventer l'ordre des picks depuis Match-V5

Decision:
Match-V5 alimente les bans ordonnes, la composition finale et la timeline de game. Il n'est pas considere comme une source de l'ordre reel des picks.

Contexte:
Les participants permettent de connaitre les champions joues, mais pas la sequence de selection en draft. Transformer cette composition en ordre suppose introduirait une fausse donnee dans les features et les predictions.

Consequences:
Le schema normalise `draft_bans`, les participants finaux, les frames et les evenements. Une source esport ou organisationnelle autorisee sera requise pour les vraies `draft_actions` pick/ban. Les modeles doivent exposer cette absence tant que la source n'est pas disponible.

Statut:
Accepte.

### 2026-07-13 - Serving outcome ferme par promotion

Decision:
La recherche de draft utilise uniquement le dernier run outcome du patch et exige `evaluation_status = passed`. Elle ne reprend pas silencieusement un ancien run passe si une evaluation plus recente echoue.

Contexte:
Un score plausible ou un ancien modele peut etre trompeur sous drift de patch.

Consequences:
Le modele, ses coefficients, Brier, log loss, ECE et artefact sont versionnes. Les surfaces connectees affichent un gate explicite sans probabilite fictive.

Statut:
Accepte.

### 2026-07-13 - Recherche complete et politique Full Fearless

Decision:
La Phase 6 utilise une recherche beam reproductible pour les drafts completes et une programmation dynamique separee pour les series BO3/BO5.

Contexte:
Optimiser une Game independamment peut gaspiller le capital champion et reduire la probabilite de gagner la serie.

Consequences:
Chaque plan porte probabilite, pire scenario, masse, confiance et provenance. La politique de serie expose des continuations distinctes apres victoire et defaite, sans reutilisation globale des picks.

Statut:
Accepte.

### 2026-07-13 - First Selection dans la baseline d'actions

Decision:
`manual-draft-action-v2` conditionne chaque contexte et candidat par `firstPickSide` en plus du patch et de la sequence.

Contexte:
Au meme numero de tour, le side actif est inverse entre une First Selection bleue et rouge. Les agreger creerait une distribution incoherente.

Consequences:
Les cles PostgreSQL, le pipeline, le backtest, l'API et le client portent tous `firstPickSide`. Les runs v1 restent historiques mais ne servent pas la strategie de serie.

Statut:
Accepte.

### 2026-07-13 - Items finaux sans ordre d'achat invente

Decision:
`contextual-final-items-v1` recommande des ensembles d'inventaire final et indique explicitement `purchaseOrderAvailable: false`.

Contexte:
La table participant Match-V5 contient l'inventaire final ; elle ne suffit pas a prouver l'ordre d'achat sans exploiter une timeline complete et validee.

Consequences:
Les recommandations sont descriptives, conditionnees par composition et accompagnees de similarite, echantillon, posterior et Wilson. Aucun effet causal des items n'est revendique.

Statut:
Accepte.

### 2026-07-12 - Priorites conservatrices sans score arbitraire

Decision:
Les priorites pick, ban, presence et role utilisent la borne basse de l'intervalle de Wilson multipliee par 100. La victoire n'est pas melangee a ces frequences par des poids choisis sans cible d'evaluation.

Contexte:
Une plateforme pro doit distinguer ce qui est souvent priorise de ce qui gagne, et penaliser les petits echantillons sans donner une precision cosmetique.

Consequences:
L'API expose la definition, les comptes bruts et les intervalles. Toute future combinaison multi-objectifs exigera une cible, une analyse de sensibilite et un backtest temporel.

Statut:
Accepte.

### 2026-07-12 - Aucune reconstruction de pick order depuis Match-V5

Decision:
La prediction de prochaine action utilise uniquement les sequences de sessions manuelles terminees avec ordre explicite. Match-V5 reste marque `pickOrderAvailable: false`.

Contexte:
La composition finale et les bans d'un match ne permettent pas de deduire fidelement la chronologie complete de la draft. Inventer cet ordre produirait un dataset contamine.

Consequences:
La baseline utilise un lissage de Dirichlet sur les tours manuels. Les backtests separent le passe du futur et refusent la promotion quand l'echantillon est insuffisant.

Statut:
Accepte.

### 2026-07-12 - Sessions de draft revisionnees et ordre explicite

Decision:
Les drafts saisies dans la War Room sont des ressources tenant persistantes. Chaque mutation porte une revision attendue, respecte l'ordre standard partage et conserve les corrections dans l'historique.

Contexte:
Plusieurs membres d'un staff peuvent intervenir pendant une draft. Une ecriture silencieusement ecrasee ou un ordre de picks invente rendrait les analyses futures non fiables.

Consequences:
PostgreSQL verrouille la session pendant chaque commande. Un conflit de revision retourne `409`. Les sessions manuelles annoncent `pickOrderAvailable: true`, tandis que les donnees Match-V5 restent a `false` faute de source d'ordre reel.

Statut:
Accepte.

### 2026-07-12 - Match-V5 brut prive et curateur sans identite joueur

Decision:
Les payloads Match-V5 et timeline complets vivent exclusivement dans `riot_match_private`. Les tables `riot_match` et les contrats API ne portent ni PUUID, ni Riot ID, ni summoner name.

Contexte:
La provenance et les futurs calculs timeline exigent de conserver les documents source, mais l'API de scouting n'a pas besoin d'exposer les identifiants bruts. Le produit doit aussi eviter de devenir un broker public de donnees Riot.

Consequences:
`lol_ingest` est le seul role autorise sur le schema prive. `lol_api` lit uniquement les matchs, equipes et participants curates apres auth, membership et permission `report:read`. Les backfills utilisent des manifests explicites, bornes et auditables.

Statut:
Accepte.

### 2026-07-12 - Freshness comparee au registry officiel

Decision:
La freshness Data Dragon est calculee depuis le registry officiel et persistee en historique. Elle ne repose ni sur une date de patch supposee ni sur l'ordre brut du tableau JSON.

Contexte:
Riot publie Data Dragon manuellement et peut etre decale du client. Le produit doit distinguer absence d'ingestion, retard reel et incoherence d'une version locale en avance.

Consequences:
Le monitor expose `current`, `stale`, `missing` ou `ahead`, un lag en nombre de versions et le checksum du registry. Le scheduling et l'alerting restent a brancher sur cette commande.

Statut:
Accepte.

### 2026-07-12 - Quality gates bloquants avant activation data

Decision:
Chaque snapshot Data Dragon porte un rapport de qualite deterministe. Un check critique en echec bloque l'ecriture et l'activation, tandis qu'un warning sous seuil reste visible et auditable.

Contexte:
Un schema JSON valide ne suffit pas a detecter un catalogue tronque, une recette incoherente ou un nom d'asset dangereux. Ces erreurs contamineraient ensuite les features et les modeles.

Consequences:
Le manifeste passe au schema 2. Les checks sont persistants par run, exposes par API organisationnelle et evalues aussi lors d'une reingestion `unchanged`.

Statut:
Accepte.

### 2026-07-12 - Assets champions locaux, versionnes et verifies

Decision:
Le web livre le catalogue champion et les portraits carres Data Dragon dans un chemin local versionne, avec un manifeste de checksums. Le CDN Riot reste la source de synchronisation, pas une dependance de rendu critique.

Contexte:
La Draft Room et le catalogue Champions doivent afficher les visuels officiels de facon stable, y compris lorsque le CDN est lent ou que le navigateur differe des images externes.

Consequences:
La synchronisation est reproductible par commande. Les assets changent uniquement avec une version explicite et restent soumis au disclaimer et aux politiques Riot.

Statut:
Accepte.

### 2026-07-12 - Registre Riot content-addressed et role d'ingestion separe

Decision:
Les documents Data Dragon bruts sont dedupliques par SHA-256, puis normalises par version et locale dans `riot_static`. Le pipeline utilise `lol_ingest`; l'API produit reste en lecture seule.

Contexte:
Les predictions futures exigent des datasets reproductibles et Riot peut corriger manuellement une publication Data Dragon sous une version deja connue.

Consequences:
Chaque run conserve sa provenance et son manifeste. Un contenu identique devient `unchanged`; un contenu corrige remplace atomiquement le snapshot. Les donnees globales statiques ne sont pas melangees aux donnees tenant.

Statut:
Accepte.

### 2026-07-12 - Produit cadre comme plateforme professionnelle

Decision:
Le projet ne sera pas traite comme un MVP jetable. Il sera livre progressivement, mais avec standards professionnels des le depart.

Contexte:
L'utilisateur veut une plateforme serieuse pour desktop ARAM et web pro draft intelligence, avec data, ML/deep learning, simulation et agents specialises LoL.

Consequences:
La documentation, l'architecture, les schemas, la securite, les tests et l'evaluation ML doivent etre poses tot. Les raccourcis de prototype doivent rester marques comme research/prototype.

Statut:
Accepte.

### 2026-07-12 - Verification OIDC provider-agnostic et refus ferme

Decision:
L'API depend d'un contrat OIDC standard configure par issuer, audience et JWKS. En l'absence de configuration valide, les routes metier refusent les requetes au lieu d'accepter une identite de developpement implicite.

Contexte:
Le fournisseur d'identite final reste a choisir, mais les limites de securite et les contrats API doivent pouvoir avancer sans coupler le produit a un vendeur.

Consequences:
Les tokens sont verifies cryptographiquement, le `sub` fournit l'identite et les roles proviennent uniquement des memberships PostgreSQL. Les tests peuvent injecter un verifier explicite, mais aucun bypass n'existe dans le runtime.

Statut:
Accepte.

### 2026-07-12 - L'IA generative n'est pas le coeur predictif

Decision:
Les predictions doivent etre produites par modeles statistiques/ML/deep learning/simulation. Les agents generatifs servent a expliquer, orchestrer et rapporter.

Contexte:
Le projet vise de la prediction de draft et de la recommandation strategique fondee sur donnees et recherche scientifique.

Consequences:
Chaque agent doit consommer des sorties modeles/data. Les modeles doivent etre evalues et versionnes.

Statut:
Accepte.

### 2026-07-12 - Account linking prive et auditable

Decision:
Les comptes secondaires/probables de joueurs peuvent etre representes uniquement comme donnees privees d'organisation, avec source, confiance et audit trail.

Contexte:
Les clubs peuvent connaitre des comptes secondaires de joueurs pros et vouloir eviter les surprises en preparation/draft.

Consequences:
Pas de publication publique, pas de deanonymisation agressive, pas de collecte opaque. La feature est traitee comme sensible.

Statut:
Accepte.

### 2026-07-12 - React et Vite pour la plateforme web

Decision:
La surface web analyste utilise React 19, Vite et TypeScript strict dans `apps/web`. Les contrats LoL partages vivent dans `packages/domain`.

Contexte:
La Draft Room est une application interactive dense. Elle ne depend pas au demarrage du rendu serveur ou du contenu marketing, et doit rester deployable separement de l'API produit.

Consequences:
Le routing, l'auth et la data fetching seront ajoutes dans cette base React. Les services backend restent des processus separes. Le frontend est structure par features et les composants ne portent pas la logique ML.

Statut:
Accepte.

### 2026-07-12 - Fastify et PostgreSQL pour l'API produit

Decision:
L'API transactionnelle principale utilise TypeScript avec Fastify. PostgreSQL porte les donnees produit, les migrations SQL versionnees, l'isolation tenant par RLS et les audits. Python reste reserve aux pipelines data et services ML.

Contexte:
Le web et le desktop partagent des contrats TypeScript, tandis que le ML exige un ecosysteme Python. Separer l'API produit du serving ML evite de melanger auth, CRUD et calcul scientifique.

Consequences:
`services/api` devient la boundary auth/organizations/permissions/CRUD. Les appels ML seront des contrats reseau versionnes. Les donnees organisationnelles portent toujours un `organization_id` et les foreign keys sont indexees.

Statut:
Accepte.

### 2026-07-13 - Full Fearless global versionne

Decision:
Les series professionnelles utilisent le ruleset explicite `full_fearless_global_v1`. Tout champion pick dans une Game precedente completee devient indisponible pour les deux equipes pendant le reste de la serie.

Contexte:
Riot distingue le Full Fearless global du Fearless historique par equipe. Melanger les variantes rendrait les simulations et le capital champion incorrects.

Consequences:
La variante est stockee sur la serie, les Games doivent etre completees dans l'ordre et l'API bloque toute reutilisation, y compris depuis un client obsolete. Un autre ruleset exigera une nouvelle version et ses propres tests.

Statut:
Accepte.

### 2026-07-13 - First Selection separe le side et l'ordre de draft

Decision:
`activeSide` represente le side de l'equipe de l'organisation, tandis que `firstPickSide` represente le side qui commence la draft. Les deux champs ne sont jamais deduits l'un de l'autre.

Contexte:
First Selection est deploye par Riot en 2026 et permet a une equipe de choisir le side ou le premier/deuxieme pick.

Consequences:
La sequence standard peut etre miroir pour un red first pick. Les anciennes sessions restent blue-first par defaut et les interfaces de creation demandent explicitement les deux choix.

Statut:
Accepte.
