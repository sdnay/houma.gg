# Desktop ARAM Visual System

## Intention

Houma.gg doit ressembler a un outil tactique premium lie a l'univers competitif de League sans copier le client Riot. La surface reste dense, lisible et calme. Cyan, or et magenta signalent des fonctions differentes au lieu de teinter toute l'application d'une seule couleur.

## Identite

Le symbole Houma.gg est un blason losange original compose de lames angulaires en forme de H, d'un noyau magenta, d'un corps cyan et d'un filet or. Il ne reprend aucun logo Riot ou League.

Source et exports :

- `apps/desktop/design/houma-app-icon-source-v1.png` ;
- `apps/desktop/src-tauri/icons/` pour Windows, macOS et cibles mobiles ;
- `apps/web/public/assets/houma/houma-mark.png` pour les webviews.

Prompt source versionne :

```text
Original angular diamond tactical crest for Houma.gg, interlocking H-shaped blades,
central magenta spark, near-black enamel, cyan metal, restrained gold edge,
high-contrast premium esports utility icon, centered, no text, no Riot or League logo.
```

## Hierarchie Visuelle

- cyan : connexion, information active et premier plan contextuel ;
- or : score, MVP, impact et preuve historique ;
- magenta : augment prismatique, affinite S et plan burst ;
- vert : victoire et etat sain ;
- rouge : defaite, danger ou tier D ;
- gris : information secondaire et etat non evalue.

Les animations sont limitees aux evenements importants : trace MVP, pulsation prismatique, rotation de synchronisation et accent de premier plan. `prefers-reduced-motion` les desactive.

## Placement Overlay

L'overlay reste externe, transparent, toujours au-dessus et click-through en partie :

- compte/champion en haut a gauche ;
- compositions en haut au centre ;
- augments et affinites sur le bord droit ;
- trois plans contextuels sur le bord inferieur gauche ;
- centre, minimap et commandes du jeu laisses libres.

Rust cale la WebView sur le rectangle client de la fenetre League. Une scene logique
1920x1080 est ensuite mise a l'echelle avec la plus petite dimension disponible. Les panneaux
de bord suivent les limites effectives ; les trois badges sous les cartes restent centres a
`50% - 350`, `50%` et `50% + 350` pixels logiques. Le placement reste donc stable en 720p,
1080p, 1440p, 16:10 et ultrawide sans lire la memoire du jeu.

L'apercu hors partie est interactif seulement pour reduire ou fermer la fenetre. Le mode live ne capture ni focus ni curseur.

## Concepts Generes

- `apps/desktop/design/houma-overlay-concept-v1.png` ;
- `apps/desktop/design/houma-dashboard-concept-v1.png` ;
- `apps/desktop/design/houma-app-icon-source-v1.png`.

Ces images sont des references internes originales. Les portraits, objets et icones d'augment rendus dans le produit viennent des assets Riot locaux/versionnes, pas de l'image generee.

## QA

La QA Playwright couvre :

- fermeture et reouverture d'une partie ;
- conservation du header et du panneau d'information pendant le scroll ;
- affichage d'une affinite champion `OP/S/A/B/C/D` ;
- trois plans live et changement d'intention ;
- overlay peuple et overlay vide sans fabrication ;
- absence d'overflow horizontal et erreurs console.
