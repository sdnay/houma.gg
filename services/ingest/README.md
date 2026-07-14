# Riot Data Ingest

Service Python responsable des registres et pipelines Riot reproductibles. Il synchronise le registre officiel complet des versions, puis une version Data Dragon explicite, valide les catalogues, calcule les checksums, ecrit un manifeste et remplace atomiquement le snapshot PostgreSQL de la version et de la locale.

```bash
pnpm data:sync:ddragon -- --version 16.13.1 --locale en_US
```

Le pipeline n'utilise aucune cle Riot pour Data Dragon. `INGEST_DATABASE_URL` doit cibler le role limite `lol_ingest`.

Le processus serveur permanent orchestre les travaux sans intervention du staff :

```bash
pnpm platform:automation:watch
```

Le cycle automatise aussi la resolution Account-V1, puis une decouverte Match-V5 limitee par compte verifie. Par defaut, cinq comptes sont examines par cycle, vingt IDs au plus sont demandes sur trente jours et chaque curseur est reprogramme apres six heures. Les IDs nouveaux rejoignent la file tenant existante ; le staff ne configure ni source ni job.

Il execute onze cycles independants pour Data Dragon, son registre de patches, la decouverte et les rosters de clubs, la resolution des Riot IDs verifies, les demandes Match-V5 autorisees et les baselines Meta. Les credentials Riot et fournisseur esports restent optionnels et strictement serveur.
