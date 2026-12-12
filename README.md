# ☢ NukeStrat

Jeu de stratégie dans le navigateur : conquête de territoire en temps réel, ressources, alliances et guerre nucléaire.
Simple à prendre en main (on clique pour s'étendre), avec de la profondeur (économie à plusieurs sources de revenus, commerce maritime, marché mondial, dissuasion, abris antiatomiques, batteries côtières, hiver nucléaire).

La carte est en 3D (Three.js) : relief, forêts, eau animée, bâtiments et navires modélisés, missiles en arc, champignon atomique. L'interface est en React.

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # vérification des types + build de production dans dist/
npm run sim        # simulation sans affichage (IA contre IA) pour équilibrer
npx tsx scripts/headless-sim.ts 600 42 archipelago large 12   # durée (s), graine, carte (continents | mixed | archipelago), taille (small | medium | large | huge), bots
```

Le menu propose trois types de carte (continents, continent et îles, archipel), quatre tailles (de 320×200 à 800×500 tuiles), le nombre d'adversaires, la difficulté, la couleur et la graine, avec un aperçu de la carte qui sera jouée.

## Règles

- **Expansion** : clic gauche sur une terre neutre ou sur un voisin pour l'attaquer avec le pourcentage de troupes choisi. Les troupes envoyées ne défendent plus votre territoire. Deux offensives opposées s'annulent.
- **Troupes** : se régénèrent plus vite quand vous êtes loin du maximum. Le maximum dépend du territoire sain, des villes et des abris.
- **Ressources** :
  - 💰 crédits : territoire, villes, puits de pétrole, cargos des ports, ventes au marché, butin des nations éliminées ;
  - ⚙️ métal : mines sur les gisements gris ;
  - ☢️ uranium : gisements verts, rares, à disputer. Il est indispensable aux bombes.
- **Bâtiments** : ville, mine, puits de pétrole, port, bastion (défense), batterie côtière, défense antimissile, abri antiatomique, silo nucléaire.
- **Puits de pétrole** : à poser sur un gisement de pétrole (taches sombres) ; il rapporte des crédits en continu.
- **Port** : sur la côte d'une mer assez grande. Il envoie régulièrement un cargo vers un autre port ; à l'arrivée, les deux ports sont payés, d'autant plus que la route est longue, et davantage entre alliés. Une batterie côtière ennemie peut couler un cargo et empocher une partie de sa cargaison.
- **Marché mondial** (`M`) : achat et vente de métal et d'uranium. Le cours glisse avec les échanges de tout le monde (les IA commercent aussi) puis revient vers son prix de base. Taxe de 25 %, réduite à 10 % avec un port.
- **Butin** : éliminer une nation rapporte la moitié de ses réserves.
- **Silo nucléaire** : lance les bombes. Sa trappe montre son état : chantier, missile prêt (margelle rayée), trappe fumante juste après un tir, puis anneau de rechargement.
- **Bombes** (silo requis) : Bombe A (rayon 9), Bombe H (rayon 20). Elles rasent les bâtiments, tuent des troupes et irradient la zone. Les défenses antimissiles peuvent les intercepter en vol.
- **Abri antiatomique** : dans son rayon (10), le territoire résiste aux explosions et la population perd deux fois moins de troupes. Il ne tombe que sous une frappe très proche, ajoute +500 troupes max et atténue l'hiver nucléaire.
- **Batterie côtière** : à 3 cases de la mer au plus. Elle canonne toutes les 2 s le navire non allié le plus proche à portée (16) et peut le couler.
- **Alliances** : clic droit sur une nation → « Proposer une alliance ». Les demandes reçues s'acceptent ou se refusent dans le panneau Diplomatie (30 s pour répondre). Une alliance dure 5 min, se prolonge dans la dernière minute, et on ne peut ni attaquer ni bombarder un allié. Deux alliés au plus. Rompre une alliance (ou bombarder un allié) fait de vous un traître pendant 2 min : les IA s'en souviennent.
- **Débarquements** : cliquer une côte sans frontière terrestre avec vous envoie une flotte (50 soldats au moins, 3 flottes en mer au plus). Les navires sont lents et visibles. Débarquer coûte plus cher qu'attaquer par la terre ; une bombe ou une batterie côtière peuvent couler une flotte.
- **Hiver nucléaire** : chaque explosion réduit la croissance et les revenus de tous. Les nations protégées par des abris en souffrent moins.
- **Victoire** : être la dernière nation en vie. Quand il n'en reste que deux, les alliances sont dissoutes (duel final).

## Contrôles

| Action | Contrôle |
| --- | --- |
| Attaquer / s'étendre / débarquer | clic gauche |
| Menu d'actions (construire, bombarder, alliance) | clic droit |
| Déplacer | glisser, pavé tactile à deux doigts (geste horizontal) |
| Tourner et incliner la caméra | clic droit + glisser, `Alt` + glisser, `Q` / `E` ou `←` / `→` ; `N` remet le nord en haut (comme la boussole) |
| Zoomer | molette, pincement au pavé tactile, `+` / `-`, boutons en bas à droite |
| Constructions | `1`…`9` |
| Bombes | `A` (A), `Z` (H) |
| Ratio de troupes | curseur, `↑` / `↓` |
| Marché / aide | `M` / `H` ou `?` |
| Pause / vitesse | `P`, boutons 1× 2× 4× |
| Centrer sur soi / vue d'ensemble | `Espace` / `F` ou `0` |
| Annuler l'action en cours, sinon menu pause | `Échap` |

## Architecture

- `src/game/` : simulation déterministe à 10 ticks/s, avec un générateur aléatoire à graine (prête pour un futur multijoueur en lockstep).
  - `map.ts` : génération procédurale (continents par bruit et seuil, îles par blobs espacés) ;
  - `game.ts` : territoire, attaques, économie (pétrole, cargos, marché), nucléaire, batteries côtières, alliances, flottes ;
  - `ai.ts` : les nations IA (expansion, débarquements, diplomatie, puits, ports, marché).
- `src/render/` : moteur Three.js impératif (pas de React Three Fiber). Repère : X = x de tuile, Z = y de tuile, Y vers le haut, 1 unité = 1 tuile, mer à Y = 0.
  - `api.ts` : contrat entre l'interface et le rendu (`RendererApi`, `SceneCtx`) ;
  - `renderer.ts` : scène, lumières, ciel, eau ; `camera.ts` : caméra orbitale, cadrage, picking ; `terrain.ts` et `shaders.ts` : relief et matériaux ; `territory.ts` : texture des nations, frontières, radiation ; `trees.ts` : forêts instanciées ; `labels.ts` : noms des nations ;
  - `entities.ts`, `models.ts` : bâtiments, navires, cargos, missiles ; `effects.ts`, `ent-mushroom.ts`, `ent-particles.ts` : explosions, champignon atomique, fumées ;
  - `icons.ts` : icônes vectorielles du HUD ; `palette.ts` : couleurs ; `preview.ts` : aperçu de carte du menu.
- `src/ui/` : interface React 19. `controller.ts` (boucle de jeu, entrées, lien avec le rendu), `store.ts` et `snapshot.ts` (état du HUD publié depuis la simulation, lu par `useSyncExternalStore`), `Menu.tsx`, `GameView.tsx`, `hud/` (panneaux), `help.tsx`, `options.ts` (options de partie et paramètres d'URL).
- `src/main.tsx` : démarrage. `?auto=1&seed=42&map=archipelago&size=medium&bots=9&diff=normal` lance sans menu ; `ff=1500&ai=1&focus=1` avance la partie pour tester ou capturer.
- `scripts/headless-sim.ts` : partie entre IA sans affichage, pour tester et équilibrer.

## Pistes pour la suite

Multijoueur (serveur WebSocket et lockstep), marine de guerre, dons de ressources entre alliés, sons, minimap.
