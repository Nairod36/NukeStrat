import { Game } from '../src/game/game';
import { MAP_SIZES, TPS, type MapSize, type MapType } from '../src/game/constants';

const rounds: [MapType, MapSize, number, number][] = [
  ['continents', 'small', 42, 7], ['archipelago', 'medium', 73, 9], ['mixed', 'medium', 19, 10],
  ['continents', 'large', 211, 13], ['mixed', 'huge', 132, 15], ['archipelago', 'atlas', 197, 15],
];
const seconds = Number(process.argv[2] ?? 600);
for (const [mapType, size, seed, bots] of rounds) {
  const {w: width, h: height} = MAP_SIZES[size];
  const g = new Game({width, height, seed, mapType, bots, playerName: 'Test', difficulty: 'hard'});
  g.human.isBot = true;
  const t0 = performance.now();
  let noCityPeak = 0, over = 0, peak = 0, attacks = 0, previous = 0, citiesLost = 0, maxNoCityAfterLoss = 0;
  const cities = new Set<number>();
  for (let tick = 0; tick < (seconds + 20) * TPS && g.phase !== 'ended'; tick++) {
    g.update();
    g.events.length = 0;
    if (g.phase !== 'play' || g.tick % TPS) continue;
    for (const p of g.alivePlayers) {
      const n = Math.round(g.totalTroops(p.id));
      if (!Number.isFinite(n) || n < 0) throw Error('Effectif invalide');
      over = Math.max(over, n - Math.round(p.maxTroops));
      peak = Math.max(peak, n);
      if (g.builtCount(p.id,'city')) cities.add(p.id);
      else {
        noCityPeak = Math.max(noCityPeak, n);
        if (cities.delete(p.id)) {
          citiesLost++;
          maxNoCityAfterLoss = Math.max(maxNoCityAfterLoss, n);
        }
      }
    }
    attacks += Math.max(0, g.attacks.length - previous);
    previous = g.attacks.length;
  }
  console.log(JSON.stringify({size, mapType, seed, seconds: g.tick / TPS, alive: g.alivePlayers.length,
    winner: g.winner, claimed: Math.round(g.alivePlayers.reduce((a,p)=>a+p.tiles,0)*100/g.map.landTiles),
    noCityPeak, over, peak, citiesLost, maxNoCityAfterLoss, attacks,
    msPerTick: +((performance.now()-t0)/g.tick).toFixed(2)}));
}
