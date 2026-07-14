# Sessions De Draft

## Objectif

Les sessions de draft sont la source transactionnelle de la War Room. Elles enregistrent une draft saisie par un membre autorise, avec ordre explicite, isolation par organisation, revision concurrente et audit.

Elles ne produisent encore aucune prediction. Les panneaux de recommandation existants dans le frontend restent des donnees de demonstration tant qu'un modele statistique versionne n'est pas branche.

## Invariants

- Une session appartient a exactement une organisation et est protegee par RLS forcee.
- Une action appartient a la meme organisation que sa session via une foreign key composite.
- L'ordre standard contient 20 tours : 10 bans et 10 picks.
- Une action doit correspondre au prochain tour attendu.
- Un champion ne peut etre actif qu'une fois dans une session.
- Une correction annule uniquement la derniere action active et conserve sa trace.
- Une session terminee ou archivee est verrouillee.
- La completion exige 20 actions actives.
- Les transitions suivent `setup -> in_progress -> completed -> archived`; aucune reouverture n'est autorisee.
- Chaque commande compare `expectedRevision` a la revision courante sous verrou PostgreSQL.
- Chaque mutation et son evenement d'audit sont commits dans la meme transaction.

## Semantique De L'ordre

Une session manuelle porte `source: manual` et `pickOrderAvailable: true`, car l'utilisateur saisit chaque action dans l'ordre.

Un dataset derive de Match-V5 conserve `pickOrderAvailable: false`. Match-V5 fournit une composition et les bans, mais pas l'ordre reel des picks. Le produit ne doit jamais reconstruire cet ordre sans une source autorisee qui l'observe.

## API

- `GET /v1/organizations/:organizationId/draft-sessions`
- `POST /v1/organizations/:organizationId/draft-sessions`
- `GET /v1/organizations/:organizationId/draft-sessions/:draftSessionId`
- `POST /v1/organizations/:organizationId/draft-sessions/:draftSessionId/actions`
- `POST /v1/organizations/:organizationId/draft-sessions/:draftSessionId/actions/revert-last`
- `PATCH /v1/organizations/:organizationId/draft-sessions/:draftSessionId/status`

Les lectures exigent `draft:read`. Les mutations exigent `draft:manage`. L'identite vient exclusivement du bearer token verifie et le role du membership PostgreSQL.

## Integration Web

Le client type vit dans `apps/web/src/api/draftSessions.ts`. La Draft Room permet la selection et la creation de sessions, la saisie du prochain tour standard, l'annulation de la derniere action, la completion et l'archivage. Les commandes sont disponibles uniquement avec une session OIDC et un tenant configures. Les etats chargement, vide, erreur, demonstration et revision obsolete sont explicites.
