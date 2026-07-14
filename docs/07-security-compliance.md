# Security Compliance

## Position

Le produit doit etre defensable vis-a-vis de Riot, des clubs, des joueurs et des utilisateurs. Il doit rester un outil d'analyse et d'aide a la decision.

## Riot boundaries

Points revalides le 2026-07-14 :

- La League Client API est locale mais Riot indique qu'elle n'est pas officiellement supportee pour les applications tierces.
- Riot demande que les projets utilisant Riot API/League Client endpoints soient declares dans le Developer Portal.
- La Game Client API/Live Client Data API est locale et accessible pendant une game.
- Les politiques Riot peuvent changer et doivent etre revalidees.
- Les assets champions officiels proviennent de Data Dragon et restent versionnes par patch.
- Le disclaimer Riot requis doit rester visible dans le produit utilisant ces assets.
- L'identite Houma.gg peut reprendre des reperes de lisibilite LoL, mais ne doit pas imiter le client Riot au point de creer une confusion de produit ou d'endossement.
- Un overlay approuve peut presenter des donnees statiques disponibles avant la partie. Une aide live ne doit pas reveler d'information auparavant inconnue ni dicter une decision unique.
- Le companion ARAM limite donc son analyse live aux informations deja visibles dans Live Client Data et presente trois choix expliques. Il n'automatise aucune action.
- Les tiers d'augment Houma sont une affinite de kit statique, jamais un win rate d'augment ou d'objet Arena/ARAM Mayhem.

Sources :

- https://developer.riotgames.com/docs/lol
- https://developer.riotgames.com/policies/general
- https://support-developer.riotgames.com/hc/en-us/articles/22698917218323-API-Terms-and-Conditions

## Interdictions produit

- Gameplay automation.
- Input automation.
- Scripting.
- Overlay donnant un avantage interdit.
- Extraction de donnees cachees ou non autorisees.
- Modification du client ou de ses communications.
- Contournement d'anti-cheat ou de protections de confidentialite.
- Publication de donnees sensibles de joueurs.

## Donnees sensibles

Donnees sensibles dans ce projet :

- comptes secondaires de joueurs ;
- notes de staff ;
- scrim data ;
- hypotheses de preparation ;
- modeles de scouting ;
- exports strategiques.

Exigences :

- chiffrement au repos pour production ;
- chiffrement en transit ;
- RBAC par organisation ;
- audit trail ;
- retention policy ;
- export controle ;
- suppression sur demande si applicable.

## Privacy account linking

Le linking de comptes doit etre :

- manuel ou base sur sources autorisees ;
- prive a l'organisation ;
- source ;
- confidence-score ;
- contestable ;
- auditable.

Il ne doit pas devenir un outil de deanonymisation publique.

### Identites Desktop ARAM

- le PUUID du compte actif et ceux des participants restent dans la couche Rust le temps du traitement ;
- le cache SQLite ne conserve aucun PUUID, Riot ID, nom ou tag de participant ;
- le suivi des partenaires recurrents utilise une empreinte SHA-256 avec un sel aleatoire local non exporte ;
- les noms affiches apres une synchronisation LCU sont ephemeres et remplacables par un libelle prive hors ligne ;
- les icones de profil des partenaires frequents sont limitees aux cinq premiers, bornees a 512 Ko et ne sont pas persistees ;
- la presence dans la liste d'amis est lue localement et ne constitue pas une preuve d'identite publique.
- les snapshots live transmis au webview ne contiennent que champion, equipe relative, niveau, KDA et identifiants d'objets ;
- le moteur de plans ne recoit aucun Riot ID, summoner name ou PUUID ;
- les preferences de style locales ne contiennent que le champion, le style et la date de mise a jour.

## Secrets

Interdit :

- cle Riot dans frontend web ;
- cle Riot hardcodee dans desktop ;
- tokens dans git ;
- logs contenant secrets.

Utiliser :

- variables d'environnement ;
- secrets manager ;
- rotation ;
- scopes minimaux.

Pour Match-V5, `RIOT_API_KEY` est lue uniquement par `services/ingest` et envoyee dans `X-Riot-Token`. Les bodies d'erreur Riot ne sont ni persistes comme erreurs ni recopies dans les logs. Les payloads bruts contenant des PUUID restent dans `riot_match_private`, sans grant au role API.

### Identite Locale

Keycloak `26.7.0` est disponible uniquement pour le developpement sur `127.0.0.1:8180`. Le client web est public, impose Authorization Code avec PKCE S256 et n'active ni implicit flow ni Direct Access Grant. L'audience API est ajoutee au jeton d'acces, pas au jeton d'identite.

Le realm versionne ne contient aucun mot de passe : la valeur est injectee depuis `.env`. `start-dev`, HTTP et le stockage local Keycloak sont interdits en production. La cible production devra utiliser HTTPS, une politique MFA adaptee, rotation/revocation, sauvegardes et observabilite.

## Isolation Base De Donnees

- role migration separe du role runtime ;
- aucun acces public aux schemas applicatifs ;
- RLS activee et forcee sur toutes les tables tenant ;
- contexte organisationnel applique dans une transaction ;
- audit accessible en lecture/creation mais non modifiable par le role runtime ;
- aucune route metier avant verification OIDC/JWT.

## Revue avant release

Checklist :

- policies Riot revalidees ;
- endpoint usage documente ;
- donnees sensibles classees ;
- permissions testees ;
- logs verifies ;
- risques agents verifies ;
- model cards disponibles ;
- mentions legales et disclaimers a jour.
