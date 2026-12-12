import { Game } from '../src/game/game';
import { BUILDING_TYPES, MAP_SIZES } from '../src/game/constants';
import type { MapSize, MapType } from '../src/game/constants';

const seconds = Number(process.argv[2] ?? 600);
const mapType = (process.argv[4] ?? 'continents') as MapType;
const size = MAP_SIZES[(process.argv[5] ?? 'medium') as MapSize] ?? MAP_SIZES.medium;
const tGen = performance.now();
const g = new Game({ width: size.w, height: size.h, seed: Number(process.argv[3] ?? 42), bots: Number(process.argv[6] ?? 10), difficulty: 'hard', playerName: 'Test', mapType });
console.log(`carte ${size.w}×${size.h} générée en ${Math.round(performance.now() - tGen)} ms`);
g.human.isBot = true; // l'humain joue en IA pour le test
g.human.difficulty = 'normal';
const t0 = performance.now();
const counts: Record<string, number> = {};
for (let s = 0; s < seconds * 10 + 200; s++) {
  g.update();
  for (const e of g.events) {
    counts[e.kind] = (counts[e.kind] ?? 0) + 1;
    if (e.kind === 'shot' && e.sunk) counts['coulé'] = (counts['coulé'] ?? 0) + 1;
    if (e.kind === 'log' && /cargo/.test(e.text) && e.to !== undefined && /Votre batterie/.test(e.text)) counts['cargo coulé'] = (counts['cargo coulé'] ?? 0) + 1;
    if (e.kind === 'log') for (const [k, re] of [['alliance', /s'allient/], ['prolongation', /prolongent/], ['trahison', /trahit/], ['débarquement', /débarque sur/], ['repoussé', /repoussé sur la plage/]] as const) if (re.test(e.text)) counts[k] = (counts[k] ?? 0) + 1;
  }
  if (s % 600 === 0 || g.phase === 'ended') {
    const alive = g.alivePlayers.sort((a, b) => b.tiles - a.tiles);
    console.log(`t=${Math.round(g.tick / 10)}s phase=${g.phase} alive=${alive.length} winter=${g.winter.toFixed(1)} attacks=${g.attacks.length} missiles=${g.missiles.length} structs=${g.structures.length} boats=${g.boats.length} cargos=${g.cargos.length} métal=${g.market.metal.price.toFixed(2)} uranium=${g.market.uranium.price.toFixed(1)} alliances=${g.alivePlayers.reduce((n, p) => n + g.alliesOf(p.id).length, 0) / 2}`);
    console.log('  ' + alive.slice(0, 5).map((p) => `${p.name}:${p.tiles}t/${Math.round(p.troops)}tr/${Math.round(p.credits)}c/${Math.round(p.metal)}m/${Math.round(p.uranium)}u +${p.incomeCredits.toFixed(0)}/s (terr ${p.incomeTerritory.toFixed(0)} villes ${p.incomeCities.toFixed(0)} pétrole ${p.incomeOil.toFixed(0)} commerce ${p.incomeTrade.toFixed(0)})`).join('\n  '));
  }
  g.events.length = 0;
  g.dirtyList.length = 0; g.dirtyFlag.fill(0);
  if (g.phase === 'ended') break;
}
const counts2 = Object.fromEntries(BUILDING_TYPES.map((t) => [t, g.structures.filter((x) => x.alive && x.type === t).length]));
console.log('structures', counts2, 'vainqueur', g.winner > 0 ? g.players[g.winner]!.name : '-');
console.log('events', counts, 'ms/tick', ((performance.now() - t0) / g.tick).toFixed(3), 'land', g.map.landTiles);
const all = g.players.filter((p) => !!p);
console.log('commerce cumulé', Math.round(all.reduce((n, p) => n + p!.tradeTotal, 0)), 'marché cumulé', Math.round(all.reduce((n, p) => n + p!.marketTotal, 0)));
