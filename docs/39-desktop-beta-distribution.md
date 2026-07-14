# Distribution Beta Desktop

## Contrat

Houma.gg desktop est livre comme installateur Windows NSIS `.exe`. La version beta initiale
est `1.0.0-beta.1`. Les trois sources de version doivent rester identiques :

- `package.json` et `apps/desktop/package.json` ;
- `apps/desktop/src-tauri/Cargo.toml` ;
- `apps/desktop/src-tauri/tauri.conf.json`.

Le tag GitHub correspondant est `desktop-v1.0.0-beta.1`. Le workflow refuse de publier si le
tag et `tauri.conf.json` divergent.

## Signature

Tauri Updater utilise une paire minisign dediee :

- la cle publique est integree a `tauri.conf.json` ;
- la cle privee reste hors du repository ;
- GitHub Actions la recoit par `TAURI_SIGNING_PRIVATE_KEY` ;
- son mot de passe arrive par `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` ;
- aucun secret de signature ne doit apparaitre dans un log ou un artefact.

`createUpdaterArtifacts = true` produit l'installateur et son fichier `.sig`. Le manifeste
`latest.json` est publie dans la release GitHub et pointe vers l'artefact NSIS signe.

## Workflows

`.github/workflows/quality.yml` verifie sur chaque changement :

- lint, TypeScript, tests React et Playwright desktop ;
- formatage et compilation Rust Windows ;
- API, migrations et schemas du corpus ARAM ;
- lint, mypy et tests Python d'ingestion.

`.github/workflows/desktop-release.yml` est declenche par un tag `desktop-v*` ou manuellement
avec un tag existant. Il produit une prerelease GitHub, l'installateur `.exe`, sa signature et
`latest.json`. Les actions tierces sont epinglees par SHA.

## Mise A Jour

Le plugin Tauri interroge uniquement :

`https://github.com/sdnay/houma.gg/releases/latest/download/latest.json`

L'application compare les versions, affiche les notes disponibles, telecharge puis installe en
mode Windows `passive`. Une signature absente ou invalide bloque l'installation. L'application
ne telecharge jamais une mise a jour depuis une URL fournie par la WebView.

## Publication

Avant un tag :

1. executer la suite locale complete et le build Release ;
2. verifier que la cle publique configuree correspond a la cle privee de release ;
3. confirmer qu'aucun `.env`, payload Riot, cache SQLite ou secret n'est suivi par Git ;
4. synchroniser les versions et documenter les changements ;
5. pousser le commit puis le tag `desktop-v<version>`.

Une prerelease defectueuse reste conservee pour audit mais n'est plus la release `latest`. La
correction utilise une nouvelle version ; une version deja publiee n'est jamais remplacee en
silence.
