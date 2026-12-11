# ☢ NukeStrat

Jeu de stratégie dans le navigateur : conquête de territoire en temps réel, ressources, guerre nucléaire et réseau souterrain.
Simple à prendre en main (on clique pour s'étendre), avec de la profondeur (économie à trois ressources, dissuasion, bunkers, tunnels, hiver nucléaire).

## Lancer

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # vérification des types + build de production dans dist/
npm run sim        # simulation sans affichage (IA contre IA) pour équilibrer
```

## Règles

- **Expansion** : clic gauche sur une terre neutre ou sur un voisin pour l'attaquer avec le pourcentage de troupes choisi. Les troupes envoyées ne défendent plus votre territoire. Deux offensives opposées s'annulent.
- **Troupes** : se régénèrent plus vite quand vous êtes loin du maximum. Le maximum dépend du territoire sain, des villes et des bunkers.
- **Ressources** :
  - 💰 crédits : territoire et villes ;
  - ⚙️ métal : mines sur les gisements gris, mines profondes sur les filons bleus du sous-sol ;
  - ☢️ uranium : gisements verts, rares, à disputer. Il est indispensable aux bombes.
- **Surface** : ville, mine, bastion (défense), défense antimissile, silo.
- **Sous-sol** (touche `Tab`) : bunker, mine profonde, silo enterré, tunnels.
- **Bombes** (silo requis) : Bombe A (rayon 9), Bombe H (rayon 20), Anti-bunker (rayon 5, détruit les installations souterraines). Elles rasent la surface, tuent des troupes et irradient la zone. Les défenses antimissiles peuvent les intercepter en vol.
- **Bunkers** : dans leur rayon, le territoire résiste aux explosions. Ils réduisent aussi les pertes, l'hiver nucléaire et la conquête ennemie toute proche, et repèrent les tunnels ennemis.
- **Tunnels** : creusés depuis un bunker (80 cases max, même sous l'eau). Une fois terminés, ils permettent un assaut surprise qui ouvre un front en plein territoire ennemi.
- **Hiver nucléaire** : chaque explosion réduit la croissance et les revenus de tous. Les nations enterrées en souffrent moins.
- **Victoire** : 60 % des terres, ou dernier survivant.

## Contrôles

| Action | Contrôle |
| --- | --- |
| Attaquer / s'étendre | clic gauche |
| Menu d'actions | clic droit |
| Déplacer / zoomer | glisser / molette |
| Surface ↔ sous-sol | `Tab` |
| Constructions | `1`…`8`, tunnel `9` |
| Bombes | `A` (A), `Z` (H), `E` (anti-bunker) |
| Ratio de troupes | curseur, `+` / `-` |
| Pause / vitesse | `P`, boutons 1× 2× 4× |
| Centrer sur soi / vue d'ensemble | `Espace` / `F` |

## Architecture

- `src/game/` : simulation déterministe à 10 ticks/s, avec un générateur aléatoire à graine (prête pour un futur multijoueur en lockstep).
  - `map.ts` : génération procédurale ;
  - `game.ts` : territoire, attaques, économie, nucléaire, tunnels ;
  - `ai.ts` : les nations IA.
- `src/render/` : rendu canvas (carte en ImageData, mise à jour des seules tuiles modifiées), missiles, explosions.
- `src/ui/` : HUD, entrées, menu contextuel.
- `scripts/headless-sim.ts` : partie entre IA sans affichage, pour tester et équilibrer.

## Pistes pour la suite

Multijoueur (serveur WebSocket et lockstep), alliances et diplomatie, ports et navires, îles, sons, minimap.
