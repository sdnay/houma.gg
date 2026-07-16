# Desktop ARAM Companion

## Capacites

`apps/desktop` est une application Tauri 2 + React dediee a l'ARAM personnel :

- detection locale du client League par lockfile ;
- lecture de la phase LCU ;
- lecture de `Live Client Data /allgamedata` pendant une partie ;
- reconnaissance de Howling Abyss par le mode ARAM ou l'identifiant de carte `Map12`, y compris quand un mode evenementiel emploie un autre code ;
- assainissement des Riot IDs et summoner names avant le webview ;
- observation automatique d'un resume ARAM personnel toutes les 2,5 secondes dans l'overlay actif et toutes les 6 secondes dans le dashboard ;
- historique SQLite local, WAL et une ligne par session ;
- item set personnel descriptif apres trois sessions tardives distinctes ;
- une seule fenetre visible au demarrage ;
- overlay natif transparent cale sur le rectangle client League, precharge invisible, hors barre des taches et sans polling tant qu'il reste masque ;
- apercu overlay explicite, base sur la derniere partie reelle et ouvrable hors partie ;
- overlay externe fermable en apercu, non focusse et click-through en partie, toujours au-dessus en mode fenetre sans bordure ;
- mode degrade explicite quand le client ou le bridge natif est absent.
- profil ARAM Houma.gg synchronise depuis l'historique local LCU, puis disponible hors ligne depuis SQLite ;
- icone de profil officielle du compte actif chargee depuis les assets locaux du client ;
- detail des deux equipes avec champions, sorts, runes, objets et statistiques de combat ;
- partenaires recurrents detectes a partir d'identites pseudonymisees locales ;
- icones de profil Riot des cinq partenaires recurrents chargees de maniere ephemere ;
- statistiques de combat allowlistees : types de degats, degats subis, mitigation, soins, controle, objectifs, economie, multi-kills et vision ;
- score descriptif `houma-aram-impact-v5` adapte a l'archetype observe, avec issue de partie bornee, et rang d'impact dans la partie ;
- augments Riot locaux avec icone officielle et affinite de kit `OP/S/A/B/C/D` propre au champion ;
- moteur `houma-live-context-v2` proposant trois plans contextuels a partir du temps, de l'or, de la vie, du KDA, de la composition, des objets visibles et de l'intention du joueur ;
- modules overlay deplacables, activables et reinitialisables dans l'apercu, avec disposition locale versionnee ;
- intention de jeu persistante par champion : adaptatif, support, burst, brulure, carry ou frontline ;
- logo Houma.gg original utilise par la navigation, la fenetre Windows et les bundles installables ;

Le frontend reutilise les portraits champions et items Data Dragon locaux de `apps/web/public` sans dupliquer les assets.

## Frontiere Native

Le webview ne possede aucune permission shell ou HTTP. Les commandes Rust exposent uniquement :

- `probe_client` ;
- `connected_account` ;
- `sync_aram_profile` ;
- `sync_overlay` ;
- `fit_overlay_to_game` ;
- `preview_overlay` ;
- `hide_overlay_preview` ;
- `get_overlay_preview` ;
- `read_live_aram` ;
- `observe_live_aram` ;
- `capture_live_aram` ;
- `list_aram_history` ;
- `recommend_aram_build` ;
- `recommend_aram_strategy` ;
- `set_aram_playstyle`.
- `get_desktop_preferences`, `set_overlay_enabled`, `set_overlay_shortcut` ;
- `check_for_update`, `install_update`.

Les URLs sont compilees dans le binaire et limitees a `127.0.0.1`. Le mot de passe du lockfile LCU reste dans Rust. Aucun endpoint de mutation, acceptation de queue, selection de champion, runes, lobby ou input n'existe.

Le certificat auto-signe est accepte uniquement par des clients HTTP loopback sans proxy. Le polling live garde un connect timeout de 1 seconde et un timeout global de 2 secondes. La synchronisation explicite du profil utilise un client separe avec le meme connect timeout et un budget global de 10 secondes ; elle ne tourne pas dans la boucle live.

Une reponse LCU valide mais vide ne remplace jamais un profil deja synchronise par une vue a zero : l'interface retombe sur le dernier cache assaini et signale ce mode degrade.

Le premier chargement du profil attend une reponse effective du bridge natif. Si l'injection Tauri n'est pas encore disponible au premier rendu React, le cycle local suivant retente automatiquement au lieu de figer un profil vide.

L'overlay est une deuxieme WebView Tauri sans decoration, transparente et prechargee invisible pour garantir la resolution des assets embarques sous Windows. Elle ne poll aucune donnee tant que son mode vaut `hidden`. En partie, Rust enumere les fenetres visibles, reconnait uniquement `RiotWindowClass` avec un titre League, lit son rectangle client et y place la WebView. Apres chaque affichage ou recalage, `SetWindowPos` reaffirme `HWND_TOPMOST` sans activer la fenetre. React utilise une scene logique 1920x1080 redimensionnee selon la resolution effective. L'overlay reste click-through, ne prend pas le focus et ne cree pas d'icone de barre des taches. Si la geometrie League est indisponible, quasi toujours parce que le jeu tourne en plein ecran exclusif, l'overlay reste masque au lieu de couvrir le bureau, et la fenetre principale invite a passer en mode Sans bordure. Chaque cycle de poll (overlay toutes les 2,5 s via `fit_overlay_to_game`, dashboard toutes les 6 s via `sync_overlay`) retente le calage et reaffirme `HWND_TOPMOST` : le passage du plein ecran exclusif au mode Sans bordure fait donc reapparaitre l'overlay automatiquement en quelques secondes, sans redemarrage. L'apercu demande depuis la fenetre principale est focusse, apparait dans la barre des taches et utilise exclusivement la derniere partie assainie du cache. Il est marque `MODE APERCU` et n'invente aucune game en l'absence d'historique. Son editeur permet de deplacer, masquer ou reinitialiser chaque module; la disposition schema 1 reste locale. Fermer l'apercu masque la WebView au lieu de la detruire. Le binaire Release utilise le sous-systeme Windows et n'ouvre pas de console.

L'overlay n'injecte aucun code dans League, n'ouvre pas son processus et n'utilise aucun hook graphique. League doit donc etre en mode fenetre ou fenetre sans bordure. Le plein ecran exclusif contourne la composition normale des fenetres Windows et ne peut pas etre supporte proprement sans techniques interdites par les boundaries Vanguard du projet. Dans ce cas, aucune fenetre TOPMOST ne peut passer au-dessus du jeu : plutot que de forcer un plein ecran qui ne ferait que couvrir le bureau derriere League, Houma.gg garde l'overlay masque et affiche dans la fenetre principale un message invitant a activer le mode Sans bordure (Parametres > Video > Mode d'affichage). Le mode Sans bordure est donc le prerequis pour que l'overlay se pose sur le jeu.

## Cache Et Recommandation

Le fichier `aram-history.sqlite3` vit dans le repertoire applicatif Tauri. Il ne contient pas d'identite joueur. Chaque ligne live conserve champion, temps, niveau, gold, sante, KDA, items et participants assainis limites a champion, equipe, niveau, KDA et identifiants d'objets. La preference de style par champion vit dans une table locale separee.

La synchronisation de profil utilise le PUUID du compte actif uniquement dans Rust pour identifier le participant local dans `/lol-match-history/v1/products/lol/{puuid}/matches`. Chaque resume ARAM est enrichi par le detail fixe `/lol-match-history/v1/games/{gameId}` afin d'obtenir les dix participants. La liste locale `/lol-chat/v1/friends` sert seulement a signaler un ami Riot deja connu du compte actif. L'icone de profil vient de `/lol-game-data/assets/v1/profile-icons/{profileIconId}.jpg` et reste bornee a 512 Ko.

Le PUUID brut ne quitte jamais Rust. Pour relier un meme partenaire entre plusieurs parties, Houma calcule une empreinte SHA-256 avec un sel aleatoire propre a l'installation. SQLite conserve cette empreinte et les statistiques de partie, jamais le nom, le tag, le PUUID ou l'image de profil. Les noms et les cinq icones Riot visibles lors d'une synchronisation en ligne sont ephemeres et deviennent `Joueur prive` sans image hors ligne.

`houma-aram-impact-v5` classe le build final observe en `Tank`, `Support`, `Carry physique`, `Mage`, `Bruiser` ou `Hybride` a partir des tags d'objets Data Dragon et du profil de combat. Il calcule offense, durabilite et utilite, puis reserve 8 % du score a l'issue gagnee/perdue. Le poids principal depend toujours de l'archetype : un tank n'est donc pas juge comme un ADC et un support n'est pas penalise pour un DPM faible. Le score et son rang comparent les joueurs observes dans la partie. Quand le detail local est incomplet, les parts collectives sont marquees indisponibles et le score utilise seulement les composantes observables. Ce score n'est ni le grade de maitrise apres-partie Riot, ni un MMR, ni une mesure causale de la victoire.

Les donnees historiques exposees sont une allowlist versionnee des champs presents dans le payload LCU local : degats totaux et par type, degats subis par type, mitigation, soins, unites soignees, temps de controle applique aux champions, controle total, objectifs, tourelles, inhibiteurs, or, sbires, critiques, series, multi-kills, duree de survie et vision. `timeCCingOthers` est affiche comme temps de controle ; il ne doit jamais etre presente comme un nombre exact de stuns.

Les portraits, objets, sorts et runes utilisent les assets Data Dragon officiels, synchronises par version et couverts par le manifeste SHA-256 du snapshot.

`personal-aram-item-frequency-v1` :

- exige au moins trois sessions distinctes du meme champion ;
- ignore les captures avant 10 minutes ;
- classe les items par frequence personnelle ;
- borne la confiance a 80 % ;
- declare `unordered_late_game_inventory` ;
- ne pretend ni mesurer un win rate causal ni connaitre l'ordre d'achat.

### Affinite Des Augments

`affinite-kit-v1` ne mesure pas un win rate et ne reprend pas une tier list opaque. Le moteur relie les mecanismes statiques de la carte aux tags Data Dragon du champion et a l'archetype observe. Une carte de soins/boucliers peut donc etre `OP` sur Seraphine et `D` sur Caitlyn. Chaque resultat conserve score, confiance, base de calcul et raisons visibles. `OP` signifie ici synergie mecanique exceptionnelle, jamais performance globale prouvee.

Les noms, raretes et icones viennent du catalogue Riot local `/lol-game-data/assets/v1/cherry-augments.json`. Les descriptions mecaniques manquantes dans ce contrat utilisent un snapshot CommunityDragon date et hashe dans `apps/desktop/src-tauri/resources/manifest.json`. Ce fallback ne fournit jamais de performance, pick rate ou win rate. Une variante sans description detaillee recoit une evaluation provisoire generaliste, a faible confiance et explicitement marquee comme telle ; elle n'est jamais presentee comme une preuve meta.

Le contrat public Live Client Data ne transmet pas les trois augments actuellement proposes ni l'evenement de reroll. Houma.gg ne peut donc pas actualiser automatiquement ces trois choix sans OCR, hook ou lecture memoire, tous exclus. L'overlay live ne montre pas une ancienne selection comme si elle etait courante; l'apercu affiche uniquement des augments historiques explicitement marques `observes`.

### Plans Live Contextuels

`houma-live-context-v2` consomme uniquement l'allowlist Live Client deja visible : champions, equipes, temps, niveaux, or, vie, KDA et objets. Il detecte notamment le besoin de frontline, les carries allies, les tanks adverses, l'ecart d'eliminations et les resistances/sustain visibles dans les inventaires. Il produit trois plans avec :

- score de compatibilite ;
- raison et synergie d'equipe ;
- candidats objets disponibles sur Map12 ;
- menace a laquelle le plan repond ;
- condition explicite de reconsideration.

Les calculs ne tournent que lorsque la signature utile change : champion, minute, palier d'or, vie, KDA, niveau, composition ou inventaire. Aucun nom joueur n'entre dans le moteur. Aucun clic, achat, rune ou input n'est automatise. Les objets restent des candidats contextuels et non un ordre d'achat impose.

## Developpement Windows

Prerequis officiels Tauri :

- Rust stable via rustup ;
- Microsoft C++ Build Tools, workload Desktop development with C++ ;
- Windows SDK ;
- WebView2 Runtime.

Sur la machine de developpement actuelle, le build MSVC utilise aussi `clang-cl`, `llvm-rc` et le sysroot utilisateur fourni par `cargo-xwin`.

Commandes :

```text
pnpm dev:desktop
pnpm --filter @houma/desktop test
pnpm --filter @houma/desktop test:e2e
pnpm desktop:dev
pnpm desktop:build
pnpm desktop:build:xwin
```

`desktop:build:xwin` est la commande reproductible de cette machine lorsque le linker MSVC classique n'est pas dans le `PATH`. Elle execute le build frontend puis Tauri en mode Release avec `cargo-xwin`, afin que `frontendDist` soit embarque. Un `cargo xwin build` direct ne remplace pas cette commande de packaging.

`LEAGUE_INSTALL_DIR` peut pointer vers le dossier `League of Legends` si le jeu n'est pas installe dans un chemin standard.

## Validation Locale Actuelle

- frontend compile et teste ;
- rendu browser QA sans donnees simulees ;
- 5 scenarios e2e shell, details, sticky context, affinite et overlay passent ;
- `cargo fmt --check` passe ;
- resolution Cargo effectuee et `Cargo.lock` cree ;
- `cargo-xwin` utilise un sysroot CRT/SDK utilisateur ;
- `clang-cl` et `llvm-rc` sont installes depuis la distribution LLVM officielle ;
- 19 tests Rust et la compilation native Windows x86_64 passent ;
- le build Release embarque les assets frontend et fonctionne sans serveur Vite sur le port 1420 ;
- le build Release ne montre ni terminal ni overlay hors partie tant que l'apercu n'est pas demande ;
- l'installateur NSIS `1.0.0-beta.1` et sa signature updater sont generes et verifies avec la cle publique compilee ;
- le smoke test Release observe environ 46 Mo de working set hors partie sur la machine de developpement ;
- l'executable cree le cache SQLite et son WAL pendant une partie reelle.

Le packaging installe et la recommandation ARAM issue de donnees publiques restent des etapes distinctes. Tant que le minimum de trois sessions tardives du champion n'est pas atteint, l'application affiche un etat d'apprentissage au lieu d'inventer un build.
