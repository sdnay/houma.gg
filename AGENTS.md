# Instructions Permanentes Pour Codex

Ce fichier est la memoire operationnelle du projet. Tout agent Codex travaillant dans ce repository doit le lire avant d'agir.

## Mission

Construire une plateforme professionnelle d'intelligence competitive League of Legends, avec :

- desktop ARAM companion pour usage personnel ;
- web platform pour clubs, coachs, analystes et staffs pro ;
- moteur data/ML/deep learning de prediction de draft et de recommandations ;
- agents IA specialises LoL qui expliquent et orchestrent les analyses sans inventer de donnees.

## Regle produit principale

Ne pas cadrer le travail comme un MVP cheap. Les livraisons peuvent etre progressives, mais chaque composant doit respecter des standards professionnels :

- architecture explicite ;
- donnees sourcees ;
- securite et privacy by design ;
- tests et evaluation ;
- observabilite ;
- documentation a jour ;
- separation claire entre prototype de recherche et fonctionnalite produit.

## Regle Club-First

- Le web est d'abord un outil de travail pour clubs, coachs, analystes et staffs, pas une application de statistiques pour joueur individuel.
- La configuration technique appartient a l'operateur de la plateforme : le staff ne renseigne jamais de cle API, pipeline, source, patch courant ou filtre de calcul pour obtenir les vues normales.
- L'onboarding club affiche d'abord un catalogue navigable par region ; la recherche reste un raccourci. Apres selection, equipe, roster, calendrier, Meta et historique doivent se synchroniser.
- Les formulaires manuels equipe/joueur sont des exceptions. Les comptes secondaires prives restent ajoutables par le staff avec preuve, confiance et audit.
- Draft Room privilegie le board, l'adversaire et les decisions. Les reglages avances sont replies et les details de provenance ne doivent pas dominer le workflow.
- Une vue vide doit declencher ou expliquer l'alimentation automatique attendue, sans demander au coach d'executer une commande data.
- La recherche d'un club absent du cache passe par la file serveur ; aucun import manuel prealable ne doit etre exige du staff.
- `platform:automation:watch` est le processus de fond de reference. Ses composants doivent rester independants et observables.
- Un match `running`, un etat de champions en jeu et une draft pick/ban ordonnee sont trois capacites distinctes.
- Le socle produit ne depend pas d'un fournisseur payant type GRID. Par defaut, utiliser PandaScore pour catalogue/rosters/calendrier, Oracle's Elixir pour historique pro et drafts ordonnees publiques, Riot API pour SoloQ/Match-V5 autorise, et LCU local desktop pour les drafts propres au club.
- Oracle's Elixir est une source publique historique/daily, pas un flux live garanti.
- La capture LCU locale ne concerne que le client controle par l'organisation et ne remplace pas un flux officiel de tournoi tiers.
- Les APIs LoL Esports non documentees ne doivent pas devenir un coeur produit.
- Leaguepedia/Cargo peut servir de validation ou fallback bas debit, pas de pipeline central a grande echelle sans accord et budget de rate limit.
- PandaScore `live.supported` vaut `champion_state`, jamais `ordered_actions` sans preuve contractuelle de la sequence.
- Ne jamais afficher `live draft` si la source ne transmet pas les picks, bans, skips et leur ordre.
- Relire `docs/32-club-first-automation.md` et `docs/33-matchday-intelligence.md` avant toute modification de l'onboarding, Administration, Meta, Draft, Match Center ou des connecteurs esports.

## Langue et style

- Echanger avec l'utilisateur en francais.
- Les fichiers de ce repository restent en francais ASCII pour eviter les problemes d'encodage.
- Etre direct, precis, et eviter le hors-sujet.
- Ne pas transformer le projet en clone generique de OP.GG, U.GG ou Porofessor.

## Lecture obligatoire avant travail

1. Lire `README.md`.
2. Lire `docs/INDEX.md`.
3. Lire `docs/00-product-charter.md`.
4. Lire les docs specialisees liees a la tache.
5. Si la tache touche Riot, LoL Esports, la meta, une API ou une policy actuelle, verifier les sources officielles ou primaires avant d'affirmer.

## Limites strictes

Ne jamais construire, proposer ou faciliter :

- scripting, automatisation gameplay, input automation ou contournement anti-cheat ;
- extraction de donnees cachees ou non autorisees ;
- deanonymisation publique de joueurs ;
- publication de comptes secondaires caches ;
- scraping agressif ou contraire aux conditions d'utilisation ;
- collecte de donnees personnelles sans base claire, consentement ou besoin legitime ;
- recommandations presentees comme certaines quand elles sont probabilistes.

Les comptes secondaires peuvent exister dans le produit uniquement comme donnees privees d'organisation, ajoutees ou validees par l'organisation, avec source, niveau de confiance, audit trail et controles d'acces.

## Standard IA / ML

- L'IA generative sert a expliquer, synthetiser, interroger et orchestrer.
- Les predictions doivent venir de modeles statistiques, ML/deep learning, simulation ou regles explicites.
- Chaque prediction doit exposer au minimum : probabilite, confiance, principales features, date/patch, limites connues.
- Toute evaluation doit utiliser des splits temporels pour eviter la fuite de donnees.
- Ne pas annoncer "prediction exacte". Utiliser des probabilites calibrees et des scenarios.

## Standard developpement

- Preferer TypeScript strict pour les applications web/desktop et Python pour data science/ML lorsque pertinent.
- Aucun secret en dur dans le code ou les docs.
- Ajouter des tests pour tout comportement non trivial.
- Maintenir les schemas et migrations versionnes.
- Ne jamais modifier une migration deja appliquee ; ajouter une migration corrective.
- Ingestion Riot : version Data Dragon explicite, provenance SHA-256 et manifeste obligatoires.
- Un echec de quality check critique bloque l'activation du snapshot ; les warnings restent traces.
- `lol_api` reste en lecture seule sur `riot_static`; seules les pipelines utilisent `lol_ingest`.
- Match-V5 : `riot_match_private` garde les payloads bruts et ne doit jamais etre accorde a `lol_api`.
- Aucun PUUID, Riot ID ou summoner name ne doit entrer dans les tables curatees `riot_match` ou leurs reponses API.
- Le fournisseur OIDC local reste loopback, charge ses secrets depuis `.env` et ne sert jamais de modele de deploiement production.
- Un tenant authentifie vide ne doit jamais afficher les compositions, statistiques ou recommandations de demonstration.
- Toute ingestion Match-V5 est serveur-only, respecte `Retry-After` et part d'identifiants/jobs explicites et bornes.
- Un match curateur global n'est lisible par une organisation que via `app.organization_matches`, une source `active` revue et un droit non expire.
- Toute ingestion Match-V5 produit passe par une `data_source` tenant et une demande bornee ; la cle Riot ne traverse jamais l'API web.
- Les backfills Match-V5 utilisent un manifeste schema 1, un budget `--max-matches` et s'arretent sur auth, rate limit ou panne globale.
- Les lots longs utilisent leases, heartbeat et checkpoints ; une reprise ne rejoue jamais une entree finalisee.
- Match-V5 ne fournit pas l'ordre reel des picks : ne jamais le deduire ou l'inventer depuis la composition finale.
- Les evenements timeline curates utilisent une allowlist de colonnes ; les champs inconnus restent uniquement dans le brut prive.
- Les datasets draft utilisent le schema 1 content-addressed, des filtres temporels explicites et `pickOrderAvailable: false`.
- Aucun export dataset ne peut contenir PUUID, Riot ID, summoner name, tournament code ou payload brut.
- Les rapports agents suivent `lol-agent-report-v1`, citent des preuves hashees et passent `agent-contract-eval-v1` avant persistance.
- Le desktop ne peut appeler que des endpoints loopback read-only compile-time ; aucun endpoint LCU arbitraire ne vient du webview.
- Le mot de passe lockfile LCU ne quitte jamais Rust et aucun identifiant joueur Live Client n'entre dans le cache local.
- Les suggestions ARAM locales sont descriptives, exigent un echantillon minimum et n'inventent jamais d'ordre d'achat.
- Le corpus ARAM global est un corpus Match-V5 observe, jamais une enumeration exhaustive. Il couvre les routes et volumes mesures, avec les files officielles 450 et 2400 sourcees.
- Ne jamais calculer, stocker ou afficher de win rate d'augment. `OP/S/A/B/C/D` pour une carte signifie uniquement affinite mecanique explicable avec le kit.
- Le calage overlay Windows lit seulement la geometrie de `RiotWindowClass`; aucun acces memoire processus, hook, injection, OCR ou input n'est autorise.
- Les versions desktop de `package.json`, `Cargo.toml` et `tauri.conf.json` restent synchronisees.
- La cle privee Tauri et son mot de passe ne sont jamais ajoutes au repository, aux logs ou au binaire ; seule la cle publique est compilee.
- Une release desktop utilise un tag `desktop-v<version>`, des artefacts updater signes et le workflow GitHub versionne.
- Mettre a jour les docs quand une decision d'architecture ou de produit change.
- Garder les changements scopes. Ne pas refactorer sans raison liee a la tache.

## Definition of Done

Une tache est terminee seulement si :

- le comportement demande est implemente ou le document demande est cree ;
- les tests/verifications pertinentes ont ete executes ou l'impossibilite est expliquee ;
- les docs impactees sont mises a jour ;
- les risques restants sont notes ;
- aucun garde-fou Riot/privacy/securite n'est casse.
