import { NUKES, TPS, TUNNEL_MAX } from './constants';
import type { BuildingType, Difficulty, NukeType } from './constants';
import type { Game } from './game';
import type { Player } from './player';

interface DiffParams {
  ratio: number;
  minTroopFrac: number;
  attackThreshold: number; // troupes envoyées / troupes ennemies minimum
  buildInterval: number; // ticks
  nukeChance: number;
  nukeDelay: number; // ticks avant la première frappe possible
  tunnels: boolean;
}

const DIFF: Record<Difficulty, DiffParams> = {
  easy: { ratio: 0.3, minTroopFrac: 0.55, attackThreshold: 1.3, buildInterval: 70, nukeChance: 0.2, nukeDelay: 300 * TPS, tunnels: false },
  normal: { ratio: 0.4, minTroopFrac: 0.42, attackThreshold: 0.9, buildInterval: 40, nukeChance: 0.45, nukeDelay: 180 * TPS, tunnels: true },
  hard: { ratio: 0.5, minTroopFrac: 0.32, attackThreshold: 0.6, buildInterval: 22, nukeChance: 0.75, nukeDelay: 100 * TPS, tunnels: true },
};

export function botThink(g: Game, p: Player): void {
  const d = DIFF[p.difficulty];
  p.aiNext = g.tick + 8 + g.rng.int(10);
  if (g.phase !== 'play') return;

  // ── Attaques ──
  if (p.troops > p.maxTroops * d.minTroopFrac) {
    const enemies = [...p.neighbors].filter((n) => n !== 0 && g.players[n]?.alive);
    const neutral = p.neighbors.has(0);
    let target = -1;
    let ratio = d.ratio;
    if (neutral && (enemies.length === 0 || g.rng.next() < 0.7)) {
      target = 0;
      ratio *= 0.85;
    } else if (enemies.length) {
      let best = -1;
      let bestScore = Infinity;
      const leader = leaderOf(g);
      for (const e of enemies) {
        const ep = g.players[e]!;
        const density = ep.troops / Math.max(1, ep.tiles);
        // Coalition implicite : on s'acharne sur le leader quand il devient dominant.
        const leaderBias = ep === leader && ep.tiles / g.map.landTiles > 0.25 ? 0.4 : 1;
        const score = density * (0.7 + g.rng.next() * 0.6) * leaderBias;
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
      const ep = g.players[best]!;
      if (p.troops * ratio > ep.troops * d.attackThreshold * 0.5 || p.troops > p.maxTroops * 0.9) target = best;
    }
    if (target >= 0) g.attack(p.id, target, ratio);
  }

  // ── Constructions ──
  if (g.tick >= p.aiBuildNext) {
    p.aiBuildNext = g.tick + d.buildInterval + g.rng.int(20);
    tryBuild(g, p);
  }

  // ── Nucléaire ──
  if (g.tick >= p.aiNukeNext && g.tick > d.nukeDelay) {
    p.aiNukeNext = g.tick + (15 + g.rng.int(25)) * TPS;
    if (g.rng.next() < d.nukeChance) tryNuke(g, p);
  }

  // ── Tunnels ──
  if (d.tunnels && g.tick >= p.aiTunnelNext) {
    p.aiTunnelNext = g.tick + (30 + g.rng.int(40)) * TPS;
    tryTunnel(g, p);
  }
  for (const t of g.tunnels) {
    if (t.owner === p.id && t.done && p.troops > p.maxTroops * 0.5) {
      g.tunnelAssault(p.id, t.id, d.ratio);
      break;
    }
  }
}

function sampleTile(g: Game, p: Player, type: BuildingType, tries = 60, score?: (t: number) => number): number {
  if (p.tileList.length === 0) return -1;
  let best = -1;
  let bestScore = -Infinity;
  for (let k = 0; k < tries; k++) {
    const t = p.tileList[g.rng.int(p.tileList.length)];
    if (g.owner[t] !== p.id) continue;
    if (!g.canBuild(p.id, type, t).ok) continue;
    const s = score ? score(t) : 0;
    if (s > bestScore) {
      bestScore = s;
      best = t;
    }
    if (!score) break;
  }
  return best;
}

function tryBuild(g: Game, p: Player): void {
  const count = (t: BuildingType) => g.countOf(p.id, t);
  const affordable = (t: BuildingType) => {
    const c = g.buildCost(p.id, t);
    return p.credits >= c.credits && p.metal >= c.metal;
  };
  const enemiesHaveNukes = g.alivePlayers.some((o) => o.id !== p.id && g.hasSilo(o.id));
  const wants: BuildingType[] = [];
  const mines = count('mine');
  const cities = count('city');

  const d = DIFF[p.difficulty];
  if (mines < 1) wants.push('mine');
  if (cities < 1 + p.tiles / 600) wants.push('city');
  if (g.tick > d.nukeDelay * 0.6 && count('silo') + count('usilo') < 1) wants.push('silo');
  if (enemiesHaveNukes && count('amd') < 1 + Math.floor(p.tiles / 3000)) wants.push('amd');
  if (g.tick > 90 * TPS && count('bunker') < 1 + Math.floor(p.tiles / 1500)) wants.push('bunker');
  if (mines < 2 + p.tiles / 1500) wants.push('mine');
  if (count('deepmine') < 1 + Math.floor(p.tiles / 2500)) wants.push('deepmine');
  if (g.rng.next() < 0.2) wants.push('bastion');
  if (g.tick > 300 * TPS && count('usilo') < 1 && p.tiles > 3000) wants.push('usilo');
  wants.push('city');

  // Épargne pour l'arsenal : un bot doté d'un silo et d'uranium garde de quoi frapper.
  const saving = g.hasSilo(p.id) && p.uranium >= NUKES.tactical.uranium && g.tick > d.nukeDelay;
  for (const type of wants) {
    if (!affordable(type)) continue;
    if (saving && type !== 'amd' && p.credits - g.buildCost(p.id, type).credits < NUKES.tactical.credits && g.rng.next() < 0.8) continue;
    let tile = -1;
    if (type === 'mine' || type === 'deepmine') {
      const deep = type === 'deepmine';
      tile = sampleTile(g, p, type, 300, (t) => {
        const dep = g.depositsAround(t, deep);
        return dep.metal + dep.uranium * 3;
      });
    } else if (type === 'bastion') {
      // près de la frontière
      tile = sampleTile(g, p, type, 80, (t) => {
        let border = 0;
        const nb: number[] = [];
        for (const n of g.neighbors4(t, nb)) if (g.owner[n] !== p.id && g.isLand(n)) border = 1;
        return border + g.rng.next() * 0.1;
      });
    } else if (type === 'city' || type === 'bunker' || type === 'amd' || type === 'usilo' || type === 'silo') {
      // vers l'intérieur du territoire
      tile = sampleTile(g, p, type, 40, (t) => {
        const x = t % g.w;
        const y = (t / g.w) | 0;
        return -((x - p.cx) ** 2 + (y - p.cy) ** 2) * (0.5 + g.rng.next());
      });
    }
    if (tile >= 0 && g.build(p.id, type, tile).ok) return;
  }
}

function tryNuke(g: Game, p: Player): void {
  if (!g.hasSilo(p.id)) return;
  // Choisit l'ennemi le plus menaçant : voisin le plus gros, ou leader.
  const others = g.alivePlayers.filter((o) => o.id !== p.id);
  if (!others.length) return;
  others.sort((a, b) => b.tiles - a.tiles);
  const neighbors = others.filter((o) => p.neighbors.has(o.id));
  const leaderShare = others[0].tiles / g.map.landTiles;
  const victim = neighbors.length && leaderShare < 0.2 && g.rng.next() < 0.6 ? neighbors[0] : others[0];

  let type: NukeType = 'tactical';
  const enemyBunkers = g.structuresOf(victim.id, 'bunker').length + g.structuresOf(victim.id, 'usilo').length;
  const can = (t: NukeType) => p.credits >= NUKES[t].credits && p.uranium >= NUKES[t].uranium && p.metal >= NUKES[t].metal;
  if (can('strategic') && victim.tiles > 800 && g.rng.next() < 0.6) type = 'strategic';
  else if (enemyBunkers > 0 && can('buster') && g.rng.next() < 0.35) type = 'buster';
  if (!can(type)) return;

  let target = victim.labelTile;
  const prefer = type === 'buster' ? ['usilo', 'bunker'] : ['silo', 'city', 'amd'];
  for (const t of prefer) {
    const list = g.structuresOf(victim.id, t as BuildingType);
    if (list.length) {
      target = g.rng.pick(list).tile;
      break;
    }
  }
  if (target < 0) return;
  g.launchNuke(p.id, type, target);
}

function tryTunnel(g: Game, p: Player): void {
  if (g.tunnels.some((t) => t.owner === p.id)) return;
  const bunkers = g.structuresOf(p.id, 'bunker').filter((b) => b.progress >= 1);
  if (!bunkers.length || p.credits < 3000) return;
  const others = g.alivePlayers.filter((o) => o.id !== p.id && o.tiles > 0);
  if (!others.length) return;
  const victim = g.rng.pick(others);
  // Vise une structure ennemie à portée d'un de nos bunkers.
  const targets = g.structuresOf(victim.id).filter((s) => !s.underground);
  for (let k = 0; k < 20; k++) {
    const tile = targets.length && g.rng.next() < 0.7 ? g.rng.pick(targets).tile : victim.tileList[g.rng.int(victim.tileList.length)];
    if (tile === undefined) continue;
    const b = g.nearestBunker(p.id, tile);
    if (!b) return;
    if (Math.hypot(b.x - (tile % g.w), b.y - ((tile / g.w) | 0)) > TUNNEL_MAX) continue;
    if (g.digTunnel(p.id, tile).ok) return;
  }
}

function leaderOf(g: Game): Player | null {
  let best: Player | null = null;
  for (const p of g.alivePlayers) if (!best || p.tiles > best.tiles) best = p;
  return best;
}
