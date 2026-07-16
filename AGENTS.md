# Instructions Permanentes

Ce fichier est la memoire operationnelle du projet. Tout agent travaillant dans ce repository doit le lire avant d'agir.

## Mission

Houma.gg est un companion desktop ARAM personnel pour League of Legends (Tauri 2 + Rust + React). Il est en lecture seule et aide le joueur pendant ses parties ARAM : profil local, historique, overlay adaptatif, recommandations de build et guide d'affinite d'augments. Le perimetre est ARAM uniquement (pas de Faille, pas de SoloQ, aucune surface B2B).

## Regle produit principale

Ne pas cadrer le travail comme un MVP cheap. Chaque composant respecte des standards professionnels : architecture explicite, donnees sourcees, securite et privacy by design, tests et evaluation, documentation a jour, separation claire entre prototype de recherche et fonctionnalite produit.

## Langue et style

- Echanger avec l'utilisateur en francais.
- Les fichiers de ce repository restent en francais ASCII pour eviter les problemes d'encodage.
- Etre direct, precis, et eviter le hors-sujet.
- Ne pas transformer le projet en clone generique de OP.GG, U.GG ou Porofessor.

## Lecture obligatoire avant travail

1. Lire `README.md`.
2. Lire `docs/INDEX.md`.
3. Lire `docs/27-desktop-aram-companion.md` et `docs/37-desktop-aram-visual-system.md`.
4. Si la tache touche Riot, LoL Esports, la meta, une API ou une policy actuelle, verifier les sources officielles ou primaires avant d'affirmer.

## Limites strictes

Ne jamais construire, proposer ou faciliter :

- scripting, automatisation gameplay, input automation ou contournement anti-cheat ;
- lecture memoire du processus de jeu, hook graphique, injection ou OCR de l'ecran de jeu ;
- extraction de donnees cachees ou non autorisees ;
- deanonymisation publique de joueurs ;
- scraping agressif ou contraire aux conditions d'utilisation ;
- collecte de donnees personnelles sans base claire, consentement ou besoin legitime ;
- recommandations presentees comme certaines quand elles sont probabilistes.

## Standard IA / ML

- L'IA generative sert a expliquer, synthetiser, interroger et orchestrer.
- Les predictions doivent venir de modeles statistiques, ML/deep learning, simulation ou regles explicites.
- Chaque prediction expose au minimum : probabilite ou score, confiance, principales features, date/patch, limites connues.
- Toute evaluation utilise des splits temporels pour eviter la fuite de donnees.
- Ne pas annoncer "prediction exacte". Utiliser des scores descriptifs, des probabilites calibrees et des scenarios.

## Garde-fous Desktop / Riot / Privacy (jamais violes, meme si demande)

- Le desktop ne peut appeler que des endpoints loopback read-only definis a la compilation ; aucun endpoint LCU arbitraire ne vient du webview.
- Le mot de passe lockfile LCU ne quitte jamais Rust, et aucun identifiant joueur du Live Client n'entre dans le cache local.
- Le cache local ne contient aucun PUUID, Riot ID ou summoner name ; les partenaires recurrents sont pseudonymises par empreinte SHA-256 salee propre a l'installation.
- Le calage overlay lit uniquement la geometrie de la fenetre `RiotWindowClass` via l'API Windows ; aucun acces memoire processus, hook, injection, OCR ou automatisation d'input.
- Le plein ecran exclusif ne peut pas etre supporte proprement : l'overlay reste masque et invite au mode Sans bordure, jamais un contournement interdit.
- Les suggestions ARAM locales sont descriptives, exigent un echantillon minimum et n'inventent jamais d'ordre d'achat.
- Le corpus ARAM global est un corpus Match-V5 observe (files officielles 450 et 2400), jamais une enumeration exhaustive ; il est genere hors de ce repo et embarque comme bundle statique.
- Ne jamais calculer, stocker ou afficher de win rate d'augment. `OP/S/A/B/C/D` pour une carte signifie uniquement une affinite mecanique explicable avec le kit du champion.

## Standard developpement

- TypeScript strict pour le frontend desktop, Rust pour le natif Tauri.
- Aucun secret en dur dans le code ou les docs.
- Ajouter des tests pour tout comportement non trivial.
- Ressources Data Dragon embarquees : version explicite et provenance dans `apps/desktop/src-tauri/resources/manifest.json`.
- Les versions desktop de `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml` et `apps/desktop/src-tauri/tauri.conf.json` restent synchronisees.
- La cle privee Tauri et son mot de passe ne sont jamais ajoutes au repository, aux logs ou au binaire ; seule la cle publique est compilee.
- Une release desktop utilise un tag `desktop-v<version>`, des artefacts updater signes et le workflow GitHub `desktop-release`. Le canal beta (prerelease) est servi via le tag mobile `desktop-latest`.
- Mettre a jour les docs quand une decision d'architecture ou de produit change.
- Garder les changements scopes. Ne pas refactorer sans raison liee a la tache.

## Definition of Done

Une tache est terminee seulement si :

- le comportement demande est implemente ou le document demande est cree ;
- les tests/verifications pertinentes ont ete executes ou l'impossibilite est expliquee ;
- les docs impactees sont mises a jour ;
- les risques restants sont notes ;
- aucun garde-fou Riot/privacy/securite n'est casse.
