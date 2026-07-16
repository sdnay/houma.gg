# Houma.gg - Companion Desktop ARAM

Houma.gg est un companion desktop **personnel** et **en lecture seule** pour l'ARAM de League of Legends (Tauri 2 + Rust + React). Il lit le client League en local et affiche un profil ARAM, un historique, un overlay adaptatif en jeu, des recommandations de build et un guide d'affinite d'augments, sans jamais modifier le jeu.

> Houma.gg is not endorsed by Riot Games and does not reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties.

## Perimetre

- ARAM uniquement (pas de Faille, pas de SoloQ, aucune surface B2B).
- Lecture seule : aucune injection, aucun hook, aucune automatisation d'input, aucun OCR.
- Vie privee par defaut : aucun identifiant joueur ne quitte la machine ; partenaires recurrents pseudonymises localement.

## Structure

- `apps/desktop` - l'application Tauri (frontend React dans `src/`, natif Rust dans `src-tauri/`).
- `docs/` - documentation desktop (voir `docs/INDEX.md`).

## Developpement (Windows)

Prerequis : Rust stable (rustup), Microsoft C++ Build Tools, Windows SDK, WebView2 Runtime, Node 22, pnpm 9.15.9.

```text
pnpm install
pnpm dev:desktop        # frontend en dev
pnpm desktop:dev        # app native Tauri en dev
pnpm desktop:build      # build Release signable
```

Verifications :

```text
pnpm --filter @houma/desktop lint
pnpm --filter @houma/desktop typecheck
pnpm --filter @houma/desktop test
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check
cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## Mises a jour signees

L'application se met a jour via l'updater Tauri. Pour publier une version :

1. Bumper la version dans les 3 fichiers synchronises : `apps/desktop/package.json`, `apps/desktop/src-tauri/Cargo.toml`, `apps/desktop/src-tauri/tauri.conf.json`.
2. Pousser un tag `desktop-v<version>`.
3. Le workflow `desktop-release` build, signe et publie l'installateur NSIS + `latest.json`, puis met a jour le tag mobile `desktop-latest` qui sert le canal beta.

Prerequis : les secrets `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` doivent etre configures dans *Settings > Secrets and variables > Actions* du repo. La cle privee n'est jamais commitee.

## Corpus ARAM global

Le desktop peut recommander un build pour tout champion a partir d'un **bundle corpus** statique embarque (`apps/desktop/src-tauri/resources/aram-corpus.json`). Ce bundle est genere par un pipeline hors de ce repo desktop-only ; en son absence (placeholder vide), l'application retombe sur l'historique personnel. Voir `docs/38-global-aram-corpus.md`.

## Garde-fous

Voir `AGENTS.md` pour les limites strictes (lecture seule, pas de win rate d'augment, overlay geometrie seule, privacy) qui priment sur toute demande.
