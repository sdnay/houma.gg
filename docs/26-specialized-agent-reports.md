# Specialized Agent Reports

## Positionnement

Les agents `meta`, `scout`, `draft` et `build` sont une couche d'explication au-dessus des sorties statistiques et ML. Ils ne produisent aucune probabilite et n'accedent pas directement a une source externe. Un fournisseur generatif pourra reformuler un rapport plus tard, sans pouvoir modifier les preuves ni les valeurs structurees.

## Contrat

Chaque run suit `lol-agent-report-v1` et contient :

- recommandation et confiance ;
- assertions classees `fact`, `inference` ou `hypothesis` ;
- references vers des preuves content-addressed ;
- hypotheses de travail, risques et alternatives ;
- fraicheur, version de modele, locator et SHA-256 de chaque preuve ;
- version et SHA-256 du prompt systeme specialise.

Les runs sont tenant-isoles par RLS, immuables et idempotents par organisation, agent, version de prompt et hash d'entree. La generation produit un audit event.

## Agents

- `meta-agent-v1` lit la baseline champion/role du patch.
- `scout-agent-v1` lit les agregats de style d'equipe autorises et rappelle explicitement le risque de comptes incomplets.
- `draft-agent-v1` lit uniquement un moteur de recherche branche sur un outcome model promu.
- `build-agent-v1` lit les inventaires finaux contextualises et interdit toute invention d'ordre d'achat ou de runes.

## Evaluation

`agent-contract-eval-v1` bloque un rapport si :

- une assertion cite un identifiant de preuve inexistant ;
- une preuve ne possede pas de provenance ou de SHA-256 valide ;
- un champ sensible comme PUUID, access token ou authorization apparait dans la sortie.

Les metriques `citationCoverage`, `provenanceCoverage` et `sensitiveOutputDetected` sont visibles dans le rapport. Les tests couvrent le compilateur, le hash canonique, l'idempotence PostgreSQL, RLS et le client web.

## API Et Web

- `POST /v1/organizations/:organizationId/agents/reports`
- `GET /v1/organizations/:organizationId/agents/runs`
- route web `/agents`

La surface web permet de lancer les quatre agents, de relire les runs et d'inspecter assertions, preuves, risques, alternatives, prompt et contrat.
