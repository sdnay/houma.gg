# Web UI Foundation

## Objectif

La premiere surface programmee est la Draft Room de la plateforme pro. Elle sert de base au workflow temps reel, aux scenarios, a Fearless Draft et aux recommandations de plans.

## Stack

- React 19.
- Vite.
- React Router en mode declaratif.
- TypeScript strict.
- CSS natif avec tokens centralises.
- Lucide React pour les icones fonctionnelles.
- SWR pour les lectures HTTP dedupliquees et resilientes.
- Vitest pour les tests unitaires.

## Structure

```text
apps/web/src/
  api/                    # clients HTTP valides et hooks SWR
  components/             # shell et composants globaux
  data/                   # donnees de demonstration remplaceables par API
  features/champions/     # catalogue champions officiel
  features/data/          # exploration Match-V5 tenant
  features/draft/         # composants de la Draft Room
  App.tsx                 # composition et etat de page
packages/domain/src/
  draft.ts                # contrats et logique pure de draft
```

## Design system initial

- Fond principal: gris neutre tres clair.
- Navigation: charbon.
- Blue side: cobalt `#2459e8`.
- Red side: corail `#ee4d55`.
- Confiance positive: vert `#159447`.
- Avertissement: orange `#dc7a05`.
- Rayons: 4 a 6 pixels.
- Conteneurs: rails, listes, tables et panneaux sans cartes imbriquees.
- Typographie: sans serif compacte, chiffres en monospace.

## Composants fondateurs

- `Sidebar`: navigation et contexte organisationnel.
- `TopBar`: organisation, adversaire, patch et format.
- `DraftBoard`: picks, bans, side et tour actif.
- `RecommendationPlans`: Top 3, probabilite, confiance, condition de victoire et risque.
- `IntelligencePanel`: prediction de prochaine action, facteurs et preuves.

## Etats deja couverts

- mode Live draft, Scenario ou Fearless ;
- plan selectionne ;
- simulation en cours et resultat rafraichi ;
- onglet Intelligence ou Chat ;
- navigation reduite ;
- adaptation desktop, tablette et mobile.
- disponibilite de l'API visible dans la barre de contexte.
- routes `/draft` et `/champions` avec navigation active ;
- catalogue de 173 champions, recherche et filtres de classe ;
- chargement paresseux de la route Champions et des portraits hors premier viewport.
- route `/data` paresseuse avec filtres, compositions, timeline et qualite Match-V5 tenant ;

## Limites de cet increment

- Les donnees sont des fixtures typees, pas encore une API.
- Les portraits champions officiels Data Dragon `16.13.1` sont integres localement avec mapping et fallback.
- Le premier contrat HTTP reel couvre `/health/ready`; les donnees de draft restent a raccorder.
- Le client reference authentifie est pret pour OIDC. Sans session, la page Champions lit le catalogue Riot versionne livre avec le web ; aucun faux token n'est utilise.
- La simulation demontre le flux UI mais ne consomme pas encore un modele ML.

## Reference visuelle

Le concept source est conserve dans `docs/design/draft-room-concept.png`. Il fixe la densite, la structure, les couleurs et la hierarchie de ce premier ecran.

## Verification De Fidelite

Comparaison effectuee au viewport 1536 x 1024 :

- shell et navigation alignes sur le concept ;
- palette charbon, blanc, cobalt, corail et vert respectee ;
- structure picks, tour actif et bans respectee ;
- trois plans, hierarchie des donnees et etat selectionne respectes ;
- panneau prediction, facteurs et preuves respecte.

Les portraits champions utilisent les assets carres officiels Data Dragon, y compris dans les picks, predictions, plans et bans.

Les 173 portraits `16.13.1` et le catalogue `en_US` sont livres sous `public/assets/ddragon/16.13.1/`. `manifest.json` conserve taille et SHA-256 de chaque fichier. La commande reproductible est :

```bash
pnpm data:sync:web-assets -- --version 16.13.1 --locale en_US
```

Verification responsive supplementaire effectuee a 390 x 844 CSS : aucun debordement horizontal, indicateur API visible, navigation mobile stable et console navigateur sans avertissement.

La page Champions a ete verifiee a 1440 x 900 et 390 x 844 : deux colonnes mobiles stables, 173 entrees, portraits 128 x 128 charges, recherche et filtres fonctionnels, navigation aller/retour Draft Room et console propre.
