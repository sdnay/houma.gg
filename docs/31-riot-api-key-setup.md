# Configuration De La Cle Riot API

## Priorite Immediate

L'ingestion Match-V5 reelle reste bloquee tant que `RIOT_API_KEY` n'est pas configuree. Cette cle est strictement serveur : elle ne doit jamais etre placee dans une variable `VITE_*`, dans le frontend, dans Git ou dans une application desktop distribuee.

## Recuperer Une Cle De Developpement

1. Ouvrir https://developer.riotgames.com/ et choisir `SIGN IN`.
2. Se connecter avec son propre compte Riot Games et accepter les conditions du Developer Portal.
3. Ouvrir le tableau de bord. Riot genere automatiquement une `Development API Key` commencant par `RGAPI-`.
4. Utiliser `Regenerate API Key` si la cle affichee a expire.

Une cle de developpement expire toutes les 24 heures. Elle convient au developpement local et aux premiers appels reels, mais pas a une application publique.

## Installer La Cle Localement

Ouvrir le fichier `.env` a la racine du projet et completer uniquement cette ligne :

```dotenv
RIOT_API_KEY=RGAPI-replace-with-your-key
```

Le fichier `.env` est ignore par Git. La cle ne doit pas etre collee dans un chat, une capture d'ecran, un ticket ou une commande qui resterait dans l'historique du terminal.

Verifier ensuite la cle sans l'afficher :

```bash
pnpm riot:key:verify
```

Le succes produit l'evenement JSON `riot_api_key_verified`. Un code `401` ou `403` signifie generalement que la cle est absente, invalide ou expiree.

Les processus API et ingestion deja demarres doivent etre redemarres apres modification de `.env`.

## Passage Personnel Puis Production

Pour un usage personnel durable, enregistrer le produit dans le Developer Portal et demander une `Personal API Key`. Avant toute ouverture au public, demander une `Production API Key` pour ce produit precis. Riot demande notamment un produit fonctionnel, une description exacte, un site accessible et des pages de conditions d'utilisation et de confidentialite.

Sources officielles :

- https://developer.riotgames.com/docs/portal
- https://developer.riotgames.com/docs/lol
- https://developer.riotgames.com/policies/general
- https://support-developer.riotgames.com/hc/en-us/articles/22698431229203-Developer-Portal-Overview
