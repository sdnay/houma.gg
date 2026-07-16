#!/usr/bin/env pwsh
# Houma.gg - Nettoyage repo desktop-only (retrait B2B + tout le code serveur).
# A lancer depuis la racine du repo, sur Windows / PowerShell, apres avoir
# recupere les changements desktop-only prepares.
# Reversible : tout reste dans l'historique git (git checkout main; git branch -D ...).
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
Write-Host "== Repo :" (git rev-parse --show-toplevel)

# Branche de travail (idempotent : bascule dessus si elle existe deja)
if (git rev-parse --verify --quiet "refs/heads/desktop-only-cleanup") {
  git checkout desktop-only-cleanup
} else {
  git checkout -b desktop-only-cleanup
}

# 1) Assets runtime -> desktop autonome (deplacement suivi par git)
# Idempotent : ne deplace que si la source existe encore dans apps/web.
New-Item -ItemType Directory -Force -Path "apps/desktop/public/assets" | Out-Null
foreach ($asset in @("ddragon", "houma")) {
  $src = "apps/web/public/assets/$asset"
  $dst = "apps/desktop/public/assets/$asset"
  if ((Test-Path $src) -and -not (Test-Path $dst)) {
    git mv $src $dst
  }
}

# 2) Retrait B2B + tout le serveur (ignore ce qui a deja ete retire ;
# -f car ces chemins peuvent porter des changements deja indexes).
foreach ($dir in @("apps/web", "services", "packages", "infra")) {
  if (Test-Path $dir) {
    git rm -r -f --quiet $dir
  }
}

# 3) Retrait des docs B2B / serveur (docs desktop conservees : 08, 09, 27, 37, 38, 39)
$docs = @(
  "00-product-charter","01-product-requirements","02-domain-lol-intelligence",
  "03-data-governance-and-sources","04-ml-research-program","05-agent-system",
  "06-system-architecture","07-security-compliance","10-open-questions",
  "11-web-ui-foundation","12-development-roadmap","13-api-data-foundation",
  "14-riot-static-ingestion","15-riot-match-ingestion","16-draft-dataset",
  "17-draft-sessions","18-web-authentication","19-statistical-baselines",
  "20-model-evaluation","21-draft-intelligence","22-full-fearless-series",
  "23-draft-outcome-model","24-draft-search-series-gameplans","25-advanced-ml-experiments",
  "26-specialized-agent-reports","28-operational-readiness","29-tenant-data-operations",
  "30-match-data-explorer","31-riot-api-key-setup","32-club-first-automation",
  "33-matchday-intelligence","34-open-esports-data","35-win-scenario-intelligence",
  "36-public-pro-account-registry"
)
foreach ($d in $docs) { if (Test-Path "docs/$d.md") { git rm --quiet "docs/$d.md" } }

# 4) Regenerer le lockfile + stager toutes les modifications preparees
pnpm install
git add -A

Write-Host ""
Write-Host "== A relire avant de committer =="
git status --short
Write-Host ""
Write-Host "Ensuite (valider le Rust + le front, puis publier) :"
Write-Host "  cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml"
Write-Host "  cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml"
Write-Host "  pnpm --filter @houma/desktop lint; pnpm --filter @houma/desktop typecheck; pnpm --filter @houma/desktop test"
Write-Host "  git add -A"
Write-Host "  git commit -m 'feat(desktop): repo desktop-only, overlay+builds+augments, updater beta'"
Write-Host "  git push -u origin desktop-only-cleanup"
Write-Host ""
Write-Host "Annuler : git checkout main; git branch -D desktop-only-cleanup"
