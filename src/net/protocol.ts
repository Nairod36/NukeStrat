import { AID_KINDS, ARCS, BUILDING_TYPES, MARKET_MAX_QTY, MARKET_RES, NUKE_TYPES, validSalvo } from '../game/constants';
import type { AidKind, Arc, BuildingType, Difficulty, MapSize, MapType, MarketRes, NukeType } from '../game/constants';
import type { Game, GameOptions, Result } from '../game/game';
import type { Reserve } from '../game/strategy';

export type Command =
  | { kind: 'spawn'; tile: number }
  | { kind: 'attack' | 'boat'; tile: number; ratio: number }
  | { kind: 'cruiser'; id: number }
  | { kind: 'redirect' | 'sail'; id: number; tile: number }
  | { kind: 'counter'; id: number; ratio: number }
  | { kind: 'build'; tile: number; type: BuildingType }
  | { kind: 'launch'; tile: number; type: NukeType; count?: number; arc?: Arc }
  | { kind: 'upgrade' | 'retreat'; id: number }
  | { kind: 'trade'; res: MarketRes; qty: number }
  | { kind: 'request' | 'break'; other: number }
  | { kind: 'respond'; other: number; accept: boolean }
  | { kind: 'aid'; other: number; res: AidKind }
  | { kind: 'logging'; enabled: boolean }
  | { kind: 'rush' }
  | { kind: 'recover'; choice: Reserve };

export type Order = { pid: number; cmd: Command };
export type Frame = { kind: 'frame'; tick: number; orders: Order[]; left: number[]; hash?: number };
export const ROOM_CAPACITY = 4;
export type RoomSettings = { campaign?: boolean; size: MapSize; mapType: MapType; difficulty: Difficulty; bots: number };
export type PublicRoom = RoomSettings & { code: string; host: string; players: number };
export type Multiplayer = { version: string; simulation: string };
export type Lobby = RoomSettings & Multiplayer & {
  kind: 'lobby'; code: string; public: boolean; seed: number;
  names: string[]; colors: number[]; seat: number; host: boolean;
};
export type Directory = Multiplayer & { kind: 'rooms'; rooms: PublicRoom[] };
export type Message = Directory | Lobby | Frame | { kind: 'error'; reason: string } |
  (Multiplayer & { kind: 'start'; opts: GameOptions; pid: number });

// Validation de la forme à la frontière réseau. La simulation vérifie ensuite coûts, phase et propriété.
export function validCommand(data: unknown, g: Game): data is Command {
  if (!data || typeof data !== 'object') return false;
  const c = data as Command;
  if ('tile' in c && (!Number.isInteger(c.tile) || c.tile < 0 || c.tile >= g.N)) return false;
  if ('other' in c && (!Number.isInteger(c.other) || !g.player(c.other))) return false;
  switch (c.kind) {
    case 'spawn': return 'tile' in c;
    case 'cruiser': return Number.isSafeInteger(c.id) && c.id > 0;
    case 'sail': case 'redirect': return 'tile' in c && Number.isSafeInteger(c.id) && c.id > 0;
    case 'attack': case 'boat': case 'counter':
      return (c.kind === 'counter' ? Number.isSafeInteger(c.id) && c.id > 0 : 'tile' in c)
        && Number.isFinite(c.ratio) && c.ratio >= 0.05 && c.ratio <= 1;
    case 'build': return 'tile' in c && BUILDING_TYPES.includes(c.type);
    case 'launch': return 'tile' in c && NUKE_TYPES.includes(c.type) && (c.arc === undefined || ARCS.includes(c.arc)) && (c.count === undefined || validSalvo(c.count));
    case 'upgrade': case 'retreat': return Number.isSafeInteger(c.id) && c.id > 0;
    case 'trade': return MARKET_RES.includes(c.res) && Number.isInteger(c.qty) && Math.abs(c.qty) <= MARKET_MAX_QTY;
    case 'request': case 'break': return 'other' in c;
    case 'respond': return 'other' in c && typeof c.accept === 'boolean';
    case 'aid': return 'other' in c && AID_KINDS.includes(c.res);
    case 'logging': return typeof c.enabled === 'boolean';
    case 'rush': return true;
    case 'recover': return c.choice === 'funds' || c.choice === 'people';
    default: return false;
  }
}

export function execute(g: Game, pid: number, c: Command): Result & { credits?: number; naval?: boolean } {
  if (!g.player(pid)?.alive || (c.kind !== 'spawn' && g.phase !== 'play')) return { ok: false, reason: 'Action indisponible' };
  switch (c.kind) {
    case 'spawn': return g.chooseSpawn(pid, c.tile);
    case 'attack': return g.attackTile(pid, c.tile, c.ratio);
    case 'cruiser': return g.commission(pid, c.id);
    case 'sail': return g.sail(pid, c.id, c.tile);
    case 'redirect': return g.redirectBoat(pid, c.id, c.tile);
    case 'boat': return g.sendBoat(pid, c.tile, c.ratio);
    case 'build': return g.build(pid, c.type, c.tile);
    case 'launch': return g.launchNuke(pid, c.type, c.tile, c.count, c.arc);
    case 'upgrade': return g.upgrade(pid, c.id);
    case 'retreat': return g.retreat(pid, c.id);
    case 'counter': return g.counter(pid, c.id, c.ratio);
    case 'trade': return g.marketTrade(pid, c.res, c.qty);
    case 'request': return g.requestAlliance(pid, c.other);
    case 'respond': return g.respondAlliance(pid, c.other, c.accept);
    case 'break': return g.breakAlliance(pid, c.other);
    case 'aid': return g.aidAlly(pid, c.other, c.res);
    case 'logging': return g.setLogging(pid, c.enabled);
    case 'rush': return g.rushWorks(pid);
    case 'recover': return g.recover(pid, c.choice);
  }
}

export function advance(g: Game, frame: Frame, onLocal?: (result: ReturnType<typeof execute>) => void) {
  for (const { pid, cmd } of frame.orders) {
    const result = execute(g, pid, cmd);
    if (pid === g.human.id) onLocal?.(result);
  }
  for (const id of frame.left) {
    const p = g.players[id]!;
    p.isBot = true;
    g.log(p.name + ' a quitté la partie. L’IA prend le relais.', { important: true });
  }
  g.update();
}

/** Empreinte périodique indépendante du point de vue et des effets locaux. */
export function fingerprint(g: Game): number {
  let hash = g.tick;
  const mix = (n: number) => { hash = Math.imul(hash ^ n, 16777619); };
  mix(g.spawnTicks);
  mix(Number(!!g.opts.campaign));
  mix(g.rng.state);
  for (let i = 0; i < g.N; i++) mix(g.owner[i] | (g.map.terrain[i] << 8) | (g.map.surfRes[i] << 16) | (g.felled[i] << 24));
  for (const p of g.players) if (p) {
    for (const n of [p.troops, p.maxTroops, p.credits, p.metal, p.uranium, p.forests]) mix(Math.round(n * 100));
    mix(p.citySlots); mix(p.supportCapacity); mix(Math.round(p.regen * 100));
    mix(p.spawnTile); mix(Number(p.spawned)); mix(Number(p.isBot));
    mix(Number(p.reserveUsed));
    mix(Number(p.logging)); mix(p.wood); mix(p.rushUntil); mix(p.aidReadyAt);
  }
  for (const s of g.structures) {
    if (s.type === 'amd') { mix(s.siloStock); mix(s.cooldown); }
    if (s.type === 'silo') { mix(s.siloStock); mix(s.cooldown); }
    mix(s.owner); mix(BUILDING_TYPES.indexOf(s.type)); mix(s.id); mix(s.tile); mix(s.level); mix(Math.round((s.upgrade ?? s.progress) * 100));
  }
  for (const m of g.missiles) {
    if (m.response) {
      const r = m.response;
      mix(r.owner); mix(r.start); mix(r.end); mix(r.x); mix(r.y);
    }
    mix(m.sx); mix(m.sy); mix(Math.round(m.dist * 1000));
    mix(ARCS.indexOf(m.arc ?? 'standard')); mix(m.target ?? 0);
    mix(m.id); mix(m.owner); mix(NUKE_TYPES.indexOf(m.type)); mix(m.tx); mix(m.ty); mix(Math.round(m.traveled * 100));
  }
  for (const a of g.attacks) {
    mix(a.id); mix(a.attacker); mix(a.target); mix(a.front ?? -1); mix(Math.round(a.acc * 1e6)); mix(Math.round(a.troops * 100));
  }
  for (const b of g.boats) {
    mix(b.id); mix(b.owner); mix(Number(b.returning)); mix(b.path.length);
    for (const t of b.path) mix(t);
    mix(b.target); mix(Math.round(b.pos * 100)); mix(Math.round(b.troops * 100));
  }
  for (const c of g.cruisers) {
    mix(c.id); mix(c.port); mix(c.owner); mix(c.hp); mix(c.cooldown); mix(Math.round(100 * c.pos));
    for (const t of c.path) mix(t);
  }
  for (const c of g.cargos) {
    mix(c.id); mix(c.owner); mix(c.hp); mix(c.to); mix(Math.round(c.pos * 100));
  }
  mix(g.leader); mix(g.heldTicks); mix(g.winner);
  return hash;
}
