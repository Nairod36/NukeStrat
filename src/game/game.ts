import {
  AMD_RANGE, AMD_RELOAD, BASTION_RADIUS, BOT_NAMES, BUILDINGS, BUNKER_DEFENSE_RADIUS, BUNKER_DETECT_RADIUS,
  BUNKER_SHELTER_RADIUS, MAX_TUNNELS, NUKES, PLAYER_COLORS, Res, SILO_COOLDOWN, SPAWN_RADIUS, SPAWN_SECONDS,
  TERRAIN_COST, TPS, TUNNEL_COST_CREDITS, TUNNEL_COST_METAL, TUNNEL_MAX, TUNNEL_SPEED, Terrain, VICTORY_SHARE,
} from './constants';
import type { BuildingType, Difficulty, NukeType } from './constants';
import { generateMap } from './map';
import type { GameMap } from './map';
import { Player } from './player';
import { MinHeap, RNG } from './rng';
import { botThink } from './ai';

export type Phase = 'spawn' | 'play' | 'ended';

export interface Structure {
  id: number;
  type: BuildingType;
  owner: number;
  tile: number;
  x: number;
  y: number;
  underground: boolean;
  progress: number; // 0..1 (construction)
  cooldown: number; // ticks
  yieldMetal: number;
  yieldUranium: number;
  alive: boolean;
}

export interface Attack {
  id: number;
  attacker: number;
  target: number; // 0 = neutre
  troops: number;
  heap: MinHeap;
  acc: number;
}

export interface Missile {
  id: number;
  owner: number;
  type: NukeType;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  dist: number;
  traveled: number;
  tried: Set<number>;
}

export interface Tunnel {
  id: number;
  owner: number;
  bunkerId: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  length: number;
  progress: number;
  done: boolean;
  detectedBy: Set<number>;
}

export type GameEvent =
  | { kind: 'log'; text: string; color?: string; to?: number; important?: boolean }
  | { kind: 'explosion'; x: number; y: number; r: number; nuke: NukeType }
  | { kind: 'intercept'; x: number; y: number };

export interface GameOptions {
  width: number;
  height: number;
  seed: number;
  bots: number;
  difficulty: Difficulty;
  playerName: string;
}

export interface Result {
  ok: boolean;
  reason?: string;
}

const OK: Result = { ok: true };
const fail = (reason: string): Result => ({ ok: false, reason });

export class Game {
  map: GameMap;
  w: number;
  h: number;
  N: number;
  owner: Uint8Array;
  rad: Float32Array;
  radTiles = new Set<number>();
  surfStruct: Int32Array;
  undStruct: Int32Array;

  players: (Player | null)[] = [null];
  human: Player;
  structures: Structure[] = [];
  structById = new Map<number, Structure>();
  attacks: Attack[] = [];
  missiles: Missile[] = [];
  tunnels: Tunnel[] = [];
  events: GameEvent[] = [];

  dirtyFlag: Uint8Array;
  dirtyList: number[] = [];

  rng: RNG;
  tick = 0;
  phase: Phase = 'spawn';
  spawnTicks = SPAWN_SECONDS * TPS;
  winter = 0;
  winner = -1;
  private nextId = 1;

  constructor(public opts: GameOptions) {
    this.rng = new RNG(opts.seed ^ 0x5eed);
    this.map = generateMap(opts.width, opts.height, opts.seed);
    this.w = this.map.w;
    this.h = this.map.h;
    this.N = this.w * this.h;
    this.owner = new Uint8Array(this.N);
    this.rad = new Float32Array(this.N);
    this.surfStruct = new Int32Array(this.N).fill(-1);
    this.undStruct = new Int32Array(this.N).fill(-1);
    this.dirtyFlag = new Uint8Array(this.N);

    this.human = new Player(1, opts.playerName || 'Vous', PLAYER_COLORS[0], false);
    this.players.push(this.human);
    const names = this.rng.shuffle([...BOT_NAMES]);
    for (let i = 0; i < opts.bots; i++) {
      const id = i + 2;
      const p = new Player(id, names[i % names.length], PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length], true, opts.difficulty);
      p.aiNext = this.rng.int(20);
      this.players.push(p);
    }
    this.placeBotSpawns();
  }

  // ───────────────────────── utilitaires ─────────────────────────

  isLand(i: number): boolean {
    return this.map.terrain[i] >= Terrain.Plains;
  }

  player(id: number): Player | null {
    return this.players[id] ?? null;
  }

  get alivePlayers(): Player[] {
    return this.players.filter((p): p is Player => !!p && p.alive);
  }

  private markDirty(i: number): void {
    if (!this.dirtyFlag[i]) {
      this.dirtyFlag[i] = 1;
      this.dirtyList.push(i);
    }
  }

  private markDirtyAround(i: number): void {
    this.markDirty(i);
    const x = i % this.w;
    if (x > 0) this.markDirty(i - 1);
    if (x < this.w - 1) this.markDirty(i + 1);
    if (i >= this.w) this.markDirty(i - this.w);
    if (i < this.N - this.w) this.markDirty(i + this.w);
  }

  neighbors4(i: number, out: number[]): number[] {
    out.length = 0;
    const x = i % this.w;
    if (x > 0) out.push(i - 1);
    if (x < this.w - 1) out.push(i + 1);
    if (i >= this.w) out.push(i - this.w);
    if (i < this.N - this.w) out.push(i + this.w);
    return out;
  }

  private nb: number[] = [];

  private countNeighborsOwned(i: number, pid: number): number {
    let c = 0;
    for (const n of this.neighbors4(i, this.nb)) if (this.owner[n] === pid) c++;
    return c;
  }

  log(text: string, opts: { color?: string; to?: number; important?: boolean } = {}): void {
    this.events.push({ kind: 'log', text, ...opts });
  }

  structuresOf(pid: number, type?: BuildingType): Structure[] {
    return this.structures.filter((s) => s.alive && s.owner === pid && (!type || s.type === type));
  }

  countOf(pid: number, type: BuildingType): number {
    let c = 0;
    for (const s of this.structures) if (s.alive && s.owner === pid && s.type === type) c++;
    return c;
  }

  builtCount(pid: number, type: BuildingType): number {
    let c = 0;
    for (const s of this.structures) if (s.alive && s.owner === pid && s.type === type && s.progress >= 1) c++;
    return c;
  }

  buildCost(pid: number, type: BuildingType): { credits: number; metal: number } {
    const def = BUILDINGS[type];
    const mul = 1 + this.countOf(pid, type) * def.escalation;
    return { credits: Math.round(def.credits * mul), metal: Math.round(def.metal * mul) };
  }

  // ───────────────────────── apparition ─────────────────────────

  private paintSpawn(p: Player, tile: number): void {
    const cx = tile % this.w;
    const cy = (tile / this.w) | 0;
    const r = SPAWN_RADIUS;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + 1) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        const i = y * this.w + x;
        if (this.isLand(i) && this.owner[i] === 0) this.setOwner(i, p.id);
      }
    }
    p.spawned = true;
    p.spawnTile = tile;
  }

  private clearSpawn(p: Player): void {
    for (let i = 0; i < this.N; i++) if (this.owner[i] === p.id) this.setOwner(i, 0);
    p.spawned = false;
  }

  private spawnFree(tile: number, minDist: number, ignore = -1): boolean {
    if (!this.isLand(tile) || !this.map.mainland[tile]) return false;
    const x = tile % this.w;
    const y = (tile / this.w) | 0;
    for (const p of this.players) {
      if (!p || !p.spawned || p.id === ignore) continue;
      const px = p.spawnTile % this.w;
      const py = (p.spawnTile / this.w) | 0;
      if ((px - x) ** 2 + (py - y) ** 2 < minDist * minDist) return false;
    }
    return true;
  }

  private randomSpawnTile(minDist: number, ignore = -1): number {
    for (let attempt = 0; attempt < 4000; attempt++) {
      const d = attempt > 2000 ? minDist / 2 : minDist;
      const t = this.rng.int(this.N);
      if (this.spawnFree(t, d, ignore)) return t;
    }
    for (let t = 0; t < this.N; t++) if (this.isLand(t) && this.map.mainland[t] && this.owner[t] === 0) return t;
    return 0;
  }

  private spawnSpacing(): number {
    return Math.sqrt(this.map.landTiles / (this.players.length + 1)) * 0.7;
  }

  private placeBotSpawns(): void {
    const minDist = this.spawnSpacing();
    for (const p of this.players) {
      if (!p || !p.isBot) continue;
      this.paintSpawn(p, this.randomSpawnTile(minDist));
    }
  }

  /** Choix (ou déplacement) du point de départ par le joueur humain. */
  chooseSpawn(pid: number, tile: number): Result {
    if (this.phase !== 'spawn') return fail('La partie a déjà commencé');
    const p = this.player(pid);
    if (!p) return fail('Joueur inconnu');
    if (!this.isLand(tile)) return fail('Choisissez une tuile terrestre');
    if (!this.map.mainland[tile]) return fail('Choisissez une tuile du continent principal');
    if (this.owner[tile] !== 0 && this.owner[tile] !== pid) return fail('Territoire déjà occupé');
    if (!this.spawnFree(tile, 8, pid)) return fail('Trop près d\'un adversaire');
    if (p.spawned) this.clearSpawn(p);
    this.paintSpawn(p, tile);
    return OK;
  }

  startPlay(): void {
    if (this.phase !== 'spawn') return;
    for (const p of this.players) {
      if (!p) continue;
      if (!p.spawned) this.paintSpawn(p, this.randomSpawnTile(this.spawnSpacing(), p.id));
      p.troops = 1000;
    }
    this.phase = 'play';
    this.secondUpdate();
    this.log('La guerre commence. Que l\'atome vous soit favorable.', { important: true, color: '#ffd166' });
  }

  // ───────────────────────── propriété ─────────────────────────

  setOwner(i: number, newOwner: number): void {
    const old = this.owner[i];
    if (old === newOwner) return;
    this.owner[i] = newOwner;
    const op = this.players[old];
    const np = this.players[newOwner];
    if (op) op.tiles--;
    if (np) np.tiles++;
    this.markDirtyAround(i);

    const ss = this.surfStruct[i];
    if (ss >= 0) {
      const s = this.structById.get(ss)!;
      if (newOwner === 0) this.destroyStructure(s);
      else this.captureStructure(s, newOwner);
    }
    const us = this.undStruct[i];
    if (us >= 0 && newOwner !== 0) this.captureStructure(this.structById.get(us)!, newOwner);

    if (op && op.tiles <= 0 && op.alive && this.phase === 'play') this.eliminate(op, newOwner);
  }

  private captureStructure(s: Structure, newOwner: number): void {
    if (s.owner === newOwner) return;
    const prev = s.owner;
    s.owner = newOwner;
    if (s.type === 'bunker') this.collapseTunnelsOf(s.id);
    if (s.type === 'silo' || s.type === 'usilo' || s.type === 'city') {
      const np = this.players[newOwner];
      const op = this.players[prev];
      if (np && op && (np.id === this.human.id || op.id === this.human.id)) {
        this.log(`${np.name} s'empare d'un(e) ${BUILDINGS[s.type].name.toLowerCase()} de ${op.name}`, {
          color: np.id === this.human.id ? '#8f8' : '#f88',
        });
      }
    }
  }

  private destroyStructure(s: Structure): void {
    if (!s.alive) return;
    s.alive = false;
    this.structById.delete(s.id);
    if (s.underground) this.undStruct[s.tile] = -1;
    else this.surfStruct[s.tile] = -1;
    if (s.type === 'bunker') this.collapseTunnelsOf(s.id);
  }

  private eliminate(p: Player, by: number): void {
    p.alive = false;
    p.troops = 0;
    p.eliminatedBy = by;
    p.eliminatedAt = this.tick;
    this.attacks = this.attacks.filter((a) => a.attacker !== p.id);
    this.tunnels = this.tunnels.filter((t) => t.owner !== p.id);
    for (const s of this.structures) if (s.alive && s.owner === p.id) this.destroyStructure(s);
    const killer = this.players[by];
    this.log(killer ? `☠ ${p.name} a été éliminé par ${killer.name}` : `☠ ${p.name} a été rayé de la carte`, {
      important: true,
      color: '#ff8a65',
    });
  }

  // ───────────────────────── attaques ─────────────────────────

  private attackPriority(i: number, attacker: number): number {
    return this.tick + this.rng.next() * 2.5 + TERRAIN_COST[this.map.terrain[i]] - this.countNeighborsOwned(i, attacker) * 0.7;
  }

  private seedAttack(a: Attack, seeds?: number[]): void {
    const owner = this.owner;
    if (seeds) {
      for (const s of seeds) {
        for (const n of this.neighbors4(s, this.nb)) {
          if (owner[n] === a.target && this.isLand(n)) a.heap.push(this.attackPriority(n, a.attacker), n);
        }
      }
      return;
    }
    const w = this.w;
    const terrain = this.map.terrain;
    for (let i = 0; i < this.N; i++) {
      if (owner[i] !== a.target || terrain[i] < Terrain.Plains) continue;
      const x = i % w;
      if (
        (x > 0 && owner[i - 1] === a.attacker) ||
        (x < w - 1 && owner[i + 1] === a.attacker) ||
        (i >= w && owner[i - w] === a.attacker) ||
        (i < this.N - w && owner[i + w] === a.attacker)
      ) {
        a.heap.push(this.attackPriority(i, a.attacker), i);
      }
    }
  }

  /** Multiplicateur défensif (bastions, bunkers) autour d'une tuile. */
  defenseMultiplier(defender: number, i: number): number {
    const x = i % this.w;
    const y = (i / this.w) | 0;
    let mul = 1;
    for (const s of this.defensive) {
      if (s.owner !== defender) continue;
      const r = s.type === 'bastion' ? BASTION_RADIUS : BUNKER_DEFENSE_RADIUS;
      if ((s.x - x) ** 2 + (s.y - y) ** 2 <= r * r) mul *= s.type === 'bastion' ? 2.2 : 1.6;
    }
    return Math.min(mul, 4);
  }

  private defensive: Structure[] = [];

  conquestCost(attacker: number, target: number, i: number): number {
    const tc = TERRAIN_COST[this.map.terrain[i]];
    const radMul = 1 + this.rad[i] * 3;
    if (target === 0) return tc * 3.5 * radMul;
    const def = this.players[target]!;
    const garrison = def.troops / Math.max(1, def.tiles);
    return tc * radMul * this.defenseMultiplier(target, i) * (5 + garrison * 2.2);
  }

  attack(pid: number, target: number, ratio: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (target === pid) return fail('Vous ne pouvez pas vous attaquer');
    const tp = this.players[target];
    if (target !== 0 && (!tp || !tp.alive)) return fail('Cible invalide');
    let troops = Math.floor(p.troops * ratio);
    if (troops < 10) return fail('Pas assez de troupes');

    const existing = this.attacks.find((a) => a.attacker === pid && a.target === target);
    const a: Attack = existing ?? { id: this.nextId++, attacker: pid, target, troops: 0, heap: new MinHeap(), acc: 0 };
    if (!existing) {
      this.seedAttack(a);
      if (a.heap.size === 0) return fail(target === 0 ? 'Aucune terre neutre adjacente' : 'Aucune frontière commune');
    } else {
      this.seedAttack(a);
    }
    p.troops -= troops;

    // Contre-attaque : les troupes des deux offensives opposées s'annulent.
    const opp = this.attacks.find((o) => o.attacker === target && o.target === pid);
    if (opp) {
      const m = Math.min(opp.troops, troops);
      opp.troops -= m;
      troops -= m;
      if (opp.troops <= 0) this.attacks = this.attacks.filter((o) => o !== opp);
    }
    if (troops <= 0) return OK;
    a.troops += troops;
    if (!existing) this.attacks.push(a);
    return OK;
  }

  private processAttacks(): void {
    const done: Attack[] = [];
    for (const a of this.attacks) {
      const att = this.players[a.attacker];
      if (!att || !att.alive) {
        done.push(a);
        continue;
      }
      const def = a.target ? this.players[a.target] : null;
      if (a.target !== 0 && (!def || !def.alive)) {
        att.troops += a.troops;
        done.push(a);
        continue;
      }
      const speed = Math.min(60, 1 + Math.sqrt(a.troops) / (a.target === 0 ? 9 : 18));
      a.acc += speed;
      let finished = false;
      while (a.acc >= 1 && a.troops > 0) {
        const t = a.heap.pop();
        if (t < 0) {
          finished = true;
          break;
        }
        if (this.owner[t] !== a.target || this.countNeighborsOwned(t, a.attacker) === 0) continue;
        const cost = this.conquestCost(a.attacker, a.target, t);
        if (cost > a.troops) {
          if (def) def.troops = Math.max(0, def.troops - a.troops * 0.5);
          a.troops = 0;
          break;
        }
        a.troops -= cost;
        if (def) def.troops = Math.max(0, def.troops - (def.troops / Math.max(1, def.tiles)) * 0.7);
        this.setOwner(t, a.attacker);
        a.acc -= 1;
        if (!att.alive) break;
        for (const n of this.neighbors4(t, this.nb)) {
          if (this.owner[n] === a.target && this.isLand(n)) a.heap.push(this.attackPriority(n, a.attacker), n);
        }
        if (def && !def.alive) {
          finished = true;
          break;
        }
      }
      if (a.acc > 3) a.acc = 3;
      if (finished) {
        att.troops += a.troops;
        a.troops = 0;
      }
      if (a.troops <= 0.5) done.push(a);
    }
    if (done.length) this.attacks = this.attacks.filter((a) => !done.includes(a));
  }

  // ───────────────────────── constructions ─────────────────────────

  private nearestTiles(tile: number, r: number, fn: (i: number, d2: number) => void): void {
    const cx = tile % this.w;
    const cy = (tile / this.w) | 0;
    for (let dy = -r; dy <= r; dy++) {
      const y = cy + dy;
      if (y < 0 || y >= this.h) continue;
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        if (x < 0 || x >= this.w) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r) continue;
        fn(y * this.w + x, d2);
      }
    }
  }

  depositsAround(tile: number, deep: boolean): { metal: number; uranium: number } {
    const res = deep ? this.map.deepRes : this.map.surfRes;
    let metal = 0;
    let uranium = 0;
    this.nearestTiles(tile, deep ? 3 : 2, (i) => {
      if (res[i] === Res.Metal) metal++;
      else if (res[i] === Res.Uranium) uranium++;
    });
    return { metal, uranium };
  }

  canBuild(pid: number, type: BuildingType, tile: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (tile < 0 || tile >= this.N) return fail('Hors carte');
    if (this.owner[tile] !== pid) return fail('Doit être sur votre territoire');
    const def = BUILDINGS[type];
    const underground = def.layer === 'underground';
    if (!underground && this.rad[tile] > 0.5) return fail('Zone trop irradiée');
    const grid = underground ? this.undStruct : this.surfStruct;
    let blocked = false;
    const cx = tile % this.w;
    const cy = (tile / this.w) | 0;
    for (let dy = -2; dy <= 2 && !blocked; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        if (grid[y * this.w + x] >= 0) {
          blocked = true;
          break;
        }
      }
    }
    if (blocked) return fail('Trop proche d\'une autre structure');
    if (type === 'mine' || type === 'deepmine') {
      const d = this.depositsAround(tile, type === 'deepmine');
      if (d.metal + d.uranium === 0) return fail(type === 'mine' ? 'Aucun gisement à proximité' : 'Aucun filon profond à proximité');
    }
    const cost = this.buildCost(pid, type);
    if (p.credits < cost.credits) return fail(`Crédits insuffisants (${cost.credits})`);
    if (p.metal < cost.metal) return fail(`Métal insuffisant (${cost.metal})`);
    return OK;
  }

  build(pid: number, type: BuildingType, tile: number): Result {
    const r = this.canBuild(pid, type, tile);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const cost = this.buildCost(pid, type);
    p.credits -= cost.credits;
    p.metal -= cost.metal;
    const def = BUILDINGS[type];
    const s: Structure = {
      id: this.nextId++,
      type,
      owner: pid,
      tile,
      x: tile % this.w,
      y: (tile / this.w) | 0,
      underground: def.layer === 'underground',
      progress: 0,
      cooldown: 0,
      yieldMetal: 0,
      yieldUranium: 0,
      alive: true,
    };
    if (type === 'mine' || type === 'deepmine') {
      const d = this.depositsAround(tile, type === 'deepmine');
      s.yieldMetal = d.metal * (type === 'mine' ? 0.35 : 0.5);
      s.yieldUranium = d.uranium * (type === 'mine' ? 0.04 : 0.07);
    }
    this.structures.push(s);
    this.structById.set(s.id, s);
    (s.underground ? this.undStruct : this.surfStruct)[tile] = s.id;
    return OK;
  }

  // ───────────────────────── nucléaire ─────────────────────────

  readySilo(pid: number, tile: number): Structure | null {
    const tx = tile % this.w;
    const ty = (tile / this.w) | 0;
    let best: Structure | null = null;
    let bd = Infinity;
    for (const s of this.structures) {
      if (!s.alive || s.owner !== pid || (s.type !== 'silo' && s.type !== 'usilo') || s.progress < 1 || s.cooldown > 0) continue;
      if (this.owner[s.tile] !== pid) continue;
      const d = (s.x - tx) ** 2 + (s.y - ty) ** 2;
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  }

  hasSilo(pid: number): boolean {
    return this.structures.some((s) => s.alive && s.owner === pid && (s.type === 'silo' || s.type === 'usilo') && s.progress >= 1);
  }

  canLaunch(pid: number, type: NukeType, tile: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (tile < 0 || tile >= this.N) return fail('Hors carte');
    const def = NUKES[type];
    if (!this.hasSilo(pid)) return fail('Construisez d\'abord un silo');
    if (!this.readySilo(pid, tile)) return fail('Silos en rechargement');
    if (p.credits < def.credits) return fail(`Crédits insuffisants (${def.credits})`);
    if (p.metal < def.metal) return fail(`Métal insuffisant (${def.metal})`);
    if (p.uranium < def.uranium) return fail(`Uranium insuffisant (${def.uranium})`);
    return OK;
  }

  launchNuke(pid: number, type: NukeType, tile: number): Result {
    const r = this.canLaunch(pid, type, tile);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const def = NUKES[type];
    const silo = this.readySilo(pid, tile)!;
    p.credits -= def.credits;
    p.metal -= def.metal;
    p.uranium -= def.uranium;
    p.nukesLaunched++;
    silo.cooldown = SILO_COOLDOWN;
    const tx = tile % this.w;
    const ty = (tile / this.w) | 0;
    const dist = Math.hypot(tx - silo.x, ty - silo.y);
    this.missiles.push({
      id: this.nextId++, owner: pid, type, sx: silo.x, sy: silo.y, tx, ty, dist, traveled: 0, tried: new Set(),
    });
    const victim = this.players[this.owner[tile]];
    this.log(`🚀 ${p.name} lance une ${def.name}${victim && victim !== p ? ` sur ${victim.name}` : ''} !`, {
      important: !!victim && victim.id === this.human.id,
      color: '#ffb74d',
    });
    return OK;
  }

  private processMissiles(): void {
    const remove: Missile[] = [];
    for (const m of this.missiles) {
      const def = NUKES[m.type];
      m.traveled += def.speed / TPS;
      const f = Math.min(1, m.traveled / Math.max(1, m.dist));
      const x = m.sx + (m.tx - m.sx) * f;
      const y = m.sy + (m.ty - m.sy) * f;
      // Interception
      let intercepted = false;
      if (f > 0.15) {
        for (const s of this.structures) {
          if (!s.alive || s.type !== 'amd' || s.owner === m.owner || s.progress < 1 || s.cooldown > 0) continue;
          if (m.tried.has(s.id)) continue;
          if ((s.x - x) ** 2 + (s.y - y) ** 2 > AMD_RANGE * AMD_RANGE) continue;
          m.tried.add(s.id);
          s.cooldown = AMD_RELOAD;
          if (this.rng.next() < def.intercept) {
            intercepted = true;
            const op = this.players[s.owner];
            const mp = this.players[m.owner];
            this.events.push({ kind: 'intercept', x, y });
            this.log(`🛡 ${op?.name} intercepte une ${def.name} de ${mp?.name}`, { color: '#81d4fa' });
            break;
          }
        }
      }
      if (intercepted) {
        remove.push(m);
        continue;
      }
      if (f >= 1) {
        this.detonate(m);
        remove.push(m);
      }
    }
    if (remove.length) this.missiles = this.missiles.filter((m) => !remove.includes(m));
  }

  private bunkersOf(pid: number): Structure[] {
    return this.structures.filter((s) => s.alive && s.owner === pid && s.type === 'bunker' && s.progress >= 1);
  }

  sheltered(pid: number, x: number, y: number, bunkers?: Structure[]): boolean {
    const list = bunkers ?? this.bunkersOf(pid);
    const r2 = BUNKER_SHELTER_RADIUS * BUNKER_SHELTER_RADIUS;
    for (const b of list) if ((b.x - x) ** 2 + (b.y - y) ** 2 <= r2) return true;
    return false;
  }

  shelterFactor(pid: number): number {
    return Math.min(0.6, this.builtCount(pid, 'bunker') * 0.15);
  }

  private detonate(m: Missile): void {
    const def = NUKES[m.type];
    const R = def.radius;
    const cx = m.tx;
    const cy = m.ty;
    const hit = new Map<number, number>();
    const bunkerCache = new Map<number, Structure[]>();
    const center = cy * this.w + cx;

    // Les bombes anti-bunker frappent d'abord le sous-sol.
    this.nearestTiles(center, R, (i, d2) => {
      const t = Math.sqrt(d2) / R;
      const us = this.undStruct[i];
      if (us >= 0 && def.buster) this.destroyStructure(this.structById.get(us)!);
      const ss = this.surfStruct[i];
      if (ss >= 0 && t < 0.9) this.destroyStructure(this.structById.get(ss)!);
    });

    this.nearestTiles(center, R, (i, d2) => {
      const t = Math.sqrt(d2) / R;
      const r = def.radiation * (1 - 0.75 * t);
      if (r > this.rad[i] && this.isLand(i)) {
        this.rad[i] = r;
        this.radTiles.add(i);
      }
      this.markDirty(i);
      const o = this.owner[i];
      if (o === 0 || !this.isLand(i)) return;
      if (!hit.has(o)) hit.set(o, 0);
      let chance = t < 0.45 ? 1 : Math.max(0, (1 - t) * 1.5);
      if (!bunkerCache.has(o)) bunkerCache.set(o, this.bunkersOf(o));
      if (this.sheltered(o, i % this.w, (i / this.w) | 0, bunkerCache.get(o))) chance *= 0.3;
      if (this.rng.next() < chance) {
        hit.set(o, hit.get(o)! + 1);
        this.setOwner(i, 0);
      }
    });

    for (const [o, lost] of hit) {
      const p = this.players[o];
      if (!p || !p.alive) continue;
      const frac = lost / Math.max(1, p.tiles + lost);
      const kill = p.troops * Math.min(0.85, frac * 1.5 + def.shock) * (1 - this.shelterFactor(o));
      p.troops = Math.max(0, p.troops - kill);
    }

    this.winter += def.winter;
    this.events.push({ kind: 'explosion', x: cx, y: cy, r: R, nuke: m.type });
    const victim = this.players[[...hit.keys()].sort((a, b) => hit.get(b)! - hit.get(a)!)[0] ?? 0];
    const mp = this.players[m.owner];
    if (victim && victim.id !== m.owner) {
      this.log(`💥 La ${def.name} de ${mp?.name} frappe ${victim.name}`, {
        important: victim.id === this.human.id,
        color: '#ff7043',
      });
    }
  }

  // ───────────────────────── tunnels ─────────────────────────

  nearestBunker(pid: number, tile: number): Structure | null {
    const tx = tile % this.w;
    const ty = (tile / this.w) | 0;
    let best: Structure | null = null;
    let bd = Infinity;
    for (const b of this.bunkersOf(pid)) {
      if (this.owner[b.tile] !== pid) continue;
      const d = (b.x - tx) ** 2 + (b.y - ty) ** 2;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    return best;
  }

  tunnelCost(len: number): { credits: number; metal: number } {
    return { credits: Math.round(len * TUNNEL_COST_CREDITS), metal: Math.round(len * TUNNEL_COST_METAL) };
  }

  canDigTunnel(pid: number, tile: number): Result & { bunker?: Structure; length?: number } {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (tile < 0 || tile >= this.N || !this.isLand(tile)) return fail('La sortie doit être sur terre');
    if (this.owner[tile] === pid) return fail('Sortie déjà sur votre territoire');
    const b = this.nearestBunker(pid, tile);
    if (!b) return fail('Il faut un bunker terminé');
    const length = Math.hypot(b.x - (tile % this.w), b.y - ((tile / this.w) | 0));
    if (length > TUNNEL_MAX) return fail(`Trop loin du bunker (${Math.round(length)}/${TUNNEL_MAX})`);
    if (this.tunnels.filter((t) => t.owner === pid).length >= MAX_TUNNELS) return fail(`Maximum ${MAX_TUNNELS} tunnels`);
    const cost = this.tunnelCost(length);
    if (p.credits < cost.credits) return fail(`Crédits insuffisants (${cost.credits})`);
    if (p.metal < cost.metal) return fail(`Métal insuffisant (${cost.metal})`);
    return { ok: true, bunker: b, length };
  }

  digTunnel(pid: number, tile: number): Result {
    const r = this.canDigTunnel(pid, tile);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const cost = this.tunnelCost(r.length!);
    p.credits -= cost.credits;
    p.metal -= cost.metal;
    const b = r.bunker!;
    this.tunnels.push({
      id: this.nextId++, owner: pid, bunkerId: b.id, sx: b.x, sy: b.y, tx: tile % this.w, ty: (tile / this.w) | 0,
      length: r.length!, progress: 0, done: false, detectedBy: new Set(),
    });
    return OK;
  }

  tunnelAssault(pid: number, tunnelId: number, ratio: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    const t = this.tunnels.find((x) => x.id === tunnelId);
    if (!p || !p.alive || !t || t.owner !== pid) return fail('Tunnel invalide');
    if (!t.done) return fail('Tunnel en cours de creusement');
    const exit = t.ty * this.w + t.tx;
    const target = this.owner[exit];
    this.tunnels = this.tunnels.filter((x) => x !== t);
    if (target === pid) return fail('La sortie est déjà à vous');
    let troops = Math.floor(p.troops * ratio);
    if (troops < 10) return fail('Pas assez de troupes');
    p.troops -= troops;
    const cost = this.conquestCost(pid, target, exit) * 2;
    if (troops < cost) {
      this.log('L\'assaut souterrain a été repoussé à la sortie du tunnel', { to: pid, color: '#f88' });
      return OK;
    }
    troops -= cost;
    this.setOwner(exit, pid);
    const existing = this.attacks.find((a) => a.attacker === pid && a.target === target);
    const a: Attack = existing ?? { id: this.nextId++, attacker: pid, target, troops: 0, heap: new MinHeap(), acc: 0 };
    a.troops += troops;
    this.seedAttack(a, [exit]);
    if (!existing) this.attacks.push(a);
    const tp = this.players[target];
    if (tp) this.log(`⛏ Assaut souterrain de ${p.name} en plein territoire de ${tp.name} !`, {
      important: tp.id === this.human.id || pid === this.human.id,
      color: '#ce93d8',
    });
    return OK;
  }

  private collapseTunnelsOf(bunkerId: number): void {
    const before = this.tunnels.length;
    const lost = this.tunnels.filter((t) => t.bunkerId === bunkerId);
    this.tunnels = this.tunnels.filter((t) => t.bunkerId !== bunkerId);
    if (before !== this.tunnels.length) {
      for (const t of lost) this.log('Un tunnel s\'est effondré (bunker perdu)', { to: t.owner, color: '#f88' });
    }
  }

  private processTunnels(): void {
    for (const t of this.tunnels) {
      if (t.done) continue;
      t.progress += TUNNEL_SPEED / TPS;
      if (t.progress >= t.length) {
        t.progress = t.length;
        t.done = true;
        this.log('⛏ Tunnel terminé : lancez l\'assaut souterrain quand vous voulez', { to: t.owner, color: '#ce93d8' });
      }
    }
  }

  private detectTunnels(): void {
    const bunkers = this.structures.filter((s) => s.alive && s.type === 'bunker' && s.progress >= 1);
    for (const t of this.tunnels) {
      const f = t.progress / Math.max(1, t.length);
      const hx = t.sx + (t.tx - t.sx) * f;
      const hy = t.sy + (t.ty - t.sy) * f;
      for (const b of bunkers) {
        if (b.owner === t.owner || t.detectedBy.has(b.owner)) continue;
        if ((b.x - hx) ** 2 + (b.y - hy) ** 2 <= BUNKER_DETECT_RADIUS * BUNKER_DETECT_RADIUS) {
          t.detectedBy.add(b.owner);
          const op = this.players[t.owner];
          this.log(`📡 Activité sismique : ${op?.name} creuse un tunnel près de chez vous !`, {
            to: b.owner,
            important: true,
            color: '#ce93d8',
          });
        }
      }
    }
  }

  // ───────────────────────── boucle ─────────────────────────

  growthFactor(p: Player): number {
    const penalty = Math.min(0.7, this.winter * 0.035);
    const mitigation = Math.min(0.8, this.builtCount(p.id, 'bunker') * 0.2);
    return 1 - penalty * (1 - mitigation);
  }

  update(): void {
    if (this.phase === 'ended') {
      this.tick++;
      return;
    }
    if (this.phase === 'spawn') {
      this.spawnTicks--;
      if (this.spawnTicks <= 0) this.startPlay();
      this.tick++;
      return;
    }
    this.tick++;
    for (const s of this.structures) {
      if (!s.alive) continue;
      if (s.progress < 1) s.progress = Math.min(1, s.progress + 1 / (BUILDINGS[s.type].time * TPS));
      if (s.cooldown > 0) s.cooldown--;
    }
    this.processAttacks();
    this.processMissiles();
    this.processTunnels();
    for (const p of this.players) {
      if (!p || !p.alive) continue;
      if (p.troops < p.maxTroops) p.troops = Math.min(p.maxTroops, p.troops + p.regen / TPS);
      if (p.isBot && this.tick >= p.aiNext) botThink(this, p);
    }
    if (this.tick % TPS === 0) this.secondUpdate();
  }

  /** Statistiques et économie, une fois par seconde. */
  secondUpdate(): void {
    this.structures = this.structures.filter((s) => s.alive);
    this.defensive = this.structures.filter((s) => (s.type === 'bastion' || s.type === 'bunker') && s.progress >= 1);

    // Radiation : décroissance.
    for (const i of this.radTiles) {
      this.rad[i] *= 0.988;
      if (this.rad[i] < 0.03) {
        this.rad[i] = 0;
        this.radTiles.delete(i);
      }
      this.markDirty(i);
    }
    this.winter *= 0.996;

    // Passe de statistiques.
    const players = this.players;
    for (const p of players) {
      if (!p) continue;
      p.tileList = [];
      p.irradiated = 0;
      p.radSum = 0;
      p.cx = 0;
      p.cy = 0;
      p.neighbors.clear();
    }
    const { w, N, owner, rad } = this;
    const terrain = this.map.terrain;
    for (let i = 0; i < N; i++) {
      if (terrain[i] < Terrain.Plains) continue;
      const o = owner[i];
      const x = i % w;
      if (o) {
        const p = players[o]!;
        p.tileList.push(i);
        p.cx += x;
        p.cy += (i / w) | 0;
        if (rad[i] > 0.3) p.irradiated++;
        if (rad[i] > 0.05) p.radSum += rad[i];
      }
      if (x < w - 1) {
        const j = i + 1;
        if (terrain[j] >= Terrain.Plains && owner[j] !== o) this.link(o, owner[j]);
      }
      if (i + w < N) {
        const j = i + w;
        if (terrain[j] >= Terrain.Plains && owner[j] !== o) this.link(o, owner[j]);
      }
    }

    // Production des structures.
    const prod = new Map<number, { cities: number; bunkers: number; metal: number; uranium: number }>();
    for (const s of this.structures) {
      if (s.progress < 1 || owner[s.tile] !== s.owner) continue;
      let e = prod.get(s.owner);
      if (!e) prod.set(s.owner, (e = { cities: 0, bunkers: 0, metal: 0, uranium: 0 }));
      if (s.type === 'city') e.cities++;
      else if (s.type === 'bunker') e.bunkers++;
      e.metal += s.yieldMetal;
      e.uranium += s.yieldUranium;
    }

    for (const p of players) {
      if (!p || !p.alive) continue;
      p.tiles = p.tileList.length;
      if (p.tiles > 0) {
        p.cx /= p.tiles;
        p.cy /= p.tiles;
        let best = -1;
        let bd = Infinity;
        const step = Math.max(1, Math.floor(p.tiles / 1500));
        for (let k = 0; k < p.tiles; k += step) {
          const t = p.tileList[k];
          const d = (t % w - p.cx) ** 2 + (((t / w) | 0) - p.cy) ** 2;
          if (d < bd) {
            bd = d;
            best = t;
          }
        }
        p.labelTile = best;
      }
      if (this.phase !== 'play') continue;
      const e = prod.get(p.id) ?? { cities: 0, bunkers: 0, metal: 0, uranium: 0 };
      const healthy = Math.max(0, p.tiles - p.irradiated);
      const growth = this.growthFactor(p);
      p.incomeCredits = (3 + healthy * 0.035 + e.cities * 12) * growth;
      p.incomeMetal = 0.4 + healthy * 0.0008 + e.metal;
      p.incomeUranium = e.uranium;
      p.credits += p.incomeCredits;
      p.metal += p.incomeMetal;
      p.uranium += p.incomeUranium;
      p.maxTroops = 1200 + healthy * 10 + e.cities * 2500 + e.bunkers * 500;
      const shelter = this.shelterFactor(p.id);
      p.troops = Math.max(0, p.troops - p.radSum * 0.4 * (1 - shelter));
      if (p.troops > p.maxTroops) p.troops -= (p.troops - p.maxTroops) * 0.05;
      p.regen = (10 + p.maxTroops * 0.045 * Math.max(0, 1 - p.troops / p.maxTroops)) * growth;
    }

    this.detectTunnels();
    this.checkVictory();
  }

  private link(a: number, b: number): void {
    if (a) this.players[a]!.neighbors.add(b);
    if (b) this.players[b]!.neighbors.add(a);
  }

  private checkVictory(): void {
    if (this.phase !== 'play') return;
    const alive = this.alivePlayers;
    let winner: Player | null = null;
    if (alive.length === 1) winner = alive[0];
    for (const p of alive) if (p.tiles / this.map.landTiles >= VICTORY_SHARE) winner = p;
    if (winner) {
      this.phase = 'ended';
      this.winner = winner.id;
      this.log(`🏆 ${winner.name} domine le monde !`, { important: true, color: '#ffd166' });
    }
  }
}
