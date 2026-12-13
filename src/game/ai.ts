import { ALLIANCE_REQUEST_SECONDS, BATTERY_RANGE, BUILDINGS, MARKET, MAX_ALLIES, MAX_BOATS, NUKES, TPS } from './constants';
import type { BuildingType, Difficulty, NukeType } from './constants';
import type { Game } from './game';
import { RUSH_COST } from './strategy';
import type { Player } from './player';

interface DiffParams {
  ratio: number;
  minTroopFrac: number;
  attackThreshold: number; // troupes envoyées / troupes ennemies minimum
  buildInterval: number; // ticks
  nukeChance: number;
  nukeDelay: number; // ticks avant la première frappe possible
}

const DIFF: Record<Difficulty, DiffParams> = {
  easy: { ratio: 0.3, minTroopFrac: 0.55, attackThreshold: 1.3, buildInterval: 70, nukeChance: 0.2, nukeDelay: 300 * TPS },
  normal: { ratio: 0.4, minTroopFrac: 0.42, attackThreshold: 0.9, buildInterval: 40, nukeChance: 0.45, nukeDelay: 180 * TPS },
  hard: { ratio: 0.5, minTroopFrac: 0.32, attackThreshold: 0.6, buildInterval: 22, nukeChance: 0.75, nukeDelay: 100 * TPS },
};

export function botThink(g: Game, p: Player): void {
  const d = DIFF[p.difficulty];
  p.aiNext = g.tick + 8 + g.rng.int(10);
  if (g.phase !== 'play') return;

  const pressed = g.attacks.some((a) => a.target === p.id);
  if (g.canRecover(p)) g.recover(p.id, pressed && g.totalTroops(p.id) < p.maxTroops * 0.7 ? 'people' : 'funds');
  // ── Attaques ──
  if (p.troops > p.maxTroops * d.minTroopFrac) {
    const enemies = [...p.neighbors].filter((n) => n !== 0 && g.players[n]?.alive && !g.areAllied(p.id, n));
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
        // Rancune : on fait payer celui qui nous a trahis, et les traîtres en général.
        const grudgeBias = p.grudge === e && p.grudgeUntil > g.tick ? 0.35 : g.isTraitor(e) ? 0.75 : 1;
        const score = density * (0.7 + g.rng.next() * 0.6) * leaderBias * grudgeBias;
        if (score < bestScore) {
          bestScore = score;
          best = e;
        }
      }
      const ep = g.players[best]!;
      if (p.troops * ratio > ep.troops * d.attackThreshold * 0.5 || p.troops > p.maxTroops * 0.9) target = best;
    }
    // Contester la majorité, même avant le décompte et si des terres neutres restent disponibles.
    if (g.leader && enemies.includes(g.leader)) target = g.leader;
    if (target >= 0) {
      const relay = g.relays.filter((t) => g.owner[t] === target && g.hasLandBorder(p.id, target, t))
        .sort((a, b) => distanceTo(p, a, g.w) - distanceTo(p, b, g.w))[0];
      g.attack(p.id, target, ratio, relay);
    }
    if (g.tick >= p.aiNavalNext) {
      p.aiNavalNext = g.tick + (5 + g.rng.int(8)) * TPS;
      tryNaval(g, p, d, !neutral && enemies.length === 0);
    }
  }

  // ── Constructions ──
  if (g.tick >= p.aiBuildNext) {
    p.aiBuildNext = g.tick + d.buildInterval + g.rng.int(20);
    const harbor = p.credits >= 5200 && p.metal >= 145 && g.structuresOf(p.id, 'port').find(s => g.canCommission(p.id, s.id).ok);
    if (harbor) g.commission(p.id, harbor.id);
    const candidate = g.structuresOf(p.id).find((s) => g.canUpgrade(p.id, s.id).ok);
    if (candidate && g.countOf(p.id, 'city') && g.rng.next() < 0.35) g.upgrade(p.id, candidate.id);
    else tryBuild(g, p);
    if (!p.logging && p.forests >= 25 && g.builtCount(p.id, 'city') >= 2) g.setLogging(p.id, true);
    if (p.wood >= RUSH_COST && p.rushUntil <= g.tick && g.hasWorks(p.id)) g.rushWorks(p.id);
  }

  // ── Marché mondial ──
  if (g.tick >= p.aiMarketNext) {
    p.aiMarketNext = g.tick + (8 + g.rng.int(8)) * TPS;
    tryMarket(g, p, d);
  }

  // ── Nucléaire ──
  if (g.tick >= p.aiNukeNext && g.tick > d.nukeDelay) {
    p.aiNukeNext = g.tick + (15 + g.rng.int(25)) * TPS;
    if (g.rng.next() < d.nukeChance) tryNuke(g, p);
  }

}

function distanceTo(p: Player, tile: number, w: number): number {
  return (tile % w - p.cx) ** 2 + (Math.floor(tile / w) - p.cy) ** 2;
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

/** Navire ennemi le plus proche de nos côtes (position en tuiles), s'il est à portée de batterie de notre territoire. */
function boatThreat(g: Game, p: Player): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (const b of g.boats) {
    if (b.owner === p.id || g.areAllied(b.owner, p.id)) continue;
    const pt = g.boatPos(b);
    const targetMine = g.owner[b.target] === p.id;
    const d = (pt.x - p.cx) ** 2 + (pt.y - p.cy) ** 2;
    if (!targetMine && d > (BATTERY_RANGE * 4) ** 2) continue;
    if (d < bd) {
      bd = d;
      best = pt;
    }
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
  if (cities === 0) wants.push('city');
  if (mines < 1) wants.push('mine');
  // Le pétrole d'abord : c'est le revenu le plus rentable quand on a un gisement.
  if (count('oilwell') < 1 + p.tiles / 1500) wants.push('oilwell');
  if (cities < 1 + p.tiles / 600) wants.push('city');
  if (g.tick > 45 * TPS && p.tiles > 250 && count('port') < 1 + Math.floor(p.tiles / 1800)) wants.push('port');
  if (g.tick > d.nukeDelay * 0.6 && count('silo') < 1) wants.push('silo');
  if (enemiesHaveNukes && count('amd') < 1 + Math.floor(p.tiles / 3000)) wants.push('amd');
  // Batterie côtière : dès qu'un navire ennemi croise près de nos côtes, ou par précaution sur les cartes à îles.
  const threat = boatThreat(g, p);
  const batteries = count('battery');
  if (threat && batteries < 2 + Math.floor(p.tiles / 2500)) wants.unshift('battery');
  else if (g.tick > 120 * TPS && g.map.type !== 'continents' && batteries < 1 && p.tiles > 400) wants.push('battery');
  if (enemiesHaveNukes && g.tick > 90 * TPS && count('shelter') < 1 + Math.floor(p.tiles / 1500)) wants.push('shelter');
  if (mines < 2 + p.tiles / 1200) wants.push('mine');
  if (g.rng.next() < 0.2) wants.push('bastion');
  wants.push('city');

  // Épargne pour l'arsenal : un bot doté d'un silo et d'uranium garde de quoi frapper.
  const saving = g.hasSilo(p.id) && p.uranium >= NUKES.tactical.uranium && g.tick > d.nukeDelay;
  for (const type of wants) {
    if (!affordable(type)) continue;
    if (saving && type !== 'amd' && p.credits - g.buildCost(p.id, type).credits < NUKES.tactical.credits && g.rng.next() < 0.8) continue;
    let tile = -1;
    if (type === 'mine') {
      tile = sampleTile(g, p, type, 300, (t) => {
        const dep = g.depositsAround(t);
        return dep.metal + dep.uranium * 3;
      });
    } else if (type === 'oilwell') {
      tile = sampleTile(g, p, type, 200, (t) => g.oilAround(t));
    } else if (type === 'port') {
      // au bord de la mer, de préférence loin des frontières terrestres
      tile = sampleTile(g, p, type, 300, () => g.rng.next());
    } else if (type === 'bastion') {
      // près de la frontière
      tile = sampleTile(g, p, type, 80, (t) => {
        let border = 0;
        const nb: number[] = [];
        for (const n of g.neighbors4(t, nb)) if (g.owner[n] !== p.id && g.isLand(n)) border = 1;
        return border + g.rng.next() * 0.1;
      });
    } else if (type === 'battery') {
      // sur la côte, au plus près des navires ennemis repérés
      tile = sampleTile(g, p, type, 200, (t) => {
        if (!threat) return g.rng.next();
        return -((t % g.w - threat.x) ** 2 + (((t / g.w) | 0) - threat.y) ** 2);
      });
    } else if (type === 'city' || type === 'shelter' || type === 'amd' || type === 'silo') {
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

/** Vend les surplus, achète ce qui manque pour l'arsenal ou le prochain chantier. */
function tryMarket(g: Game, p: Player, d: DiffParams): void {
  const metalPrice = g.market.metal.price / MARKET.metal.base;
  const uraPrice = g.market.uranium.price / MARKET.uranium.base;
  // Surplus de métal : on garde de quoi bâtir, on vend le reste (davantage quand le cours est haut).
  const reserve = metalPrice > 1.1 ? 300 : 450;
  if (p.metal > reserve + 100) {
    g.marketTrade(p.id, 'metal', -Math.min(600, Math.floor(p.metal - reserve)));
  } else if (p.metal < BUILDINGS.city.metal && p.credits > 2500 && metalPrice < 1.5) {
    g.marketTrade(p.id, 'metal', 100);
  }
  const armed = g.hasSilo(p.id) && g.tick > d.nukeDelay;
  if (armed && p.uranium < NUKES.tactical.uranium && uraPrice < 1.8) {
    // Sans gisement d'uranium, l'arsenal s'achète.
    const need = Math.ceil(NUKES.tactical.uranium - p.uranium);
    if (p.credits > NUKES.tactical.credits + g.marketQuote(p.id, 'uranium', need)) g.marketTrade(p.id, 'uranium', need);
  } else if (!armed && p.uranium > 40 && uraPrice > 1) {
    // Pas encore de silo : l'uranium qui dort finance l'expansion, par petits lots pour ne pas casser le cours.
    g.marketTrade(p.id, 'uranium', -Math.min(20, Math.floor(p.uranium - 30)));
  } else if (p.uranium > NUKES.strategic.uranium + 60) {
    if (uraPrice > 0.85) g.marketTrade(p.id, 'uranium', -Math.min(30, Math.floor(p.uranium - NUKES.strategic.uranium - 30)));
  }
}

function tryNuke(g: Game, p: Player): void {
  if (!g.hasSilo(p.id)) return;
  // Choisit l'ennemi le plus menaçant : voisin le plus gros, ou leader.
  const others = g.alivePlayers.filter((o) => o.id !== p.id && !g.areAllied(p.id, o.id));
  if (!others.length) return;
  others.sort((a, b) => b.tiles - a.tiles);
  const neighbors = others.filter((o) => p.neighbors.has(o.id));
  const leaderShare = others[0].tiles / g.map.landTiles;
  const victim = neighbors.length && leaderShare < 0.2 && g.rng.next() < 0.6 ? neighbors[0] : others[0];

  let type: NukeType = 'tactical';
  const can = (t: NukeType) => p.credits >= NUKES[t].credits && p.uranium >= NUKES[t].uranium && p.metal >= NUKES[t].metal;
  if (can('strategic') && victim.tiles > 800 && g.rng.next() < 0.6) type = 'strategic';
  if (!can(type)) return;

  let target = victim.labelTile;
  const prefer: BuildingType[] = ['silo', 'city', 'amd'];
  for (const t of prefer) {
    const list = g.structuresOf(victim.id, t);
    if (list.length) {
      target = g.rng.pick(list).tile;
      break;
    }
  }
  if (target < 0) return;
  g.launchNuke(p.id, type, target);
}

/** Débarquement : vital quand on est enfermé sur son île (`landlocked`), opportuniste sinon. */
function tryNaval(g: Game, p: Player, d: DiffParams, landlocked: boolean): void {
  if (!g.coastLand.length) return;
  if (!landlocked && g.rng.next() > 0.15) return;
  const mine = g.boats.filter((b) => b.owner === p.id).length;
  if (mine >= (landlocked ? MAX_BOATS : 1)) return;
  const ratio = d.ratio * (landlocked ? 1 : 0.7);
  let best = -1;
  let bestScore = Infinity;
  for (let k = 0; k < 30; k++) {
    const t = g.rng.pick(g.coastLand);
    const o = g.owner[t];
    // On ne vise que ce qu'on ne peut pas atteindre par la terre.
    if (o === p.id || p.neighbors.has(o) || g.areAllied(p.id, o)) continue;
    let weight = 1;
    if (o !== 0) {
      const ep = g.players[o];
      if (!ep || !ep.alive) continue;
      if (p.troops * ratio < ep.troops * d.attackThreshold * 0.6) continue;
      weight = 1.5 + ep.troops / Math.max(1, ep.tiles) / 20;
      if (p.grudge === o && p.grudgeUntil > g.tick) weight *= 0.5;
    }
    const score = Math.hypot((t % g.w) - p.cx, ((t / g.w) | 0) - p.cy) * weight * (0.8 + g.rng.next() * 0.4);
    if (score < bestScore) {
      bestScore = score;
      best = t;
    }
  }
  if (best >= 0) g.sendBoat(p.id, best, ratio);
}

/** Le bot accepterait-il (ou proposerait-il) une alliance avec `other` ? */
export function wantsAlliance(g: Game, bot: Player, other: Player, renew = false): boolean {
  if (g.isTraitor(other.id)) return false;
  if (bot.grudge === other.id && bot.grudgeUntil > g.tick) return false;
  const land = g.map.landTiles;
  if (other.tiles / land > 0.3) return false;
  const leader = leaderOf(g);
  let score = renew ? 0.6 : 0.45;
  // Menace commune : un troisième joueur domine.
  if (leader && leader !== bot && leader !== other && leader.tiles / land > 0.18) score += 0.25;
  if (bot.neighbors.has(other.id)) {
    if (other.troops > bot.troops * 1.2) score += 0.2;
    else if (other.troops < bot.troops * 0.5) score -= 0.3;
    // S'allier avec son seul voisin, c'est s'enfermer.
    let exits = 0;
    for (const n of bot.neighbors) if (n !== other.id && !g.areAllied(bot.id, n)) exits++;
    if (exits === 0) score -= 0.2;
  } else {
    score += 0.1;
  }
  if (bot.difficulty === 'hard') score -= 0.1;
  else if (bot.difficulty === 'easy') score += 0.1;
  return g.rng.next() < score;
}

/** Diplomatie des bots, une fois par seconde : répondre, prolonger, trahir, proposer. */
export function botDiplomacy(g: Game, p: Player): void {
  const land = g.map.landTiles;
  // Réponses aux demandes, après un temps de réflexion.
  for (const r of [...g.allianceRequests]) {
    if (r.to !== p.id || g.tick < r.expires - (ALLIANCE_REQUEST_SECONDS - 2) * TPS) continue;
    const o = g.players[r.from];
    if (!o || !o.alive) continue;
    const renew = g.areAllied(p.id, o.id);
    const full = !renew && g.alliesOf(p.id).length >= MAX_ALLIES;
    g.respondAlliance(p.id, o.id, !full && wantsAlliance(g, p, o, renew));
  }

  for (const a of g.alliesOf(p.id)) {
    const o = g.players[a]!;
    // Un allié devenu trop puissant : les bots les plus retors frappent les premiers.
    if (p.difficulty !== 'easy' && o.tiles / land > 0.38 && g.rng.next() < 0.03) {
      g.breakAlliance(p.id, a);
      continue;
    }
    const left = g.allianceEnd(p.id, a) - g.tick;
    if (left <= 40 * TPS && left > 39 * TPS && wantsAlliance(g, p, o, true)) g.requestAlliance(p.id, a);
  }

  if (p.aiProposeNext === 0) {
    p.aiProposeNext = g.tick + (40 + g.rng.int(80)) * TPS;
    return;
  }
  if (g.tick < p.aiProposeNext) return;
  p.aiProposeNext = g.tick + (45 + g.rng.int(75)) * TPS;
  if (g.alliesOf(p.id).length >= MAX_ALLIES) return;
  const cands = g.alivePlayers.filter((o) => o.id !== p.id && !g.areAllied(p.id, o.id) && g.canRequestAlliance(p.id, o.id).ok);
  if (!cands.length) return;
  // Les voisins d'abord : c'est avec eux qu'une paix change quelque chose.
  const near = cands.filter((o) => p.neighbors.has(o.id));
  const o = g.rng.pick(near.length && g.rng.next() < 0.75 ? near : cands);
  if (wantsAlliance(g, p, o)) g.requestAlliance(p.id, o.id);
}

function leaderOf(g: Game): Player | null {
  let best: Player | null = null;
  for (const p of g.alivePlayers) if (!best || p.tiles > best.tiles) best = p;
  return best;
}
