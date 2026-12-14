import {
  BOAT_SPEED, ALLIANCE_REQUEST_SECONDS, ALLIANCE_SECONDS, BUILDING_TYPES, MARKET, MARKET_MAX_QTY, MARKET_RES, NUKES, NUKE_TYPES, TPS, nukeCost,
} from '../game/constants';
import type { MarketRes } from '../game/constants';
import type { Game } from '../game/game';
import { cityIncome, maxLevel, upgradeCost } from '../game/upgrades';
import { harvest, workBonus, workSeconds } from '../game/strategy';
import type { Player } from '../game/player';
import { fmt } from '../render/renderer';
import type {
  ActionInfo, ActionsSlice, BoardRow, DiploCard, MarketItem, MarketSlice, ResSlice, SpawnSlice, TopSlice, TradeOption,
} from './state';

/** Durée en secondes → « m:ss ». */
export function clock(secs: number): string {
  const s = Math.max(0, Math.ceil(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function costStr(c: number, m: number, u: number): string {
  const parts = [`${fmt(c)}💰`];
  if (m) parts.push(`${fmt(m)}⚙️`);
  if (u) parts.push(`${fmt(u)}☢️`);
  return parts.join(' ');
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

export function buildRes(g: Game): ResSlice {
  const h = g.human;
  const me = h.id;
  const attacks: ResSlice['attacks'] = [];
  for (const a of g.attacks) {
    const out = a.attacker === me;
    if (!out && a.target !== me) continue;
    const other = out ? a.target : a.attacker;
    const tile = a.front ?? a.origin ?? g.players[a.attacker]!.labelTile;
    attacks.push({
      id: a.id, kind: !out ? 'incoming' : a.target ? 'attack' : 'expand',
      name: other ? g.players[other]!.name : 'Expansion', troops: fmt(a.troops), pace: r1(g.frontSpeed(a) * TPS),
      tile, markerTile: out ? a.focus ?? a.origin ?? tile : a.origin ?? tile,
    });
  }
  for (const b of g.boats) {
    if (b.owner !== me) continue;
    const pos = g.boatPos(b);
    attacks.push({
      id: b.id, kind: 'boat', name: b.returning ? 'Retour' : (g.player(g.owner[b.target])?.name ?? 'Côte neutre'), troops: fmt(b.troops),
      returning: b.returning, eta: Math.ceil((b.path.length - 1 - b.pos) / BOAT_SPEED), tile: Math.round(pos.y) * g.w + Math.round(pos.x), markerTile: b.returning ? b.path[b.path.length - 1] : b.target,
    });
  }
  // Placer les opérations les plus anciennes en premier pour conserver leurs boutons en place.
  attacks.sort((a, b) => a.id - b.id);
  const deployed = g.deployedTroops(me);
  const total = h.troops + deployed;
  return {
    conquests: h.conquests,
    strategy: {
      active: h.alive && g.phase === 'play',
      logging: h.logging, wood: h.wood, harvest: harvest(h), hasWorks: g.hasWorks(me),
      rush: Math.max(0, Math.ceil((h.rushUntil - g.tick) / TPS)),
      forests: h.forests, bonus: workBonus(h, g.tick + 1), recover: g.canRecover(h),
      sites: g.structuresOf(me).map((s) => {
        const c = upgradeCost(s);
        const progress = s.progress < 1 ? s.progress : s.upgrade;
        return { type: s.type, id: s.id, tile: s.tile, level: s.level, progress: progress === null ? null : Math.floor(progress * 100),
          income: s.type !== 'city' || s.progress < 1 ? 0 : r1(cityIncome(s.level) * g.growthFactor(h)),
          price: s.level < maxLevel(s.type) ? c.credits + ' crédits · ' + c.metal + ' métal' : '',
          seconds: workSeconds(h, g.tick, c.seconds), canUpgrade: g.canUpgrade(me, s.id).ok };
      }),
      relays: g.relays.map((t) => {
        const owner = g.player(g.owner[t]);
        return { color: owner?.cssColor ?? '#ffe197', name: owner?.name ?? 'Neutre' };
      }),
      leader: g.player(g.leader)?.name ?? '', ticks: g.heldTicks, relayDelay: Math.ceil(g.relayDelay / TPS),
    },
    troops: fmt(total),
    available: h.troops,
    deployed: fmt(deployed),
    maxTroops: fmt(h.maxTroops),
    regen: fmt(total >= h.maxTroops ? 0 : h.regen),
    troopsPct: Math.round(Math.min(100, (total / Math.max(1, h.maxTroops)) * 100)),
    credits: fmt(h.credits),
    incCredits: h.incomeCredits.toFixed(0),
    metal: fmt(h.metal),
    incMetal: h.incomeMetal.toFixed(1),
    uranium: fmt(h.uranium),
    incUranium: h.incomeUranium.toFixed(2),
    land: ((h.tiles / g.map.landTiles) * 100).toFixed(1),
    nations: g.alivePlayers.length,
    shelter: Math.round(g.shelterFactor(me) * 100),
    growth: Math.round(g.growthFactor(h) * 100),
    income: {
      forests: r1(h.incomeForests),
      territory: r1(h.incomeTerritory),
      cities: r1(h.incomeCities),
      oil: r1(h.incomeOil),
      trade: r1(h.incomeTrade),
      total: r1(h.incomeCredits),
      cargos: g.cargos.filter((c) => c.owner === me).length,
      ports: g.activePorts().filter((s) => s.owner === me).length,
      wells: g.builtCount(me, 'oilwell'),
    },
    attacks,
  };
}

export function buildTop(g: Game): TopSlice {
  const me = g.human.id;
  const secs = Math.floor(g.tick / TPS);
  let onMe = 0;
  let threat: TopSlice['threat'] = null;
  for (const m of g.phase === 'play' ? g.missiles : []) {
    const tile = m.ty * g.w + m.tx;
    if (m.owner === me || (m.target ?? g.owner[tile]) !== me) continue;
    onMe++;
    const seconds = Math.max(1, Math.ceil((m.dist - m.traveled) / NUKES[m.type].speed));
    if (!threat || seconds < threat.seconds) {
      threat = { tile, seconds, type: m.type, source: g.players[m.owner]?.name ?? 'Inconnu' };
    }
  }
  return {
    time: `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`,
    rainSeconds: g.storm?.remaining ?? 0,
    winterPct: Math.round(Math.min(100, (g.winter * 3.5) / 0.7)),
    winterLabel: Math.round(Math.min(70, g.winter * 3.5)),
    missiles: g.missiles.length,
    onMe, threat,
  };
}

export function buildBoard(g: Game): BoardRow[] {
  const me = g.human.id;
  const ranked = g.players.filter((p): p is Player => p !== null).sort((a, b) => b.tiles - a.tiles);
  const rows: BoardRow[] = [];
  ranked.forEach((p, i) => {
    const allied = g.areAllied(me, p.id);
    rows.push({
      id: p.id,
      rank: i + 1,
      name: p.name,
      color: p.cssColor,
      me: p.id === me,
      dead: !p.alive,
      placed: p.spawned && p.tiles > 0,
      pct: ((p.tiles / g.map.landTiles) * 100).toFixed(1),
      troops: fmt(g.totalTroops(p.id)),
      ally: allied ? clock((g.allianceEnd(me, p.id) - g.tick) / TPS) : null,
      request: !allied && g.allianceRequests.some((r) => r.from === p.id && r.to === me),
      traitor: p.alive && g.isTraitor(p.id),
    });
  });
  return rows;
}

export function buildDiplo(g: Game): DiploCard[] {
  const h = g.human;
  const me = h.id;
  if (!h.alive || g.phase !== 'play') return [];
  const incoming = g.allianceRequests.filter((r) => r.to === me && g.players[r.from]?.alive);
  const outgoing = g.allianceRequests.filter((r) => r.from === me && g.players[r.to]?.alive);
  const allies = g.alliesOf(me).sort((a, b) => g.allianceEnd(me, a) - g.allianceEnd(me, b));
  const cards: DiploCard[] = [];
  const pct = (left: number, total: number) => Math.round(Math.min(100, (left * TPS * 100) / total));
  for (const r of incoming) {
    const p = g.players[r.from]!;
    const left = Math.max(0, (r.expires - g.tick) / TPS);
    cards.push({
      key: 'req:' + r.from, kind: 'req', pid: r.from, name: p.name, color: p.cssColor,
      sub: g.areAllied(me, r.from) ? 'propose de prolonger votre alliance' : 'vous propose une alliance',
      timer: `${Math.ceil(left)} s`, pct: pct(left, ALLIANCE_REQUEST_SECONDS * TPS), soon: false, renew: 'none',
    });
  }
  for (const a of allies) {
    const p = g.players[a];
    if (!p) continue;
    const left = Math.max(0, (g.allianceEnd(me, a) - g.tick) / TPS);
    const pending = outgoing.some((r) => r.to === a);
    const asked = incoming.some((r) => r.from === a);
    cards.push({
      key: 'ally:' + a, kind: 'ally', pid: a, name: p.name, color: p.cssColor, sub: 'Alliance en cours',
      timer: clock(left), pct: pct(left, ALLIANCE_SECONDS * TPS), soon: left <= 60,
      renew: pending ? 'pending' : g.canRenewAlliance(me, a) && !asked ? 'can' : 'none',
      aid: {
        wait: g.aidWait(me), troops: g.aidAmount(me, a, 'troops'), credits: g.aidAmount(me, a, 'credits'), metal: g.aidAmount(me, a, 'metal'),
        full: p.maxTroops <= g.totalTroops(a),
      },
    });
  }
  for (const r of outgoing) {
    if (g.areAllied(me, r.to)) continue; // prolongation : déjà visible sur la carte de l'allié
    const p = g.players[r.to]!;
    const left = Math.max(0, (r.expires - g.tick) / TPS);
    cards.push({
      key: 'out:' + r.to, kind: 'out', pid: r.to, name: p.name, color: p.cssColor, sub: 'demande envoyée, en attente de réponse',
      timer: `${Math.ceil(left)} s`, pct: pct(left, ALLIANCE_REQUEST_SECONDS * TPS), soon: false, renew: 'none',
    });
  }
  return cards;
}

export function buildSpawn(g: Game): SpawnSlice {
  return { active: g.phase === 'spawn', spawned: g.human.spawned, secs: Math.ceil(g.spawnTicks / TPS) };
}

export function buildActions(g: Game, salvo = 1): ActionsSlice {
  const h = g.human;
  const me = h.id;
  const play = g.phase === 'play';
  const { ready, capacity, reload } = g.siloStatus(me);
  const stock = { ready, capacity, reloadSeconds: Math.ceil(reload / TPS) };
  if (!capacity) salvo = 1;
  const build: Record<string, ActionInfo> = {};
  for (const t of BUILDING_TYPES) {
    const c = g.buildCost(me, t);
    const why = !play ? 'La partie n\'a pas commencé' : h.credits < c.credits ? 'Crédits insuffisants' : h.metal < c.metal ? 'Métal insuffisant' : '';
    build[t] = { credits: c.credits, metal: c.metal, uranium: 0, disabled: !!why, why };
  }
  const nuke: Record<string, ActionInfo> = {};
  for (const n of NUKE_TYPES) {
    const cost = nukeCost(n, salvo);
    let why = '';
    if (!play) why = 'La partie n’a pas commencé';
    else if (!capacity) why = 'Silo requis';
    else if (!ready) why = 'Silos en rechargement';
    else if (ready < salvo) why = 'Pas assez de tirs disponibles';
    else if (h.credits < cost.credits) why = 'Crédits insuffisants';
    else if (h.metal < cost.metal) why = 'Métal insuffisant';
    else if (h.uranium < cost.uranium) why = 'Uranium insuffisant';
    nuke[n] = { ...cost, disabled: !!why, why };
  }
  return { play, salvo, stock, build, nuke };
}

/** Plus grande quantité achetable (≤ MARKET_MAX_QTY) avec les crédits disponibles. */
function maxBuy(g: Game, pid: number, res: MarketRes): number {
  const credits = g.players[pid]!.credits;
  let lo = 0;
  let hi = MARKET_MAX_QTY;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (g.marketQuote(pid, res, mid) <= credits) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

export function buildMarket(g: Game): MarketSlice {
  const h = g.human;
  const pid = h.id;
  const items: MarketItem[] = MARKET_RES.map((res) => {
    const lot = MARKET[res].lot;
    const owned = Math.floor(h[res]);
    const opt = (label: string, qty: number, sign: 1 | -1): TradeOption => {
      if (qty <= 0) return { label, qty: 0, money: 0, ok: false, why: sign > 0 ? 'Crédits insuffisants' : `${MARKET[res].name} insuffisant` };
      const q = qty * sign;
      const r = g.canTrade(pid, res, q);
      return { label, qty, money: g.marketQuote(pid, res, q), ok: r.ok, why: r.reason ?? '' };
    };
    return {
      res,
      name: MARKET[res].name,
      price: g.market[res].price,
      base: MARKET[res].base,
      history: [...g.market[res].history],
      owned,
      buy: [opt(`×1`, lot, 1), opt('×5', lot * 5, 1), opt('Max', maxBuy(g, pid, res), 1)],
      sell: [opt(`×1`, lot, -1), opt('×5', lot * 5, -1), opt('Max', Math.min(MARKET_MAX_QTY, owned), -1)],
    };
  });
  return { fee: g.marketFee(pid), hasPort: g.builtCount(pid, 'port') > 0, credits: Math.floor(h.credits), items };
}
