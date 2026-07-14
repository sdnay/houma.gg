# Delivery Standards

## Philosophie

Le projet est construit comme un produit professionnel. On peut livrer par increments, mais chaque increment doit etre propre, testable, documente et extensible.

## Engineering

- TypeScript strict pour les surfaces applicatives.
- Python type autant que possible pour ML/data.
- Schemas partages pour contrats API.
- Migrations versionnees.
- Tests unitaires pour logique pure.
- Tests d'integration pour API, ingestion et permissions.
- Tests e2e pour flows critiques.
- Lint, format et typecheck dans CI.
- Observabilite integree tot.

## Frontend

- Interface dense, lisible, orientee travail.
- Pas de landing page marketing comme experience principale.
- Design system coherent.
- Etats loading/error/empty bien geres.
- Tables, filtres, comparaisons et timelines ergonomiques.
- Accessibilite clavier et contraste.

## Data

- Pipelines idempotents.
- Manifests de datasets.
- Quality checks.
- Backfills controles.
- Separation raw/normalized/features.
- Donnees manuelles marquees comme telles.

## ML

- Baseline avant modele complexe.
- Split temporel obligatoire.
- Evaluation reproductible.
- Model card obligatoire avant production.
- Monitoring drift et calibration.
- Possibilite de rollback modele.

## Agents IA

- Prompts versionnes si utilises en production.
- Sorties structurees.
- Sources citees dans les reponses critiques.
- Pas de chaines opaques non testables pour decisions importantes.
- Fallback quand modeles/data indisponibles.

## Documentation

Mettre a jour les docs dans la meme PR/changement quand :

- un module est ajoute ;
- une decision d'architecture est prise ;
- une source de data est ajoutee ;
- un modele ML change de statut ;
- une contrainte Riot/privacy change ;
- un agent gagne une nouvelle responsabilite.

## Pull Request attendue

Chaque PR future devrait contenir :

- probleme resolu ;
- solution ;
- screenshots si UI ;
- tests executes ;
- migrations ;
- impacts data/ML ;
- impacts security/privacy ;
- docs mises a jour.
