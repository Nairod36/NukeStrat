import { Game } from '../src/game/game';

const seconds = Number(process.argv[2] ?? 600);
const g = new Game({ width: 360, height: 220, seed: Number(process.argv[3] ?? 42), bots: 10, difficulty: 'hard', playerName: 'Test' });
g.human.isBot = true; // l'humain joue en IA pour le test
g.human.difficulty = 'normal';
const t0 = performance.now();
const counts: Record<string, number> = {};
for (let s = 0; s < seconds * 10 + 200; s++) {
  g.update();
  for (const e of g.events) counts[e.kind] = (counts[e.kind] ?? 0) + 1;
  if (s % 600 === 0 || g.phase === 'ended') {
    const alive = g.alivePlayers.sort((a, b) => b.tiles - a.tiles);
    console.log(`t=${Math.round(g.tick / 10)}s phase=${g.phase} alive=${alive.length} winter=${g.winter.toFixed(1)} attacks=${g.attacks.length} missiles=${g.missiles.length} tunnels=${g.tunnels.length} structs=${g.structures.length}`);
    console.log('  ' + alive.slice(0, 5).map((p) => `${p.name}:${p.tiles}t/${Math.round(p.troops)}tr/${Math.round(p.credits)}c/${Math.round(p.metal)}m/${Math.round(p.uranium)}u`).join(' | '));
  }
  g.events.length = 0;
  g.dirtyList.length = 0; g.dirtyFlag.fill(0);
  if (g.phase === 'ended') break;
}
console.log('events', counts, 'ms/tick', ((performance.now() - t0) / g.tick).toFixed(3), 'land', g.map.landTiles);
