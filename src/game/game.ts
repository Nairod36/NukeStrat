import { inStorm, RAIN_PENALTY, stormAt } from './weather';
import { CRUISER, updateNavy, type Cruiser } from './navy';
import { Enclaves } from './enclaves';
import { cityCapacity, cityIncome, maxLevel, upgradeCost } from './upgrades';
import {
  AID_COOLDOWN_SECONDS, AID_SHARE, ALLIANCE_RENEW_SECONDS, ALLIANCE_REQUEST_SECONDS, ALLIANCE_SECONDS, SAM_FLIGHT, samCharges, samRadius, samReload, samHeight, arcHeight, BASTION_RADIUS, BATTERY_COAST_DIST,
  BOAT_MIN_TROOPS, BOAT_SPEED, BOT_NAMES, BUILDINGS, CARGO_ALLY_MUL, CARGO_BASE, CARGO_DEST_SHARE,
  CARGO_HP, CARGO_MAX_DIST, CARGO_OWN_MUL, CARGO_PER_TILE, CARGO_SPEED, ELIMINATION_LOOT, LANDING_COST_MUL, MARKET,
  MARKET_FEE, MARKET_FEE_PORT, MARKET_HISTORY, MARKET_MAX_QTY, MARKET_RES, MAX_ALLIES, MAX_BOATS, NUKES, OIL_RADIUS, OIL_YIELD,
  PLAYER_COLORS, PORT_COAST_DIST, PORT_INTERVAL, PORT_MIN_SEA, Res, SHELTER_HARDNESS, SHELTER_RADIUS, SILO_CAPACITY, SILO_COOLDOWN,
  SPAWN_RADIUS, SPAWN_SECONDS, TERRAIN_COST, TPS, TRAITOR_SECONDS, Terrain, nukeCost, validSalvo,
} from './constants';
import type { AidKind, Arc, BuildingType, Difficulty, MapType, MarketRes, NukeType } from './constants';
import { generateMap, landRegions } from './map';
import type { GameMap } from './map';
import { CAMPAIGN_MINUTES, harvest, HOLD_TICKS, relaySites, RUSH_COST, RUSH_SECONDS, workBonus } from './strategy';
import type { Reserve } from './strategy';
import { Player } from './player';
import { REGROW_CHANCE, treeHash, treeSlots } from './forestry';
import { MinHeap, RNG } from './rng';
import { botDiplomacy, botThink } from './ai';

export type Phase = 'spawn' | 'play' | 'ended';

export interface Structure {
  id: number;
  type: BuildingType;
  owner: number;
  tile: number;
  x: number;
  y: number;
  level: number;
  upgrade: number | null; // progression du niveau suivant, le niveau courant reste actif
  progress: number; // 0..1 (construction)
  cooldown: number; // ticks avant la prochaine recharge
  /** Charges prêtes : tirs d'un silo, interceptions d'un SAM. */
  siloStock: number;
  lastLaunch: number | null;
  yieldMetal: number;
  yieldUranium: number;
  /** Crédits par seconde (puits de pétrole). */
  yieldCredits: number;
  /** Port : tuile d'eau où accostent les cargos (−1 pour les autres structures). */
  dock: number;
  alive: boolean;
}

/** Progression terrestre en cases par tick. La réserve fractionnaire est conservée par front. */
export function landAdvance(committed: number, defenders: number | null): number {
  if (committed <= 0) return 0;
  // Seuls les soldats présents sur ce front et les réserves ennemies comptent.
  // Une terre neutre est distincte d'un territoire sans garnison.
  const strength = Math.sqrt(committed);
  if (defenders === null) return .4 + 16 * strength / (130 + strength);
  const share = committed / (committed + Math.max(0, defenders));
  return (.42 + 6.6 * strength / (140 + strength)) * (.15 + 1.35 * share);
}

export interface Attack {
  id: number;
  attacker: number;
  target: number; // 0 = neutre
  troops: number;
  focus?: number;
  /** Première case du front, fixe pour le défenseur même après un renfort. */
  origin?: number;
  /** Dernière case conquise, ou case de départ avant le premier tick. */
  front?: number;
  heap: MinHeap<{ tile: number; depth: number }>;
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
  arc?: Arc;
  /** Pays visé au départ, même si la frontière se déplace ensuite. */
  target?: number;
  /** Une seule réponse par projectile, conservée jusqu’au contact visuel. */
  response?: { owner: number; x: number; y: number; start: number; end: number };
  /** Décalage purement visuel des traînées d’une même salve. */
  lane?: number;
}

/** Navire de débarquement : suit `path` (tuiles d'eau) puis débarque sur `target`. */
export interface Boat {
  returning?: boolean;
  id: number;
  owner: number;
  troops: number;
  /** Tuiles d'eau, du rivage de départ à celui d'arrivée. */
  path: number[];
  /** Position (index flottant) dans `path`. */
  pos: number;
  /** Tuile terrestre de débarquement. */
  target: number;
  /** Tick du dernier obus reçu d'une batterie côtière (-1 : jamais). */
  hitTick: number;
}

/** Cargo d'un port de commerce : il paie son propriétaire à l'arrivée, sauf si une batterie le coule en route. */
export interface Cargo {
  id: number;
  owner: number;
  /** Identifiants des ports de départ et d'arrivée (structures). */
  from: number;
  to: number;
  /** Tuiles d'eau du trajet, du quai de départ au quai d'arrivée. */
  path: number[];
  /** Position le long du trajet (index flottant), comme Boat. */
  pos: number;
  /** Valeur de la cargaison en crédits. */
  value: number;
  /** Obus encore encaissables. */
  hp: number;
  /** Tick du dernier obus encaissé (−1 : jamais touché). */
  hitTick: number;
}

/** Cours d'une ressource au marché mondial. */
export interface MarketState {
  /** Prix unitaire hors taxe, en crédits. */
  price: number;
  /** Derniers prix (un point toutes les 5 s, le plus récent en dernier). */
  history: number[];
  phase: number;
}

export interface AllianceRequest {
  from: number;
  to: number;
  /** Tick d'expiration de la demande. */
  expires: number;
}

export type GameEvent =
  | { kind: 'log'; text: string; color?: string; to?: number; important?: boolean }
  | { kind: 'explosion'; x: number; y: number; r: number; nuke: NukeType; missile: number }
  | { kind: 'intercept'; x: number; y: number; missile: number }
  | { kind: 'launch'; owner: number; target: number; nuke: NukeType }
  | { kind: 'response'; owner: number; target: number }
  | { kind: 'frontLoss'; tile: number; lost: number; attacker: number; owner: number }
  | { kind: 'arrival'; owner: number }
  | { kind: 'complete'; owner: number; tile: number; level: number }
  /** Obus d'une batterie côtière (coordonnées en tuiles, comme les autres effets : le renderer ajoute 0.5). */
  | { kind: 'shot'; x1: number; y1: number; x2: number; y2: number; sunk: boolean }
  /** Rentrée d'argent localisée (livraison d'un cargo, cargaison saisie) pour le joueur `to`. */
  | { kind: 'income'; x: number; y: number; amount: number; to: number };

export interface GameOptions {
  width: number;
  height: number;
  seed: number;
  bots: number;
  difficulty: Difficulty;
  playerName: string;
  mapType: MapType;
  campaign?: boolean;
  /** Couleur de l'humain (index dans PLAYER_COLORS, 0 par défaut). */
  colorIndex?: number;
  /** En réseau, les humains précèdent les IA. Le point de vue reste local. */
  seats?: { name: string; color: number }[];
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
  readonly enclaves: Enclaves;
  rad: Float32Array;
  /** Empreinte durable du relief. Le bord surélevé et la cuvette restent des terres jouables. */
  scars: Uint8Array;
  scarVersion = 0;
  /** Arbres abattus par tuile de forêt (0 à treeSlots), tuiles concernées et compteur de changements pour le rendu. */
  felled: Uint8Array;
  felledTiles = new Set<number>();
  fellVersion = 0;
  private coastChanged = false;
  radTiles = new Set<number>();
  surfStruct: Int32Array;

  players: (Player | null)[] = [null];
  human: Player;
  structures: Structure[] = [];
  structById = new Map<number, Structure>();
  attacks: Attack[] = [];
  missiles: Missile[] = [];
  boats: Boat[] = [];
  cargos: Cargo[] = [];
  cruisers: Cruiser[] = [];
  /** Étendue d'eau par tuile (identifiant ≥ 0, −1 sur terre) et taille de chacune. */
  seaId: Int32Array;
  seaSize: number[] = [];
  market: Record<MarketRes, MarketState>;
  /** Routes maritimes entre deux ports, par paire d'identifiants (null : pas de route). */
  private routes = new Map<number, number[] | null>();
  events: GameEvent[] = [];

  /** Alliances en cours : clé de paire → tick d'expiration. */
  private allianceUntil = new Map<number, number>();
  allianceRequests: AllianceRequest[] = [];
  /** Incrémenté à chaque changement diplomatique (le rendu et le HUD se rafraîchissent). */
  diploVersion = 0;
  /** Tuiles terrestres côtières (cibles de débarquement). */
  coastLand: number[] = [];

  dirtyFlag: Uint8Array;
  dirtyList: number[] = [];

  rng: RNG;
  tick = 0;
  phase: Phase = 'spawn';
  spawnTicks = SPAWN_SECONDS * TPS;
  winter = 0;
  winner = -1;
  private nextId = 1;

  readonly relays: number[];
  leader = 0;
  heldTicks = 0;
  relayWin = false;

  constructor(public opts: GameOptions, localId = 1) {
    this.rng = new RNG(opts.seed ^ 0x5eed);
    this.map = generateMap(opts.width, opts.height, opts.seed, opts.mapType);
    this.relays = relaySites(this.map);
    this.w = this.map.w;
    this.h = this.map.h;
    this.N = this.w * this.h;
    this.owner = new Uint8Array(this.N);
    this.enclaves = new Enclaves(this.N);
    this.scars = new Uint8Array(this.N);
    this.felled = new Uint8Array(this.N);
    this.rad = new Float32Array(this.N);
    this.surfStruct = new Int32Array(this.N).fill(-1);
    this.dirtyFlag = new Uint8Array(this.N);

    for (let i = 0; i < this.N; i++) if (this.map.coast[i] === 1) this.coastLand.push(i);
    this.seaId = new Int32Array(this.N).fill(-1);
    this.labelSeas();
    this.market = {
      metal: { price: MARKET.metal.base, history: [MARKET.metal.base], phase: this.rng.next() * 6.28 },
      uranium: { price: MARKET.uranium.base, history: [MARKET.uranium.base], phase: this.rng.next() * 6.28 },
    };

    const ci = Math.max(0, Math.min(PLAYER_COLORS.length - 1, opts.colorIndex ?? 0));
    const seats = opts.seats ?? [{ name: opts.playerName || 'Vous', color: ci }];
    for (const seat of seats) this.players.push(new Player(this.players.length, seat.name, PLAYER_COLORS[seat.color], false));
    this.human = this.players[localId]!;
    const botColors = PLAYER_COLORS.filter((_, k) => !seats.some((s) => s.color === k));
    const names = this.rng.shuffle([...BOT_NAMES]);
    for (let i = 0; i < opts.bots; i++) {
      const id = this.players.length;
      const p = new Player(id, names[i % names.length], botColors[i % botColors.length], true, opts.difficulty);
      p.aiNext = this.rng.int(20);
      this.players.push(p);
    }
    this.placeBotSpawns();
  }

  // ───────────────────────── utilitaires ─────────────────────────

  /** Numérote les étendues d'eau (mers, lacs) : deux quais ne sont reliés que dans la même. */
  private labelSeas(): void {
    const { w, N, seaId } = this;
    const terrain = this.map.terrain;
    const stack: number[] = [];
    for (let s = 0; s < N; s++) {
      if (terrain[s] >= Terrain.Plains || seaId[s] >= 0) continue;
      const id = this.seaSize.length;
      let size = 0;
      seaId[s] = id;
      stack.push(s);
      while (stack.length) {
        const t = stack.pop()!;
        size++;
        const x = t % w;
        if (x > 0 && terrain[t - 1] < Terrain.Plains && seaId[t - 1] < 0) { seaId[t - 1] = id; stack.push(t - 1); }
        if (x < w - 1 && terrain[t + 1] < Terrain.Plains && seaId[t + 1] < 0) { seaId[t + 1] = id; stack.push(t + 1); }
        if (t >= w && terrain[t - w] < Terrain.Plains && seaId[t - w] < 0) { seaId[t - w] = id; stack.push(t - w); }
        if (t < N - w && terrain[t + w] < Terrain.Plains && seaId[t + w] < 0) { seaId[t + w] = id; stack.push(t + w); }
      }
      this.seaSize.push(size);
    }
  }

  isLand(i: number): boolean {
    return this.map.terrain[i] >= Terrain.Plains;
  }

  player(id: number): Player | null {
    return this.players[id] ?? null;
  }

  get alivePlayers(): Player[] {
    return this.players.filter((p): p is Player => !!p && p.alive);
  }

  markDirty(i: number): void {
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

  // Le calcul de priorité peut être imbriqué dans un parcours de this.nb.
  private readonly supportNeighbors: number[] = [];

  private countNeighborsOwned(i: number, pid: number): number {
    let c = 0;
    for (const n of this.neighbors4(i, this.supportNeighbors)) if (this.owner[n] === pid) c++;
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
    if (!this.isLand(tile) || !this.map.spawnable[tile]) return false;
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
    for (let t = 0; t < this.N; t++) if (this.isLand(t) && this.map.spawnable[t] && this.owner[t] === 0) return t;
    return 0;
  }

  private spawnSpacing(): number {
    return Math.sqrt(this.map.landTiles / (this.players.length + 1)) * 0.86;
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
    if (!this.map.spawnable[tile]) return fail('Île trop petite pour s\'y installer');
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
      // Le compte à rebours du placement ne doit jamais écourter la phase d'expansion.
      const delay = { easy: 30, normal: 24, hard: 18 }[p.difficulty];
      p.aiBuildNext = this.tick + delay * TPS + 3 * p.aiNext;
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
    this.enclaves.changed(i);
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

    if (op && op.tiles <= 0 && op.alive && this.phase === 'play') this.eliminate(op, newOwner);
  }

  private captureStructure(s: Structure, newOwner: number): void {
    if (s.owner === newOwner) return;
    const prev = s.owner;
    this.loseStructure(s);
    s.owner = newOwner;
    this.addCapacity(s, this.capacity(s));
    if (s.type === 'silo' || s.type === 'city') {
      const np = this.players[newOwner];
      const op = this.players[prev];
      if (np && op && (np.id === this.human.id || op.id === this.human.id)) {
        this.log(`${np.name} s'empare d'un(e) ${BUILDINGS[s.type].name.toLowerCase()} de ${op.name}`, {
          color: np.id === this.human.id ? '#8f8' : '#f88',
        });
      }
    }
  }

  private capacity(s: Structure): number {
    if (s.progress < 1) return 0;
    if (s.type === 'city') return cityCapacity(s.level);
    if (s.type === 'shelter') return 500 * s.level;
    if (s.type === 'battery') return 500 * (s.level - 1);
    return 0;
  }

  // Les premières terres permettent de s'installer. Au-delà, la croissance
  // dépend des villes. Les bâtiments auxiliaires ne remplacent pas une ville.
  private manpower(p: Player): number {
    return 1200 + Math.min(1800, 6 * Math.max(0, p.tiles - p.irradiated))
      + Math.min(1000, p.supportCapacity) + p.citySlots;
  }

  private addCapacity(s: Structure, delta: number): void {
    if (!delta) return;
    const p = this.players[s.owner]!;
    if (s.type === 'city') p.citySlots = Math.max(0, p.citySlots + delta);
    else p.supportCapacity = Math.max(0, p.supportCapacity + delta);
    p.maxTroops = this.manpower(p);
  }

  private scaleForces(p: Player, factor: number): void {
    p.troops *= factor;
    for (const a of this.attacks) if (a.attacker === p.id) a.troops *= factor;
    for (const b of this.boats) if (b.owner === p.id) b.troops *= factor;
  }

  /** Les effectifs en mission restent comptés dans la capacité nationale. */
  deployedTroops(pid: number): number {
    let n = 0;
    for (const a of this.attacks) if (a.attacker === pid) n += a.troops;
    for (const b of this.boats) if (b.owner === pid) n += b.troops;
    return n;
  }

  totalTroops(pid: number): number {
    return this.players[pid]!.troops + this.deployedTroops(pid);
  }

  /** Même perte relative à domicile, au front et en mer. Un chantier n'a pas encore d'effectif. */
  private loseStructure(s: Structure): void {
    const p = this.players[s.owner];
    if (!p?.alive || s.progress < 1) return;
    const capacity = this.capacity(s);
    const previous = p.maxTroops;
    this.addCapacity(s, -capacity);
    const keep = capacity ? Math.min(1, p.maxTroops / previous) : 1 - 0.02 * s.level;
    this.scaleForces(p, keep);
    if (s.type === 'city' && !p.citySlots && p.tiles > 0) {
      this.log('Dernière ville perdue · capacité réduite à ' + p.maxTroops + '. Reconstruisez une ville.', { to: p.id, important: true });
    }
  }

  private destroyStructure(s: Structure): void {
    if (!s.alive) return;
    this.loseStructure(s);
    s.alive = false;
    this.structById.delete(s.id);
    this.surfStruct[s.tile] = -1;
  }

  private eliminate(p: Player, by: number): void {
    p.alive = false;
    p.troops = 0;
    p.eliminatedBy = by;
    p.eliminatedAt = this.tick;
    this.attacks = this.attacks.filter((a) => a.attacker !== p.id);
    this.boats = this.boats.filter((b) => b.owner !== p.id);
    this.cargos = this.cargos.filter((c) => c.owner !== p.id);
    this.cruisers = this.cruisers.filter(c => c.owner !== p.id);
    for (const k of [...this.allianceUntil.keys()]) if (k >> 8 === p.id || (k & 255) === p.id) this.allianceUntil.delete(k);
    this.allianceRequests = this.allianceRequests.filter((r) => r.from !== p.id && r.to !== p.id);
    this.diploVersion++;
    for (const s of this.structures) if (s.alive && s.owner === p.id) this.destroyStructure(s);
    const killer = this.players[by];
    this.log(killer ? `☠ ${p.name} a été éliminé par ${killer.name}` : `☠ ${p.name} a été rayé de la carte`, {
      important: true,
      color: '#ff8a65',
    });
    // Enregistrer les montants réellement versés avant de vider les stocks du vaincu.
    if (killer?.alive) {
      const loot = {
        nation: p.id, tick: this.tick,
        credits: Math.floor(p.credits * ELIMINATION_LOOT),
        metal: p.metal * ELIMINATION_LOOT,
        uranium: p.uranium * ELIMINATION_LOOT,
      };
      killer.credits += loot.credits;
      killer.metal += loot.metal;
      killer.uranium += loot.uranium;
      killer.conquests = [...killer.conquests, loot];
    }
    p.credits = 0;
    p.metal = 0;
    p.uranium = 0;
  }

  // ───────────────────────── attaques ─────────────────────────

  private queueTile(a: Attack, tile: number, depth: number): void {
    // Chaque pas depuis la frontière coûte plus que le gain maximal vers la cible.
    // Le front s'élargit donc aussi quand plusieurs cases sont prises au même tick.
    const { focus } = a;
    const distance = focus === undefined ? 0 :
      Math.sqrt((tile % this.w - focus % this.w) ** 2 + (Math.floor(tile / this.w) - Math.floor(focus / this.w)) ** 2);
    const support = this.countNeighborsOwned(tile, a.attacker);
    const priority = depth + distance * 0.55 + TERRAIN_COST[this.map.terrain[tile]] + this.rng.next() * 1.5 - support * 0.7;
    a.heap.push(priority, { tile, depth });
  }

  private extendFront(a: Attack, from: number, depth: number): void {
    for (const n of this.neighbors4(from, this.nb)) {
      if (this.owner[n] === a.target && this.isLand(n)) this.queueTile(a, n, depth);
    }
  }

  private seedAttack(a: Attack): void {
    const owner = this.owner;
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
        this.queueTile(a, i, 0);
      }
    }
  }

  /** Multiplicateur défensif (bastions) autour d'une tuile. */
  defenseMultiplier(defender: number, i: number): number {
    const x = i % this.w;
    const y = (i / this.w) | 0;
    let mul = 1;
    for (const s of this.defensive) {
      if (!s.alive || s.owner !== defender) continue;
      if ((s.x - x) ** 2 + (s.y - y) ** 2 <= BASTION_RADIUS * BASTION_RADIUS) mul *= 2.2 + (s.level - 1) * 0.5;
    }
    return Math.min(mul, 4);
  }

  private defensive: Structure[] = [];

  conquestCost(attacker: number, target: number, i: number): number {
    const tc = TERRAIN_COST[this.map.terrain[i]];
    const radMul = 1 + this.rad[i] * 3;
    if (target === 0) return tc * 2.8 * radMul;
    const def = this.players[target]!;
    const garrison = def.troops / Math.max(1, def.tiles);
    const isolated = this.enclaves.owner[i] === target;
    const cost = tc * radMul * this.defenseMultiplier(target, i) * (5 + garrison * 2.2);
    return isolated ? cost * 0.45 : cost;
  }

  attack(pid: number, target: number, ratio: number, focus?: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (target === pid) return fail('Vous ne pouvez pas vous attaquer');
    const tp = this.players[target];
    if (target !== 0 && (!tp || !tp.alive)) return fail('Cible invalide');
    if (this.areAllied(pid, target)) return fail(`${tp!.name} est votre allié : rompez d'abord l'alliance`);
    let troops = Math.floor(p.troops * ratio);
    if (troops < 10) return fail('Pas assez de troupes');

    const existing = this.attacks.find((a) => a.attacker === pid && a.target === target);
    const a: Attack = existing ?? { id: this.nextId++, attacker: pid, target, troops: 0, heap: new MinHeap(), acc: 0 };
    // Un renfort repart de la frontière actuelle, sans mélanger deux origines de profondeur.
    if (existing) a.heap = new MinHeap();
    if (focus !== undefined) a.focus = focus;
    this.seedAttack(a);
    a.origin ??= a.heap.peek()?.tile;
    a.front ??= a.origin;
    if (!existing && a.heap.size === 0) return fail(target === 0 ? 'Aucune terre neutre adjacente' : 'Aucune frontière commune');
    p.troops -= troops;

    // Contre-attaque : les troupes des deux offensives opposées s'annulent.
    const opp = this.attacks.find((o) => o.attacker === target && o.target === pid);
    if (opp) troops -= this.interceptTroops(opp, troops);
    if (troops <= 0) return OK;
    a.troops += troops;
    if (!existing) this.attacks.push(a);
    return OK;
  }

  private interceptTroops(attack: Attack, troops: number): number {
    const used = Math.min(attack.troops, troops);
    attack.troops -= used;
    if (attack.troops <= 0) this.attacks = this.attacks.filter((a) => a !== attack);
    return used;
  }

  /** Contrer uniquement l'offensive indiquée, sans lancer une invasion avec le surplus. */
  counter(pid: number, id: number, ratio: number): Result {
    const p = this.player(pid);
    if (this.phase !== 'play' || !p?.alive) return fail('Action indisponible');
    const attack = this.attacks.find((a) => a.id === id && a.target === pid);
    if (!attack || attack.troops <= 0) return fail('Cette attaque n’est plus en cours');
    if (!Number.isFinite(ratio) || ratio < 0.05 || ratio > 1) return fail('Proportion invalide');
    const troops = Math.floor(p.troops * ratio);
    if (troops < 10) return fail('Pas assez de troupes');
    p.troops -= this.interceptTroops(attack, troops);
    return OK;
  }

  /** L'identifiant distingue une mission terminée d'une nouvelle attaque sur la même cible. */
  retreat(pid: number, id: number): Result {
    const p = this.player(pid);
    if (this.phase !== 'play' || !p?.alive) return fail('Action indisponible');
    const front = this.attacks.findIndex((a) => a.id === id && a.attacker === pid);
    if (front >= 0) {
      p.troops += this.attacks.splice(front, 1)[0].troops;
      return OK;
    }
    const boat = this.boats.find((b) => b.id === id && b.owner === pid);
    if (!boat || boat.returning) return fail('Opération terminée ou indisponible');
    // Demi-tour sans téléportation. Le segment entamé est parcouru en sens inverse.
    const last = Math.ceil(boat.pos);
    boat.path = boat.path.slice(0, last + 1).reverse();
    boat.pos = last - boat.pos;
    boat.returning = true;
    return OK;
  }

  get storm() {
    return stormAt(this.opts.seed, this.tick, this.w, this.h);
  }

  frontSpeed(a: Attack): number {
    const pace = inStorm(this.storm, a.front ?? a.origin, this.w) ? 1 - RAIN_PENALTY / 100 : 1;
    return landAdvance(a.troops, a.target ? this.players[a.target]!.troops : null) * pace;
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
      a.acc += this.frontSpeed(a);
      let finished = false;
      while (a.acc >= 1 && a.troops > 0) {
        const next = a.heap.pop();
        if (!next) {
          finished = true;
          break;
        }
        const t = next.tile;
        if (!this.isLand(t) || this.owner[t] !== a.target || this.countNeighborsOwned(t, a.attacker) === 0) continue;
        const cost = this.conquestCost(a.attacker, a.target, t);
        if (cost > a.troops) {
          if (def) def.troops = Math.max(0, def.troops - a.troops * 0.5);
          a.troops = 0;
          break;
        }
        a.troops -= cost;
        if (def) def.troops = Math.max(0, def.troops - (def.troops / Math.max(1, def.tiles)) * 0.7);
        this.setOwner(t, a.attacker);
        a.front = t;
        a.acc -= 1;
        if (!att.alive) break;
        this.extendFront(a, t, next.depth + 1);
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

  depositsAround(tile: number): { metal: number; uranium: number; oil: number } {
    const res = this.map.surfRes;
    let metal = 0;
    let uranium = 0;
    let oil = 0;
    this.nearestTiles(tile, 2, (i) => {
      if (res[i] === Res.Metal) metal++;
      else if (res[i] === Res.Uranium) uranium++;
      else if (res[i] === Res.Oil) oil++;
    });
    return { metal, uranium, oil };
  }

  /** Tuiles de pétrole dans le rayon d'un puits posé sur `tile`. */
  oilAround(tile: number): number {
    const res = this.map.surfRes;
    let oil = 0;
    this.nearestTiles(tile, OIL_RADIUS, (i) => {
      if (res[i] === Res.Oil) oil++;
    });
    return oil;
  }

  /** Quai d'un port posé sur `tile` : l'eau de pleine mer la plus proche, −1 s'il n'y en a pas à portée. */
  dockOf(tile: number): number {
    let best = -1;
    let bd = Infinity;
    this.nearestTiles(tile, PORT_COAST_DIST, (i, d2) => {
      const sea = this.seaId[i];
      if (sea < 0 || this.seaSize[sea] < PORT_MIN_SEA || d2 >= bd) return;
      bd = d2;
      best = i;
    });
    return best;
  }

  canBuild(pid: number, type: BuildingType, tile: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (tile < 0 || tile >= this.N) return fail('Hors carte');
    if (this.owner[tile] !== pid) return fail('Doit être sur votre territoire');
    if (this.relays.includes(tile)) return fail('Emplacement réservé au relais');
    if (this.rad[tile] > 0.5) return fail('Zone trop irradiée');
    const grid = this.surfStruct;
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
    if (type === 'mine') {
      const d = this.depositsAround(tile);
      if (d.metal + d.uranium === 0) return fail('Aucun gisement de métal ou d\'uranium à proximité');
    }
    if (type === 'oilwell' && this.oilAround(tile) === 0) return fail('Aucun gisement de pétrole à proximité');
    if (type === 'port' && this.dockOf(tile) < 0) return fail(`Doit être à ${PORT_COAST_DIST} cases de la mer au plus`);
    if (type === 'battery' && !this.nearSea(tile, BATTERY_COAST_DIST)) return fail(`Doit être à ${BATTERY_COAST_DIST} cases de la mer au plus`);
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
    const s: Structure = {
      id: this.nextId++,
      type,
      owner: pid,
      tile,
      x: tile % this.w,
      y: (tile / this.w) | 0,
      level: 1,
      upgrade: null,
      progress: 0,
      cooldown: 0,
      siloStock: type === 'silo' ? SILO_CAPACITY : type === 'amd' ? samCharges(1) : 0,
      lastLaunch: null,
      yieldMetal: 0,
      yieldUranium: 0,
      yieldCredits: 0,
      dock: -1,
      alive: true,
    };
    if (type === 'mine') {
      const d = this.depositsAround(tile);
      s.yieldMetal = d.metal * 0.35;
      s.yieldUranium = d.uranium * 0.04;
    } else if (type === 'oilwell') {
      s.yieldCredits = this.oilAround(tile) * OIL_YIELD;
    } else if (type === 'port') {
      s.dock = this.dockOf(tile);
    }
    this.structures.push(s);
    this.structById.set(s.id, s);
    this.surfStruct[tile] = s.id;
    return OK;
  }

  canUpgrade(pid: number, id: number): Result {
    const p = this.player(pid);
    const s = this.structById.get(id);
    if (!p?.alive || this.phase !== 'play' || !s?.alive || s.owner !== pid) return fail('Bâtiment indisponible');
    if (s.progress < 1 || s.upgrade !== null) return fail('Chantier en cours');
    if (s.level >= maxLevel(s.type)) return fail('Niveau maximal');
    const cost = upgradeCost(s);
    if (p.credits < cost.credits || p.metal < cost.metal) return fail('Ressources insuffisantes');
    return OK;
  }

  upgrade(pid: number, id: number): Result {
    const result = this.canUpgrade(pid, id);
    if (!result.ok) return result;
    const s = this.structById.get(id)!;
    const p = this.players[pid]!;
    const cost = upgradeCost(s);
    p.credits -= cost.credits;
    p.metal -= cost.metal;
    s.upgrade = 0;
    return OK;
  }

  // ───────────────────────── nucléaire ─────────────────────────

  private activeSilo(s: Structure, pid: number): boolean {
    return s.alive && s.type === 'silo' && s.progress >= 1 && s.owner === pid && this.owner[s.tile] === pid;
  }

  hasSilo(pid: number): boolean {
    return this.structures.some((s) => this.activeSilo(s, pid));
  }

  siloStatus(pid: number) {
    let ready = 0, capacity = 0, reload = 0;
    for (const s of this.structures) {
      if (!this.activeSilo(s, pid)) continue;
      capacity += SILO_CAPACITY;
      ready += s.siloStock;
      if (s.cooldown && (!reload || s.cooldown < reload)) reload = s.cooldown;
    }
    return { ready, capacity, reload };
  }

  /** Le survol et la commande lisent les mêmes emplacements, sans réserver le stock. */
  salvoSources(pid: number, tile: number, count: number): Structure[] {
    const tx = tile % this.w, ty = Math.floor(tile / this.w);
    const dist = (s: Structure) => (s.x - tx) ** 2 + (s.y - ty) ** 2;
    const silos = this.structures.filter(s => this.activeSilo(s, pid) && s.siloStock > 0);
    silos.sort((a, b) => dist(a) - dist(b));
    const sources: Structure[] = [];
    for (const s of silos) {
      for (let i = 0; i < s.siloStock && sources.length < count; i++) sources.push(s);
      if (sources.length === count) break;
    }
    return sources;
  }

  canLaunch(pid: number, type: NukeType, tile: number, count = 1): Result {
    if (this.phase !== 'play') return fail('La partie n’a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (!Number.isInteger(tile) || tile < 0 || tile >= this.N) return fail('Hors carte');
    if (!validSalvo(count)) return fail('Taille de salve invalide');
    if (this.areAllied(pid, this.owner[tile])) return fail('On ne bombarde pas un allié');
    const stock = this.siloStatus(pid);
    if (!stock.capacity) return fail('Construisez d’abord un silo');
    if (stock.ready < count) return fail(stock.ready ? 'Pas assez de tirs disponibles' : 'Silos en rechargement');
    const cost = nukeCost(type, count);
    if (p.credits < cost.credits) return fail(`Crédits insuffisants (${cost.credits})`);
    if (p.metal < cost.metal) return fail(`Métal insuffisant (${cost.metal})`);
    if (p.uranium < cost.uranium) return fail(`Uranium insuffisant (${cost.uranium})`);
    return OK;
  }

  launchNuke(pid: number, type: NukeType, tile: number, count = 1, arc: Arc = 'standard'): Result {
    // Réserver toute la salve en une commande, même quand plusieurs silos y contribuent.
    const r = this.canLaunch(pid, type, tile, count);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const cost = nukeCost(type, count);
    p.credits -= cost.credits;
    p.metal -= cost.metal;
    p.uranium -= cost.uranium;
    p.nukesLaunched += count;
    const tx = tile % this.w;
    const ty = (tile / this.w) | 0;
    const target = this.owner[tile];
    for (const [i, silo] of this.salvoSources(pid, tile, count).entries()) {
      silo.siloStock--;
      silo.lastLaunch = this.tick;
      if (!silo.cooldown) silo.cooldown = SILO_COOLDOWN;
      this.setPrice('uranium', this.market.uranium.price * 1.04);
      this.missiles.push({
        id: this.nextId++, owner: pid, type, target, arc, sx: silo.x, sy: silo.y, tx, ty,
        dist: Math.hypot(tx - silo.x, ty - silo.y), traveled: 0, lane: i - (count - 1) / 2,
      });
    }
    const victim = this.players[this.owner[tile]];
    this.events.push({ kind: 'launch', owner: pid, target, nuke: type });
    const bomb = NUKES[type].name;
    const subject = pid === this.human.id ? 'Vous lancez' : p.name + ' lance';
    const destination = victim && victim !== p ? ' sur ' + (victim.id === this.human.id ? 'vous' : victim.name) : '';
    this.log(`🚀 ${subject} ${count === 1 ? 'une ' + bomb : count + ' × ' + bomb}${destination} !`, {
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
      if (m.dist - m.traveled < 1e-8) m.traveled = m.dist;
      const f = m.dist > 0 ? Math.min(1, m.traveled / m.dist) : 1;
      const x = m.sx + (m.tx - m.sx) * f;
      const y = m.sy + (m.ty - m.sy) * f;
      // Règle d’arcade : une charge neutralise un projectile. Une station de niveau N
      // arrête jusqu’à N projectiles d’une même salve, puis recharge une charge à la fois.
      if (!m.response) {
        for (const s of this.structures) {
          if (!s.alive || s.type !== 'amd' || s.progress < 1 || s.siloStock < 1) continue;
          if (s.owner === m.owner || this.areAllied(s.owner, m.owner)) continue;
          if ((s.x - x) ** 2 + (s.y - y) ** 2 > samRadius(s.level) ** 2) continue;
          if (arcHeight(m.dist, m.arc, f) > samHeight(s.level)) continue;
          s.siloStock--;
          if (!s.cooldown) s.cooldown = samReload(s.level);
          const remaining = Math.ceil((m.dist - m.traveled) * TPS / def.speed);
          m.response = { owner: s.owner, x: s.x, y: s.y, start: this.tick, end: this.tick + Math.max(0, Math.min(remaining, SAM_FLIGHT)) };
          this.events.push({ kind: 'response', owner: s.owner, target: m.owner });
          break;
        }
      }
      if (m.response && (this.tick >= m.response.end || f >= 1)) {
        const name = this.players[m.response.owner]?.name;
        this.events.push({ kind: 'intercept', x, y, missile: m.id });
        this.log(`🛡 ${name} intercepte une ${def.name} de ${this.players[m.owner]?.name}`, { color: '#81d4fa' });
        remove.push(m);
        continue;
      }
      if (f >= 1) {
        this.detonate(m);
        remove.push(m);
      }
    }
    // Une seule reconstruction par tick, même si plusieurs cratères se recouvrent.
    if (this.coastChanged) {
      Object.assign(this.map, landRegions(this.w, this.h, this.map.terrain));
      this.coastLand.length = 0;
      for (let i = 0; i < this.N; i++) if (this.map.coast[i] === 1) this.coastLand.push(i);
      this.seaId.fill(-1);
      this.routes.clear();
      this.seaSize.length = 0;
      this.labelSeas();
      this.coastChanged = false;
    }
    if (remove.length) this.missiles = this.missiles.filter((m) => !remove.includes(m));
  }

  private sheltersOf(pid: number): Structure[] {
    return this.structures.filter((s) => s.alive && s.owner === pid && s.type === 'shelter' && s.progress >= 1);
  }

  /** Vrai si (x, y) est dans le rayon d'un abri antiatomique terminé de `pid`. */
  sheltered(pid: number, x: number, y: number, shelters?: Structure[]): boolean {
    const list = shelters ?? this.sheltersOf(pid);
    const r2 = SHELTER_RADIUS * SHELTER_RADIUS;
    for (const b of list) if ((b.x - x) ** 2 + (b.y - y) ** 2 <= r2) return true;
    return false;
  }

  shelterFactor(pid: number): number {
    return Math.min(0.6, this.builtCount(pid, 'shelter') * 0.15);
  }

  /** Seules les terres basses reliées à une étendue d’eau par le creux du cratère sont submergées. */
  private floodCrater(center: number, radius: number, high: boolean): void {
    const map = this.map;
    const basin = new Set<number>();
    const edge: number[] = [];
    this.nearestTiles(center, radius, (i, d2) => {
      if (!this.isLand(i)) { edge.push(i); return; }
      if (this.surfStruct[i] >= 0 || this.relays.includes(i)) return;
      const depth = 1 - d2 / (radius * radius);
      if (map.elev[i] < 0.06 + (high ? 0.51 : 0.32) * depth) basin.add(i);
    });
    const adjacent: number[] = [];
    while (edge.length && basin.size) {
      for (const i of this.neighbors4(edge.pop()!, adjacent)) {
        if (!basin.delete(i)) continue;
        this.setOwner(i, 0);
        map.terrain[i] = Terrain.Water;
        map.elev[i] = -0.07 - this.scars[i] / 1800;
        map.surfRes[i] = Res.None;
        this.rad[i] = 0;
        this.radTiles.delete(i);
        this.markDirtyAround(i);
        this.coastChanged = true;
        edge.push(i);
      }
    }
  }

  private detonate(m: Missile): void {
    const def = NUKES[m.type];
    const R = def.radius;
    const cx = m.tx;
    const cy = m.ty;
    const hit = new Map<number, number>();
    const shelterCache = new Map<number, Structure[]>();
    /** Tuiles touchées abritées, par joueur : les troupes qui s'y trouvent survivent. */
    const covered = new Map<number, number>();
    const touched = new Map<number, number>();
    const center = cy * this.w + cx;

    this.scarVersion++;
    const losses = new Map<number, { count: number; before: number }>();
    const destroy = (s: Structure) => {
      const loss = losses.get(s.owner) ?? { count: 0, before: this.totalTroops(s.owner) };
      loss.count++;
      losses.set(s.owner, loss);
      this.destroyStructure(s);
    };
    // Le point cliqué peut être très loin du front. Seule sa position actuelle compte.
    for (const a of this.attacks) {
      const tile = a.front ?? a.origin;
      if (tile === undefined) continue;
      const d = Math.hypot(tile % this.w - cx, Math.floor(tile / this.w) - cy) / R;
      if (d >= 1) continue;
      const loss = losses.get(a.attacker) ?? { count: 0, before: this.totalTroops(a.attacker) };
      const fraction = (m.type === 'strategic' ? 1 : 0.9) * Math.min(1, (1 - d) / 0.68);
      const lost = a.troops * fraction;
      a.troops -= lost;
      losses.set(a.attacker, loss);
      this.events.push({ kind: 'frontLoss', tile, lost: Math.round(lost), attacker: a.attacker, owner: m.owner });
    }
    this.attacks = this.attacks.filter(a => a.troops > 0.5);

    // Structures soufflées ; un abri antiatomique ne tombe que sous une frappe quasi directe.
    this.nearestTiles(center, R, (i, d2) => {
      const t = Math.sqrt(d2) / R;
      if (this.isLand(i)) this.scars[i] = Math.max(this.scars[i], Math.round(255 * (1 - t)));
      const ss = this.surfStruct[i];
      if (ss < 0) return;
      const s = this.structById.get(ss)!;
      if (t < (s.type === 'shelter' ? SHELTER_HARDNESS : 0.9)) destroy(s);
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
      touched.set(o, (touched.get(o) ?? 0) + 1);
      let chance = t < 0.45 ? 1 : Math.max(0, (1 - t) * 1.5);
      if (!shelterCache.has(o)) shelterCache.set(o, this.sheltersOf(o));
      if (this.sheltered(o, i % this.w, (i / this.w) | 0, shelterCache.get(o))) {
        chance *= 0.3;
        covered.set(o, (covered.get(o) ?? 0) + 1);
      }
      if (this.rng.next() < chance) {
        hit.set(o, hit.get(o)! + 1);
        // Une case neutralisée peut aussi perdre un bâtiment épargné par le souffle.
        const remaining = this.structById.get(this.surfStruct[i]);
        if (remaining) destroy(remaining);
        this.setOwner(i, 0);
      }
    });

    for (const [o, lost] of hit) {
      const p = this.players[o];
      if (!p || !p.alive) continue;
      const frac = lost / Math.max(1, p.tiles + lost);
      // Dans le rayon d'un abri, la population survit : pertes divisées par deux sur la part abritée.
      const coverFrac = (covered.get(o) ?? 0) / Math.max(1, touched.get(o) ?? 0);
      const kill = p.troops * Math.min(0.85, frac * 1.5 + def.shock) * (1 - 0.5 * coverFrac);
      p.troops = Math.max(0, p.troops - kill);
    }

    const high = m.type === 'strategic';
    this.floodCrater(center, Math.round(R * (high ? 0.57 : 0.46)), high);

    // Les navires pris dans l'explosion sont perdus.
    const outside = (v: Boat | Cargo | Cruiser) => {
      const {x, y} = this.boatPos(v);
      if ((x - cx) ** 2 + (y - cy) ** 2 > R * R) return true;
      if ('port' in v) this.log('Croiseur perdu dans la zone d’impact', { to: v.owner, color: '#f88' });
      if ('troops' in v) this.log('Transport perdu dans la zone d’impact', { to: v.owner, color: '#f88' });
      return false;
    };
    this.boats = this.boats.filter(outside);
    this.cargos = this.cargos.filter(outside);
    this.cruisers = this.cruisers.filter(outside);
    for (const [pid, loss] of losses) {
      const lost = Math.round(loss.before - this.totalTroops(pid));
      const buildings = !loss.count ? 'Front touché' : loss.count === 1 ? '1 bâtiment détruit' : loss.count + ' bâtiments détruits';
      const text = this.players[pid]!.name + ' · ' + buildings + ' · −' + lost + ' troupes';
      this.log(text, { to: pid, important: true, color: '#ffac79' });
      if (pid !== m.owner) this.log(text, { to: m.owner, color: '#ffac79' });
    }
    // Frapper un allié, même par ricochet, rompt l'alliance.
    for (const [o, lost] of hit) if (lost > 0 && this.areAllied(m.owner, o)) this.breakAlliance(m.owner, o);

    this.winter += def.winter;
    this.events.push({ kind: 'explosion', x: cx, y: cy, r: R, nuke: m.type, missile: m.id });
    const victim = this.players[[...hit.keys()].sort((a, b) => hit.get(b)! - hit.get(a)!)[0] ?? 0];
    const mp = this.players[m.owner];
    if (victim && victim.id !== m.owner) {
      const source = mp?.id === this.human.id ? 'Votre ' + def.name : 'La ' + def.name + ' de ' + mp?.name;
      this.log(`💥 ${source} frappe ${victim.id === this.human.id ? 'votre territoire' : victim.name}`, {
        important: victim.id === this.human.id,
        color: '#ff7043',
      });
    }
  }

  // ───────────────────────── alliances ─────────────────────────

  private pairKey(a: number, b: number): number {
    return a < b ? (a << 8) | b : (b << 8) | a;
  }

  areAllied(a: number, b: number): boolean {
    return a > 0 && b > 0 && a !== b && this.allianceUntil.has(this.pairKey(a, b));
  }

  /** Tick de fin de l'alliance entre a et b (0 s'ils ne sont pas alliés). */
  allianceEnd(a: number, b: number): number {
    return this.allianceUntil.get(this.pairKey(a, b)) ?? 0;
  }

  alliesOf(pid: number): number[] {
    const out: number[] = [];
    for (const k of this.allianceUntil.keys()) {
      if (k >> 8 === pid) out.push(k & 255);
      else if ((k & 255) === pid) out.push(k >> 8);
    }
    return out;
  }

  isTraitor(pid: number): boolean {
    const p = this.players[pid];
    return !!p && p.traitorUntil > this.tick;
  }

  /** Vrai si l'alliance peut être prolongée (dernière minute). */
  canRenewAlliance(a: number, b: number): boolean {
    const end = this.allianceEnd(a, b);
    return end > 0 && end - this.tick <= ALLIANCE_RENEW_SECONDS * TPS;
  }

  canRequestAlliance(from: number, to: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const a = this.players[from];
    const b = this.players[to];
    if (!a || !a.alive || !b || !b.alive || from === to) return fail('Joueur invalide');
    if (this.alivePlayers.length <= 2) return fail('Duel final : plus d\'alliance possible');
    if (this.allianceRequests.some((r) => r.from === from && r.to === to)) return fail('Demande déjà envoyée');
    if (this.areAllied(from, to)) {
      if (!this.canRenewAlliance(from, to)) return fail('Alliance déjà en cours');
      return OK;
    }
    if ((a.diploCooldown.get(to) ?? 0) > this.tick) return fail(`${b.name} vient de refuser, patientez`);
    if (this.alliesOf(from).length >= MAX_ALLIES) return fail(`Maximum ${MAX_ALLIES} alliés`);
    if (this.alliesOf(to).length >= MAX_ALLIES) return fail(`${b.name} a déjà ${MAX_ALLIES} alliés`);
    return OK;
  }

  /** Envoie une demande d'alliance (ou de prolongation). Une demande croisée vaut acceptation. */
  requestAlliance(from: number, to: number): Result {
    const r = this.canRequestAlliance(from, to);
    if (!r.ok) return r;
    if (this.allianceRequests.some((q) => q.from === to && q.to === from)) return this.respondAlliance(from, to, true);
    const a = this.players[from]!;
    const b = this.players[to]!;
    this.allianceRequests.push({ from, to, expires: this.tick + ALLIANCE_REQUEST_SECONDS * TPS });
    this.diploVersion++;
    const renew = this.areAllied(from, to);
    this.log(renew ? `🤝 ${a.name} propose de prolonger votre alliance` : `🤝 ${a.name} vous propose une alliance`, {
      to,
      important: true,
      color: '#80deea',
    });
    this.log(`Demande d'alliance envoyée à ${b.name}`, { to: from, color: '#80deea' });
    return OK;
  }

  /** Réponse de `pid` à la demande venue de `from`. */
  respondAlliance(pid: number, from: number, accept: boolean): Result {
    const req = this.allianceRequests.find((r) => r.from === from && r.to === pid);
    if (!req) return fail('Aucune demande en attente');
    this.allianceRequests = this.allianceRequests.filter((r) => r !== req);
    this.diploVersion++;
    const a = this.players[from];
    const b = this.players[pid];
    if (!a || !a.alive || !b || !b.alive) return fail('Joueur invalide');
    if (accept && this.alivePlayers.length <= 2) return fail('Duel final : plus d\'alliance possible');
    if (!accept) {
      a.diploCooldown.set(pid, this.tick + 45 * TPS);
      this.log(`${b.name} refuse votre alliance`, { to: from, color: '#f88' });
      return OK;
    }
    if (!this.areAllied(from, pid)) {
      if (this.alliesOf(pid).length >= MAX_ALLIES) return fail(`Maximum ${MAX_ALLIES} alliés`);
      if (this.alliesOf(from).length >= MAX_ALLIES) return fail(`${a.name} a déjà ${MAX_ALLIES} alliés`);
    }
    this.formAlliance(from, pid);
    return OK;
  }

  /** Quantité qu'un envoi transférerait maintenant : une part du stock, et pas plus de troupes que l'allié ne peut en loger. */
  aidAmount(pid: number, other: number, kind: AidKind): number {
    const p = this.players[pid];
    const o = this.players[other];
    if (!p || !o) return 0;
    if (kind === 'troops') return Math.floor(Math.min(p.troops * AID_SHARE, Math.max(0, o.maxTroops - this.totalTroops(other))));
    return Math.floor((kind === 'credits' ? p.credits : p.metal) * AID_SHARE);
  }

  /** Secondes avant le prochain envoi possible (0 : prêt). */
  aidWait(pid: number): number {
    const p = this.players[pid];
    return p ? Math.max(0, Math.ceil((p.aidReadyAt - this.tick) / TPS)) : 0;
  }

  canAid(pid: number, other: number, kind: AidKind): Result {
    const p = this.players[pid];
    const o = this.players[other];
    if (this.phase !== 'play' || !p?.alive || !o?.alive) return fail('Aide indisponible');
    if (!this.areAllied(pid, other)) return fail('Réservé à vos alliés');
    const wait = this.aidWait(pid);
    if (wait) return fail(`Prochain envoi dans ${wait} s`);
    if (this.aidAmount(pid, other, kind) < 1)
      return fail(kind === 'troops' && p.troops >= 5 ? `L'armée de ${o.name} est au complet` : 'Rien à envoyer');
    return OK;
  }

  /** Envoie à un allié une part de ses troupes, crédits ou métal. Un envoi par minute, quelle que soit la ressource. */
  aidAlly(pid: number, other: number, kind: AidKind): Result {
    const r = this.canAid(pid, other, kind);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const o = this.players[other]!;
    const n = this.aidAmount(pid, other, kind);
    if (kind === 'troops') {
      p.troops -= n;
      o.troops += n;
    } else if (kind === 'credits') {
      p.credits -= n;
      o.credits += n;
    } else {
      p.metal -= n;
      o.metal += n;
    }
    p.aidReadyAt = this.tick + AID_COOLDOWN_SECONDS * TPS;
    const what = `${n.toLocaleString('fr-FR')} ${kind === 'troops' ? 'troupes' : kind === 'credits' ? 'crédits' : 'métal'}`;
    this.log(`🎁 ${what} envoyés à ${o.name}`, { to: pid, color: '#80deea' });
    this.log(`🎁 ${p.name} vous envoie ${what}`, { to: other, important: true, color: '#80deea' });
    return OK;
  }

  private formAlliance(a: number, b: number): void {
    const pa = this.players[a]!;
    const pb = this.players[b]!;
    const renew = this.areAllied(a, b);
    this.allianceUntil.set(this.pairKey(a, b), this.tick + ALLIANCE_SECONDS * TPS);
    this.allianceRequests = this.allianceRequests.filter((r) => !((r.from === a && r.to === b) || (r.from === b && r.to === a)));
    // Cessez-le-feu : les offensives en cours entre eux rentrent.
    for (const at of this.attacks) {
      if ((at.attacker === a && at.target === b) || (at.attacker === b && at.target === a)) {
        this.players[at.attacker]!.troops += at.troops;
        at.troops = 0;
      }
    }
    this.attacks = this.attacks.filter((at) => at.troops > 0);
    if (pa.grudge === b) pa.grudge = -1;
    if (pb.grudge === a) pb.grudge = -1;
    this.diploVersion++;
    const human = a === this.human.id || b === this.human.id;
    const mins = Math.round(ALLIANCE_SECONDS / 60);
    this.log(renew ? `🤝 ${pa.name} et ${pb.name} prolongent leur alliance` : `🤝 ${pa.name} et ${pb.name} s'allient pour ${mins} min`, {
      important: human,
      color: human ? '#80deea' : '#9fb3c8',
    });
  }

  /** Rupture unilatérale : `pid` devient traître et `other` lui en veut. */
  breakAlliance(pid: number, other: number): Result {
    if (!this.areAllied(pid, other)) return fail('Vous n\'êtes pas alliés');
    const p = this.players[pid]!;
    const o = this.players[other]!;
    this.allianceUntil.delete(this.pairKey(pid, other));
    this.allianceRequests = this.allianceRequests.filter((r) => !((r.from === pid && r.to === other) || (r.from === other && r.to === pid)));
    p.traitorUntil = this.tick + TRAITOR_SECONDS * TPS;
    o.grudge = pid;
    o.grudgeUntil = this.tick + 180 * TPS;
    this.diploVersion++;
    const human = pid === this.human.id || other === this.human.id;
    this.log(`💔 ${p.name} trahit son alliance avec ${o.name} !`, { important: human, color: human ? '#ff8a65' : '#9fb3c8' });
    return OK;
  }

  private updateDiplomacy(): void {
    if (this.phase !== 'play') return;
    // Duel final : il ne peut rester qu'une nation, les alliances tombent d'elles-mêmes.
    if (this.alivePlayers.length <= 2 && (this.allianceUntil.size || this.allianceRequests.length)) {
      if (this.allianceUntil.size) this.log('⚔ Duel final : les dernières alliances sont dissoutes', { important: true, color: '#ffd166' });
      this.allianceUntil.clear();
      this.allianceRequests = [];
      this.diploVersion++;
    }
    const before = this.allianceRequests.length;
    for (const r of this.allianceRequests) {
      if (this.tick >= r.expires) this.log(`${this.players[r.to]?.name} n'a pas répondu à votre demande`, { to: r.from, color: '#9fb3c8' });
    }
    this.allianceRequests = this.allianceRequests.filter((r) => this.tick < r.expires);
    if (this.allianceRequests.length !== before) this.diploVersion++;

    const warn = ALLIANCE_RENEW_SECONDS * TPS;
    for (const [k, until] of [...this.allianceUntil]) {
      const a = k >> 8;
      const b = k & 255;
      const left = until - this.tick;
      if (left <= 0) {
        this.allianceUntil.delete(k);
        this.diploVersion++;
        this.log(`⌛ Votre alliance avec ${this.players[b]?.name} a pris fin`, { to: a, important: true, color: '#ffd166' });
        this.log(`⌛ Votre alliance avec ${this.players[a]?.name} a pris fin`, { to: b, important: true, color: '#ffd166' });
      } else if (left <= warn && left > warn - TPS) {
        this.log(`⏳ L'alliance avec ${this.players[b]?.name} expire dans ${ALLIANCE_RENEW_SECONDS} s`, { to: a, color: '#ffd166' });
        this.log(`⏳ L'alliance avec ${this.players[a]?.name} expire dans ${ALLIANCE_RENEW_SECONDS} s`, { to: b, color: '#ffd166' });
      }
    }
    for (const p of this.players) if (p && p.alive && p.isBot) botDiplomacy(this, p);
  }

  // ───────────────────────── navires ─────────────────────────

  private bfsPrev: Int32Array | null = null;

  /** Vrai si `pid` touche par voie de terre le territoire de `target` sur la masse terrestre de `tile`. */
  hasLandBorder(pid: number, target: number, tile: number): boolean {
    const p = this.players[pid];
    if (!p) return false;
    const lm = this.map.landmass;
    const L = lm[tile];
    const { w, N, owner } = this;
    for (const t of p.tileList) {
      if (lm[t] !== L || owner[t] !== pid) continue;
      const x = t % w;
      if (
        (x > 0 && owner[t - 1] === target && lm[t - 1] === L) ||
        (x < w - 1 && owner[t + 1] === target && lm[t + 1] === L) ||
        (t >= w && owner[t - w] === target && lm[t - w] === L) ||
        (t < N - w && owner[t + w] === target && lm[t + w] === L)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Cherche une route maritime de nos côtes vers la côte la plus proche de `tile`
   * (même masse terrestre, même propriétaire). Parcours en largeur sur l'eau, 8 directions.
   */
  canSendBoat(pid: number, tile: number, boatId?: number): Result & { path?: number[]; landing?: number } {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (tile < 0 || tile >= this.N || !this.isLand(tile)) return fail('Visez une terre');
    const victim = this.owner[tile];
    if (victim === pid) return fail('C\'est déjà votre territoire');
    if (this.areAllied(pid, victim)) return fail(`${this.players[victim]!.name} est votre allié`);
    const boat = boatId === undefined ? undefined : this.boats.find((b) => b.owner === pid && b.id === boatId && !b.returning);
    if (boatId !== undefined && !boat) return fail('Navire indisponible');
    const start = boat ? boat.path[Math.ceil(boat.pos)] : -1;
    if (!boat && this.boats.filter((b) => b.owner === pid).length >= MAX_BOATS) return fail(`Maximum ${MAX_BOATS} navires en mer`);

    const { w, h, N, owner } = this;
    const { coast, landmass, terrain } = this.map;
    const L = landmass[tile];
    const tx = tile % w;
    const ty = (tile / w) | 0;
    // Ignorer les lacs inaccessibles quand le clic est à l’intérieur d’une île.
    const seas = new Set<number>();
    if (boat) seas.add(this.seaId[start]);
    else for (const c of this.coastLand) {
      if (owner[c] !== pid) continue;
      for (const n of this.neighbors4(c, this.nb)) if (this.seaId[n] >= 0) seas.add(this.seaId[n]);
    }
    if (!seas.size) return fail('Rejoignez une côte pour embarquer');
    // Plages de débarquement : côtes de la même île, au même propriétaire, les plus proches du clic.
    let dMin = Infinity;
    const cands: number[] = [];
    for (const c of this.coastLand) {
      if (landmass[c] !== L || owner[c] !== victim) continue;
      if (!this.neighbors4(c, this.nb).some((n) => seas.has(this.seaId[n]))) continue;
      const d = Math.hypot((c % w) - tx, ((c / w) | 0) - ty);
      if (d < dMin) dMin = d;
      cands.push(c);
    }
    if (!cands.length) return fail('Aucune côte où débarquer');
    const prev = this.bfsPrev ?? (this.bfsPrev = new Int32Array(N));
    prev.fill(-1);
    const landingOf = new Map<number, number>();
    const queue: number[] = [];
    const nb = this.nb;
    for (const c of cands) {
      if (Math.hypot((c % w) - tx, ((c / w) | 0) - ty) > dMin + 6) continue;
      for (const n of this.neighbors4(c, nb)) {
        if (!seas.has(this.seaId[n]) || prev[n] !== -1) continue;
        prev[n] = n;
        landingOf.set(n, c);
        queue.push(n);
      }
    }
    // On remonte depuis la plage jusqu'à une eau qui borde notre territoire.
    let found = -1;
    for (let qi = 0; qi < queue.length && found < 0; qi++) {
      const t = queue[qi];
      if (boat && t === start) { found = t; break; }
      if (!boat && coast[t] === 2) {
        for (const n of this.neighbors4(t, nb)) {
          if (owner[n] === pid && terrain[n] >= Terrain.Plains) {
            found = t;
            break;
          }
        }
        if (found >= 0) break;
      }
      const x = t % w;
      const y = (t / w) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((!dx && !dy) || nx < 0 || nx >= w) continue;
          const n = ny * w + nx;
          if (prev[n] !== -1 || terrain[n] >= Terrain.Plains) continue;
          // Pas de passage en diagonale entre deux terres.
          if (dx && dy && terrain[y * w + nx] >= Terrain.Plains && terrain[ny * w + x] >= Terrain.Plains) continue;
          prev[n] = t;
          queue.push(n);
        }
      }
    }
    if (found < 0) return fail('Aucune route maritime depuis vos côtes');
    const path: number[] = [];
    let t = found;
    while (true) {
      path.push(t);
      if (prev[t] === t) break;
      t = prev[t];
    }
    return { ok: true, path: this.smoothSeaPath(path), landing: landingOf.get(t)! };
  }

  /** Redresser les segments en eau libre. Aucun raccourci ne traverse une terre ou un angle fermé. */
  private smoothSeaPath(path: number[]): number[] {
    const out = [path[0]];
    const { w } = this;
    const segment: number[] = [];
    for (let i = 0; i < path.length - 1;) {
      const x = path[i] % w, y = Math.floor(path[i] / w);
      let j = Math.min(i + 64, path.length - 1);
      for (; j > i + 1; j--) {
        segment.length = 0;
        const dx = path[j] % w - x, dy = Math.floor(path[j] / w) - y;
        const count = Math.max(Math.abs(dx), Math.abs(dy));
        let a = x, b = y;
        for (let k = 1; k <= count; k++) {
          const u = x + Math.round(dx * k / count), v = y + Math.round(dy * k / count);
          if (this.isLand(v * w + u) || (this.isLand(b * w + u) && this.isLand(v * w + a))) break;
          segment.push(v * w + u);
          a = u; b = v;
        }
        if (segment.length === count) break;
      }
      if (j === i + 1) out.push(path[j]);
      else out.push(...segment);
      i = j;
    }
    return out;
  }

  redirectBoat(pid: number, id: number, tile: number): Result {
    const route = this.canSendBoat(pid, tile, id);
    if (!route.ok) return route;
    const boat = this.boats.find((b) => b.id === id)!;
    // Le trajet déjà parcouru reste disponible pour un rappel.
    boat.path = boat.path.slice(0, Math.ceil(boat.pos)).concat(route.path!);
    boat.target = route.landing!;
    return OK;
  }

  /** Embarque une part des troupes vers la côte visée. */
  sendBoat(pid: number, tile: number, ratio: number): Result {
    const r = this.canSendBoat(pid, tile);
    if (!r.ok) return { ok: false, reason: r.reason };
    const p = this.players[pid]!;
    const troops = Math.floor(p.troops * ratio);
    if (troops < BOAT_MIN_TROOPS) return fail(`Il faut embarquer au moins ${BOAT_MIN_TROOPS} soldats`);
    p.troops -= troops;
    this.boats.push({ id: this.nextId++, owner: pid, troops, path: r.path!, pos: 0, target: r.landing!, hitTick: -1 });
    return OK;
  }

  /** Clic d'attaque : par la terre s'il y a une frontière sur cette île, sinon par la mer. */
  attackTile(pid: number, tile: number, ratio: number): Result & { naval?: boolean } {
    if (tile < 0 || tile >= this.N || !this.isLand(tile)) return fail('Visez une terre');
    const target = this.owner[tile];
    if (target === pid) return fail('C\'est déjà votre territoire');
    if (this.hasLandBorder(pid, target, tile)) return this.attack(pid, target, ratio, tile);
    const r = this.sendBoat(pid, tile, ratio);
    return { ...r, naval: true };
  }

  /** Vrai s'il y a de l'eau à `dist` cases ou moins de `tile`. */
  nearSea(tile: number, dist: number): boolean {
    let found = false;
    this.nearestTiles(tile, dist, (i) => {
      if (!this.isLand(i)) found = true;
    });
    return found;
  }

  canCommission(pid: number, id: number): Result {
    const s = this.structById.get(id);
    const p = this.player(pid);
    if (this.phase !== 'play' || !p?.alive || !s?.alive || s.type !== 'port' || s.progress < 1 ||
        s.owner !== pid || s.dock < 0 || this.isLand(s.dock)) return fail('Port opérationnel requis');
    if (this.cruisers.some(c => c.owner === pid && c.port === id)) return fail('Ce port a déjà son croiseur');
    if (this.cruisers.filter(c => c.owner === pid).length >= CRUISER.limit) return fail('Trois croiseurs maximum');
    if (p.credits < CRUISER.credits || p.metal < CRUISER.metal) return fail('Crédits ou métal insuffisants');
    return OK;
  }

  commission(pid: number, id: number): Result {
    const check = this.canCommission(pid, id);
    if (!check.ok) return check;
    const p = this.players[pid]!;
    const dock = this.structById.get(id)!.dock;
    p.credits -= CRUISER.credits;
    p.metal -= CRUISER.metal;
    this.cruisers.push({ id: this.nextId++, port: id, owner: pid, hp: CRUISER.hp, path: [dock], pos: 0, cooldown: 0, hitTick: -1 });
    return OK;
  }

  sail(pid: number, id: number, tile: number): Result {
    const c = this.cruisers.find(v => v.id === id && v.owner === pid);
    if (this.phase !== 'play' || !c || !this.player(pid)?.alive) return fail('Croiseur indisponible');
    if (!Number.isInteger(tile) || tile < 0 || tile >= this.N || this.isLand(tile)) return fail('Indiquez une destination en mer');
    const k = Math.ceil(c.pos);
    const path = this.seaRoute(c.path[k], tile);
    if (!path) return fail('Cette mer est inaccessible');
    const partial = k !== c.pos;
    const next = this.smoothSeaPath(path);
    if (partial) next.unshift(c.path[k - 1]);
    c.path = next;
    c.pos = partial ? c.pos - (k - 1) : 0;
    return OK;
  }

  /** Position (tuile, flottante) d'un navire ou d'un cargo le long de son trajet. */
  boatPos(b: { path: number[]; pos: number }): { x: number; y: number } {
    const k = Math.min(b.path.length - 1, Math.floor(b.pos));
    const f = Math.min(1, b.pos - k);
    const a = b.path[k];
    const c = b.path[Math.min(b.path.length - 1, k + 1)];
    const ax = a % this.w;
    const ay = (a / this.w) | 0;
    return { x: ax + ((c % this.w) - ax) * f, y: ay + (((c / this.w) | 0) - ay) * f };
  }

  private processBoats(): void {
    if (!this.boats.length) return;
    const arrived: Boat[] = [];
    for (const b of this.boats) {
      b.pos += BOAT_SPEED / TPS;
      if (b.pos >= b.path.length - 1) arrived.push(b);
    }
    if (!arrived.length) return;
    this.boats = this.boats.filter((b) => !arrived.includes(b));
    for (const b of arrived) this.landBoat(b);
  }

  private landBoat(b: Boat): void {
    const p = this.players[b.owner];
    if (!p || !p.alive) return;
    this.events.push({ kind: 'arrival', owner: b.owner });
    if (b.returning) {
      p.troops += b.troops;
      this.log('Flotte de retour · ' + Math.floor(b.troops) + ' troupes disponibles', { to: p.id, color: '#81efe0' });
      return;
    }
    const t = b.target;
    if (!this.isLand(t)) {
      p.troops += b.troops;
      this.log('Côte submergée · troupes rapatriées', { to: p.id, color: '#81efe0' });
      return;
    }
    const target = this.owner[t];
    if (target === b.owner) {
      p.troops += b.troops;
      return;
    }
    if (this.areAllied(b.owner, target)) {
      p.troops += b.troops;
      this.log('⛵ Débarquement annulé : la côte appartient à un allié', { to: b.owner, color: '#9fb3c8' });
      return;
    }
    const def = this.players[target];
    const cost = this.conquestCost(b.owner, target, t) * LANDING_COST_MUL;
    if (b.troops < cost) {
      if (def) def.troops = Math.max(0, def.troops - b.troops * 0.5);
      this.log('⛵ Votre débarquement a été repoussé sur la plage', { to: b.owner, color: '#f88' });
      return;
    }
    this.setOwner(t, b.owner);
    const existing = this.attacks.find((a) => a.attacker === b.owner && a.target === target);
    const a: Attack = existing ?? { id: this.nextId++, attacker: b.owner, target, troops: 0, heap: new MinHeap(), acc: 0 };
    a.troops += b.troops - cost;
    a.origin ??= t;
    a.front = t;
    this.extendFront(a, t, 0);
    if (!existing) this.attacks.push(a);
    if (def) {
      this.log(`⛵ ${p.name} débarque sur vos côtes !`, { to: target, important: true, color: '#ff8a65' });
    }
  }

  // ───────────────────────── commerce maritime ─────────────────────────

  /** Route maritime entre deux quais (tuiles d'eau), en 8 directions, ou null. */
  private seaRoute(from: number, to: number): number[] | null {
    if (from === to) return [from];
    if (this.seaId[from] < 0 || this.seaId[from] !== this.seaId[to]) return null;
    const { w, h, N } = this;
    const terrain = this.map.terrain;
    const prev = this.bfsPrev ?? (this.bfsPrev = new Int32Array(N));
    prev.fill(-1);
    // Parcours depuis l'arrivée : la remontée des prédécesseurs donne le trajet dans le bon sens.
    const queue: number[] = [to];
    prev[to] = to;
    let found = false;
    for (let qi = 0; qi < queue.length && !found; qi++) {
      const t = queue[qi];
      const x = t % w;
      const y = (t / w) | 0;
      for (let dy = -1; dy <= 1 && !found; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if ((!dx && !dy) || nx < 0 || nx >= w) continue;
          const n = ny * w + nx;
          if (prev[n] !== -1 || terrain[n] >= Terrain.Plains) continue;
          if (dx && dy && terrain[y * w + nx] >= Terrain.Plains && terrain[ny * w + x] >= Terrain.Plains) continue;
          prev[n] = t;
          if (n === from) {
            found = true;
            break;
          }
          queue.push(n);
        }
      }
    }
    if (!found) return null;
    const path: number[] = [];
    let t = from;
    while (true) {
      path.push(t);
      if (prev[t] === t) break;
      t = prev[t];
    }
    return path;
  }

  /** Route entre deux ports, gardée en mémoire (les ports ne bougent pas). */
  private portRoute(a: Structure, b: Structure): number[] | null {
    const key = a.id * 2097152 + b.id;
    let path = this.routes.get(key);
    if (path === undefined) {
      if (this.routes.size > 6000) this.routes.clear();
      path = this.seaRoute(a.dock, b.dock);
      this.routes.set(key, path);
      this.routes.set(b.id * 2097152 + a.id, path ? [...path].reverse() : null);
    }
    return path;
  }

  /** Multiplicateur de recette d'un cargo de `owner` livré dans un port de `destOwner`. */
  private cargoMul(owner: number, destOwner: number): number {
    if (owner === destOwner) return CARGO_OWN_MUL;
    return this.areAllied(owner, destOwner) ? CARGO_ALLY_MUL : 1;
  }

  /** Ports en service : construits, tenus par leur propriétaire, avec un quai. */
  activePorts(): Structure[] {
    return this.structures.filter((s) => s.alive && s.type === 'port' && s.progress >= 1 && s.dock >= 0 && this.owner[s.tile] === s.owner);
  }

  /** Chaque port en service expédie un cargo vers un autre port de la même mer. */
  private dispatchCargos(): void {
    const ports = this.activePorts();
    if (ports.length < 2) return;
    for (const s of ports) {
      if (s.cooldown > 0) continue;
      s.cooldown = 5 * TPS;
      const sea = this.seaId[s.dock];
      // Quelques destinations tirées au sort, on garde la plus rentable à vol d'oiseau.
      let best: Structure | null = null;
      let bestScore = -1;
      for (let k = 0; k < 3; k++) {
        const o = ports[this.rng.int(ports.length)];
        if (o === s || this.seaId[o.dock] !== sea) continue;
        const score = (CARGO_BASE + CARGO_PER_TILE * Math.hypot(o.x - s.x, o.y - s.y)) * this.cargoMul(s.owner, o.owner);
        if (score > bestScore) {
          bestScore = score;
          best = o;
        }
      }
      if (!best) continue;
      const path = this.portRoute(s, best);
      if (!path || path.length < 2) continue;
      s.cooldown = PORT_INTERVAL + this.rng.int(4 * TPS);
      this.cargos.push({
        id: this.nextId++, owner: s.owner, from: s.id, to: best.id, path, pos: 0,
        value: Math.round((CARGO_BASE + CARGO_PER_TILE * Math.min(path.length, CARGO_MAX_DIST)) * (1 + 0.5 * (s.level - 1))), hp: CARGO_HP, hitTick: -1,
      });
    }
  }

  private processCargos(): void {
    if (!this.cargos.length) return;
    let arrived: Cargo[] | null = null;
    for (const c of this.cargos) {
      c.pos += CARGO_SPEED / TPS;
      if (c.pos >= c.path.length - 1) (arrived ??= []).push(c);
    }
    if (!arrived) return;
    this.cargos = this.cargos.filter((c) => !arrived.includes(c));
    for (const c of arrived) this.deliverCargo(c);
  }

  private deliverCargo(c: Cargo): void {
    const p = this.players[c.owner];
    if (!p || !p.alive) return;
    const end = c.path[c.path.length - 1];
    const x = end % this.w;
    const y = (end / this.w) | 0;
    const dest = this.structById.get(c.to);
    // Port d'arrivée rasé entre-temps : la cargaison se brade.
    let mul = 0.5;
    if (dest && dest.alive) {
      mul = this.cargoMul(c.owner, dest.owner);
      const dp = this.players[dest.owner];
      if (dp && dp.alive && dp !== p) {
        const share = Math.round(c.value * CARGO_DEST_SHARE);
        dp.credits += share;
        dp.tradeAcc += share;
        dp.tradeTotal += share;
        this.events.push({ kind: 'income', x, y, amount: share, to: dp.id });
      }
    }
    const gain = Math.round(c.value * mul);
    p.credits += gain;
    p.tradeAcc += gain;
    p.tradeTotal += gain;
    const from = this.structById.get(c.from);
    this.events.push({ kind: 'income', x: from ? from.x : x, y: from ? from.y : y, amount: gain, to: p.id });
  }

  // ───────────────────────── marché mondial ─────────────────────────

  private setPrice(res: MarketRes, price: number): void {
    const base = MARKET[res].base;
    this.market[res].price = Math.max(base * 0.35, Math.min(base * 3.5, price));
  }

  /** Taxe prélevée sur chaque échange : réduite dès qu'on a un port en service. */
  marketFee(pid: number): number {
    return this.builtCount(pid, 'port') > 0 ? MARKET_FEE_PORT : MARKET_FEE;
  }

  /**
   * Montant en crédits d'un échange : à payer si `qty` > 0 (achat), à recevoir si `qty` < 0 (vente).
   * Le prix glisse pendant l'échange : acheter fait monter le cours, vendre le fait baisser.
   */
  marketQuote(pid: number, res: MarketRes, qty: number): number {
    const k = MARKET[res].impact;
    const price = this.market[res].price;
    const fee = this.marketFee(pid);
    if (qty >= 0) return Math.ceil(((price * (Math.exp(k * qty) - 1)) / k) * (1 + fee));
    return Math.floor(((price * (1 - Math.exp(k * qty))) / k) * (1 - fee));
  }

  canTrade(pid: number, res: MarketRes, qty: number): Result {
    if (this.phase !== 'play') return fail('La partie n\'a pas commencé');
    const p = this.players[pid];
    if (!p || !p.alive) return fail('Joueur éliminé');
    if (!Number.isFinite(qty) || qty === 0) return fail('Quantité nulle');
    if (Math.abs(qty) > MARKET_MAX_QTY) return fail(`Maximum ${MARKET_MAX_QTY} par échange`);
    if (qty > 0) {
      const cost = this.marketQuote(pid, res, qty);
      if (p.credits < cost) return fail(`Crédits insuffisants (${cost})`);
    } else if (p[res] < -qty) {
      return fail(`${MARKET[res].name} insuffisant`);
    }
    return OK;
  }

  /** Achète (`qty` > 0) ou vend (`qty` < 0) au marché mondial. `credits` : montant payé ou reçu. */
  marketTrade(pid: number, res: MarketRes, qty: number): Result & { credits?: number } {
    const r = this.canTrade(pid, res, qty);
    if (!r.ok) return r;
    const p = this.players[pid]!;
    const credits = this.marketQuote(pid, res, qty);
    if (qty > 0) {
      p.credits -= credits;
      p.marketTotal -= credits;
    } else {
      p.credits += credits;
      p.marketTotal += credits;
    }
    p[res] += qty;
    this.setPrice(res, this.market[res].price * Math.exp(MARKET[res].impact * qty));
    return { ok: true, credits };
  }

  /** Les cours oscillent autour de leur prix de base : cycles lents, bruit, retour progressif après un gros échange. */
  private updateMarket(): void {
    const t = this.tick / TPS;
    for (const res of MARKET_RES) {
      const m = this.market[res];
      const target = MARKET[res].base * (1 + 0.22 * Math.sin(t / 41 + m.phase) + 0.1 * Math.sin(t / 13 + m.phase * 2.7));
      const price = (m.price + (target - m.price) * 0.05) * (1 + (this.rng.next() - 0.5) * 0.02);
      this.setPrice(res, price);
      if (this.tick % (5 * TPS) === 0) {
        m.history.push(m.price);
        if (m.history.length > MARKET_HISTORY) m.history.shift();
      }
    }
  }

  // ───────────────────────── boucle ─────────────────────────

  growthFactor(p: Player): number {
    const penalty = Math.min(0.7, this.winter * 0.035);
    const mitigation = Math.min(0.8, this.builtCount(p.id, 'shelter') * 0.2);
    return 1 - penalty * (1 - mitigation);
  }

  /** Il reste au moins un arbre debout sur la tuile. */
  hasTrees(i: number): boolean {
    return this.felled[i] === 0 || this.felled[i] < treeSlots(i);
  }

  /** Forêt saine où la coupe peut encore abattre un arbre. */
  private loggable(i: number, pid: number): boolean {
    return this.owner[i] === pid && this.map.terrain[i] === Terrain.Forest && this.surfStruct[i] < 0 && !this.scars[i] &&
      this.rad[i] <= 0.3 && this.hasTrees(i);
  }

  /** Abat un arbre par unité de bois récoltée. La coupe vide une parcelle puis gagne une parcelle voisine : les clairières s'étendent. */
  private fell(p: Player, trees: number): void {
    const list = p.tileList;
    const n = list.length;
    const wanted = trees;
    let tries = 0;
    while (trees > 0 && tries < n) {
      let i = p.fellTile;
      if (i < 0 || !this.loggable(i, p.id)) {
        p.fellCursor = (p.fellCursor + 7919) % n;
        i = list[p.fellCursor];
        tries++;
        if (!this.loggable(i, p.id)) {
          p.fellTile = -1;
          continue;
        }
      }
      this.felled[i]++;
      this.felledTiles.add(i);
      trees--;
      p.fellTile = i;
      if (this.hasTrees(i)) continue;
      p.fellTile = -1;
      const x = i % this.w;
      for (const j of [i - this.w, i + 1, i + this.w, i - 1]) {
        if (j < 0 || j >= this.N || (j === i + 1 && x === this.w - 1) || (j === i - 1 && x === 0)) continue;
        if (this.loggable(j, p.id)) {
          p.fellTile = j;
          break;
        }
      }
    }
    if (trees < wanted) this.fellVersion++;
  }

  /** Repousse lente et déterministe des arbres abattus. */
  private regrow(): void {
    let changed = false;
    for (const i of this.felledTiles) {
      if (this.map.terrain[i] !== Terrain.Forest) this.felled[i] = 0;
      else if (treeHash(i, this.tick) < REGROW_CHANCE) this.felled[i]--;
      else continue;
      changed = true;
      if (!this.felled[i]) this.felledTiles.delete(i);
    }
    if (changed) this.fellVersion++;
  }

  setLogging(pid: number, enabled: boolean): Result {
    const p = this.player(pid);
    if (this.phase !== 'play' || !p?.alive) return fail('Exploitation indisponible');
    p.logging = enabled;
    return OK;
  }

  hasWorks(pid: number): boolean {
    return this.structures.some(s => s.alive && s.owner === pid && (s.progress < 1 || s.upgrade !== null));
  }

  rushWorks(pid: number): Result {
    const p = this.player(pid);
    if (this.phase !== 'play' || !p?.alive) return fail('Chantiers indisponibles');
    if (p.rushUntil > this.tick) return fail('Travaux déjà accélérés');
    if (p.wood < RUSH_COST) return fail('Bois insuffisant');
    if (!this.hasWorks(pid)) return fail('Aucun chantier en cours');
    p.wood -= RUSH_COST;
    p.rushUntil = this.tick + RUSH_SECONDS * TPS;
    return OK;
  }

  canRecover(p: Player): boolean {
    return this.phase === 'play' && p.alive && !p.reserveUsed && p.peakTiles >= 200 && p.tiles * 100 <= p.peakTiles * 65;
  }

  recover(pid: number, choice: Reserve): Result {
    const p = this.player(pid);
    if (!p || !this.canRecover(p)) return fail('Réserve indisponible');
    if (choice === 'people') {
      const space = p.maxTroops - this.totalTroops(pid);
      if (space <= 0) return fail('Effectif déjà complet');
      p.troops += Math.min(space, Math.floor(p.maxTroops * 0.4));
    } else {
      p.credits += 1500;
      p.metal += 80;
    }
    p.reserveUsed = true;
    this.log(p.name + ' mobilise sa réserve de crise.', { color: '#81efe0', important: true });
    return OK;
  }

  /** La campagne retarde le décompte des relais, jamais une victoire par élimination. */
  get relayDelay(): number {
    return this.opts.campaign ? Math.max(0, CAMPAIGN_MINUTES * 60 * TPS - this.tick) : 0;
  }

  private updateRelays(): void {
    const [a, b, c] = this.relays.map((t) => this.owner[t]);
    const id = a && (a === b || a === c) ? a : b && b === c ? b : 0;
    // L’IA doit pouvoir contester la majorité même pendant le délai de campagne.
    if (this.relayDelay > 0) {
      this.leader = id;
      return;
    }
    const opening = this.opts.campaign && this.tick === CAMPAIGN_MINUTES * 60 * TPS;
    if (id !== this.leader || (opening && id)) {
      this.heldTicks = 0;
      this.leader = id;
      if (id) this.log(this.players[id]!.name + ' contrôle le réseau. Reprenez un relais !', { important: true });
      else this.log('Contrôle du réseau interrompu.', { color: '#81efe0' });
    }
    if (id && ++this.heldTicks >= HOLD_TICKS) {
      this.phase = 'ended';
      this.winner = id;
      this.relayWin = true;
      this.log(this.players[id]!.name + ' gagne par contrôle des relais.', { important: true });
    }
  }

  update(): void {
    if (this.phase === 'ended') {
      this.tick++;
      return;
    }
    if (this.phase === 'spawn') {
      this.spawnTicks--;
      this.tick++;
      if (this.spawnTicks <= 0) this.startPlay();
      return;
    }
    this.tick++;
    for (const s of this.structures) {
      if (!s.alive) continue;
      const pace = (1 + workBonus(this.players[s.owner]!, this.tick) / 100) / TPS;
      if (s.progress < 1) {
        s.progress = Math.min(1, s.progress + pace / BUILDINGS[s.type].time);
        if (s.progress >= 1 - 1e-9) {
          s.progress = 1;
          this.addCapacity(s, this.capacity(s));
          this.events.push({ kind: 'complete', owner: s.owner, tile: s.tile, level: s.level });
        }
      } else if (s.upgrade !== null) {
        s.upgrade += pace / upgradeCost(s).seconds;
        if (s.upgrade >= 1 - 1e-9) {
          const before = this.capacity(s);
          s.level++;
          // La charge ajoutée par l'amélioration est prête tout de suite.
          if (s.type === 'amd') s.siloStock++;
          this.events.push({ kind: 'complete', owner: s.owner, tile: s.tile, level: s.level });
          this.addCapacity(s, this.capacity(s) - before);
          s.upgrade = null;
          this.log(BUILDINGS[s.type].name + ' · niveau ' + s.level, { to: s.owner, color: '#81efe0' });
        }
      }
      if (s.cooldown > 0) {
        s.cooldown--;
        if (s.type === 'silo' && s.cooldown === 0) {
          s.siloStock++;
          if (s.siloStock < SILO_CAPACITY) s.cooldown = SILO_COOLDOWN;
        } else if (s.type === 'amd' && s.cooldown === 0) {
          s.siloStock = Math.min(samCharges(s.level), s.siloStock + 1);
          if (s.siloStock < samCharges(s.level)) s.cooldown = samReload(s.level);
        }
      }
    }
    this.processAttacks();
    this.processMissiles();
    updateNavy(this);
    this.processBoats();
    this.processCargos();
    for (const p of this.players) {
      if (!p || !p.alive) continue;
      const space = p.maxTroops - this.totalTroops(p.id);
      if (space > 0) p.troops += Math.min(space, p.regen / TPS);
      if (p.isBot && this.tick >= p.aiNext) botThink(this, p);
    }
    if (this.tick % TPS === 0) this.secondUpdate();
    if (this.phase === 'play') this.updateRelays();
  }

  /** Statistiques et économie, une fois par seconde. */
  secondUpdate(): void {
    this.structures = this.structures.filter((s) => s.alive);
    this.defensive = this.structures.filter((s) => s.type === 'bastion' && s.progress >= 1);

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

    this.regrow();

    // Passe de statistiques.
    const players = this.players;
    for (const p of players) {
      if (!p) continue;
      p.tileList = [];
      p.irradiated = 0;
      p.forests = 0;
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
        else if (terrain[i] === Terrain.Forest && this.surfStruct[i] < 0 && !this.scars[i] && this.hasTrees(i)) p.forests++;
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

    if (this.phase === 'play') this.enclaves.refresh(this);

    // Production des structures.
    const prod = new Map<number, { cities: number; citySlots: number; support: number; metal: number; uranium: number; oil: number }>();
    for (const s of this.structures) {
      if (s.progress < 1 || owner[s.tile] !== s.owner) continue;
      let e = prod.get(s.owner);
      if (!e) prod.set(s.owner, (e = { cities: 0, citySlots: 0, support: 0, metal: 0, uranium: 0, oil: 0 }));
      const extra = s.level - 1;
      const factor = 1 + extra * 0.5;
      if (s.type === 'city') {
        e.cities += cityIncome(s.level);
        e.citySlots += this.capacity(s);
      } else e.support += this.capacity(s);
      if (s.type === 'silo') e.metal += extra;
      e.metal += s.yieldMetal * factor;
      e.uranium += s.yieldUranium * factor;
      e.oil += s.yieldCredits * factor;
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
      const e = prod.get(p.id) ?? { cities: 0, citySlots: 0, support: 0, metal: 0, uranium: 0, oil: 0 };
      p.peakTiles = Math.max(p.peakTiles, p.tiles);
      const healthy = Math.max(0, p.tiles - p.irradiated);
      const growth = this.growthFactor(p);
      // Rendement décroissant : un grand empire rapporte, mais l'argent se gagne surtout par les villes, le pétrole et le commerce.
      p.incomeTerritory = (3 + 0.14 * healthy ** 0.8) * growth;
      p.incomeCities = e.cities * growth;
      const timber = harvest(p);
      p.wood += timber;
      this.fell(p, timber);
      p.incomeForests = (timber ? 0.2 : 0.4) * Math.sqrt(p.forests) * growth;
      p.incomeOil = e.oil;
      // Le commerce est crédité à chaque livraison : on n'en affiche qu'une moyenne lissée.
      p.incomeTrade = p.incomeTrade * 0.92 + p.tradeAcc * 0.08;
      if (p.incomeTrade < 0.05) p.incomeTrade = 0;
      p.tradeAcc = 0;
      p.incomeCredits = p.incomeTerritory + p.incomeCities + p.incomeForests + p.incomeOil + p.incomeTrade;
      p.incomeMetal = 0.4 + healthy * 0.0008 + e.metal;
      p.incomeUranium = e.uranium;
      p.credits += p.incomeTerritory + p.incomeCities + p.incomeForests + p.incomeOil;
      p.metal += p.incomeMetal;
      p.uranium += p.incomeUranium;
      p.citySlots = e.citySlots;
      p.supportCapacity = e.support;
      p.maxTroops = this.manpower(p);
      const shelter = this.shelterFactor(p.id);
      p.troops = Math.max(0, p.troops - p.radSum * 0.4 * (1 - shelter));
      const total = this.totalTroops(p.id);
      if (total > p.maxTroops) this.scaleForces(p, p.maxTroops / total);
      const space = Math.max(0, p.maxTroops - total);
      p.regen = (10 + (p.citySlots ? 0.055 : 0.032) * space) * growth;
    }

    if (this.phase === 'play') {
      this.updateMarket();
      this.dispatchCargos();
    }
    this.updateDiplomacy();
    this.checkVictory();
  }

  private link(a: number, b: number): void {
    if (a) this.players[a]!.neighbors.add(b);
    if (b) this.players[b]!.neighbors.add(a);
  }

  private checkVictory(): void {
    if (this.phase !== 'play') return;
    // La partie ne s'arrête que lorsqu'il ne reste qu'une nation : tous ses ennemis sont anéantis.
    const alive = this.alivePlayers;
    if (alive.length > 1) return;
    this.phase = 'ended';
    const winner = alive[0];
    this.winner = winner ? winner.id : 0;
    if (winner) this.log(`🏆 ${winner.name} a anéanti toutes les autres nations !`, { important: true, color: '#ffd166' });
  }
}
