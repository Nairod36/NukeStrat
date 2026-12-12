import { CARGO_LOOT, TPS, batteryRange, batteryReload } from './constants';
import type { Game, Boat, Cargo } from './game';

export const CRUISER = { credits: 3200, metal: 90, hp: 5, speed: 9, radius: 15, limit: 3 };
export interface Cruiser {
  id: number;
  owner: number;
  port: number;
  hp: number;
  hitTick: number;
  path: number[];
  pos: number;
  cooldown: number;
}

type Unit = Boat | Cruiser | Cargo;
interface Source { owner: number; x: number; y: number; cooldown: number }

/** Résolution commune aux deux unités du jeu. Les convois qui débarquent
 * chez nous passent avant les autres. Le commerce reste en dernier. */
function engage(g: Game, source: Source, radius: number, delay: number, coastal: boolean) {
  const { owner, x, y } = source;
  const friendly = (pid: number) => pid === owner || g.areAllied(owner, pid);
  let best: Unit | undefined;
  let rank = Infinity;
  function consider(unit: Unit, priority: number) {
    if (friendly(unit.owner) || ('troops' in unit ? unit.troops <= 0 : unit.hp <= 0)) return;
    const pos = g.boatPos(unit);
    const d = (pos.x - x) ** 2 + (pos.y - y) ** 2;
    if (d > radius * radius) return;
    const score = priority + d / (radius * radius + 1);
    if (score < rank) { best = unit; rank = score; }
  }
  for (const b of g.boats) consider(b, !b.returning && g.owner[b.target] === owner ? 0 : 2);
  for (const ship of g.cruisers) consider(ship, 1);
  if (!best && coastal) for (const c of g.cargos) {
    const dest = g.structById.get(c.to);
    if (!dest || !friendly(dest.owner)) consider(c, 3);
  }
  if (!best) return;
  source.cooldown = delay;
  best.hitTick = g.tick;
  const pos = g.boatPos(best);
  let sunk: boolean;
  if ('troops' in best) {
    best.troops = Math.max(0, Math.floor(best.troops * (coastal ? 0.53 : 0.7) - 80));
    sunk = !best.troops;
  } else {
    best.hp = Math.max(0, best.hp - (coastal && 'port' in best ? 2 : 1));
    sunk = !best.hp;
  }
  g.events.push({ kind: 'shot', x1: x, y1: y, x2: pos.x, y2: pos.y, sunk });
  if (!sunk) return;
  const p = g.players[owner]!;
  const name = 'port' in best ? 'Croiseur' : 'troops' in best ? 'Transport' : 'Cargo';
  g.log(name + ' perdu face à ' + p.name, { to: best.owner, color: '#f88' });
  if ('value' in best) {
    const loot = Math.round(best.value * CARGO_LOOT);
    p.credits += loot;
    p.tradeAcc += loot;
    p.tradeTotal += loot;
    g.events.push({ kind: 'income', x: Math.round(pos.x), y: Math.round(pos.y), amount: loot, to: owner });
    g.log('Votre batterie coule un cargo · +' + loot + ' crédits', { to: owner, color: '#8f8' });
  } else {
    g.log(name + ' de ' + g.players[best.owner]!.name + ' coulé', { to: owner, color: '#8f8' });
  }
}

export function updateNavy(g: Game) {
  if (!g.boats.length && !g.cargos.length && !g.cruisers.length) return;
  for (const s of g.structures) {
    if (s.type !== 'battery' || !s.alive || s.progress < 1 || s.cooldown > 0 || g.owner[s.tile] !== s.owner) continue;
    engage(g, s, batteryRange(s.level), batteryReload(s.level), true);
  }
  for (const c of g.cruisers) {
    if (!c.hp) continue;
    c.pos = Math.min(c.path.length - 1, c.pos + CRUISER.speed / TPS);
    const {x, y} = g.boatPos(c);
    if (c.hp < CRUISER.hp && g.tick % (4 * TPS) === 0 && g.tick - c.hitTick > 4 * TPS &&
        g.structures.some(s => s.type === 'port' && s.owner === c.owner && s.alive && s.progress === 1 &&
          (s.x - x) ** 2 + (s.y - y) ** 2 <= 16)) c.hp++;
    if (c.cooldown > 0) c.cooldown--;
    if (!c.cooldown) {
      const source = { x, y, owner: c.owner, cooldown: 0 };
      engage(g, source, CRUISER.radius, 14, false);
      c.cooldown = source.cooldown;
    }
  }
  if (g.boats.some(b => b.troops <= 0)) g.boats = g.boats.filter(b => b.troops > 0);
  if (g.cargos.some(c => c.hp <= 0)) g.cargos = g.cargos.filter(c => c.hp > 0);
  if (g.cruisers.some(c => c.hp <= 0)) g.cruisers = g.cruisers.filter(c => c.hp > 0);
}
