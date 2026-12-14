import type { Arc, BuildingType, MarketRes, NukeType } from '../game/constants';
import type { Conquest } from '../game/player';

/** Types de l'état d'interface : tout est immuable et sérialisable, sauf les callbacks du menu contextuel. */

export type Mode = { kind: 'fleet'; id?: number; cruiser?: number } | { kind: 'none' } | { kind: 'build'; type: BuildingType } | { kind: 'nuke'; type: NukeType; arc: Arc };

export interface ResSlice {
  conquests: readonly Conquest[];
  strategy: {
    logging: boolean; wood: number; harvest: number; rush: number; hasWorks: boolean;
    active: boolean; forests: number; bonus: number; recover: boolean;
    sites: { type: BuildingType; id: number; tile: number; level: number; progress: number | null;
      income: number; price: string; seconds: number; canUpgrade: boolean }[];
    relays: { color: string; name: string }[]; leader: string; ticks: number; relayDelay: number;
  };
  troops: string;
  available: number;
  deployed: string;
  maxTroops: string;
  regen: string;
  troopsPct: number;
  credits: string;
  incCredits: string;
  metal: string;
  incMetal: string;
  uranium: string;
  incUranium: string;
  land: string;
  nations: number;
  shelter: number;
  growth: number;
  /** Ventilation des crédits par seconde (humain). */
  income: { forests: number; territory: number; cities: number; oil: number; trade: number; total: number; cargos: number; ports: number; wells: number };
  attacks: {
    id: number; kind: 'attack' | 'expand' | 'boat' | 'incoming';
    name: string; troops: string;
    returning?: boolean; eta?: number; pace?: number;
    tile: number; // Position actuelle pour le recentrage.
    markerTile: number; // Point fixe de la commande de retraite ou de contre-attaque.
  }[];
}

export interface TopSlice {
  time: string;
  rainSeconds: number;
  winterPct: number;
  winterLabel: number;
  missiles: number;
  onMe: number;
  threat: { tile: number; seconds: number; type: NukeType; source: string } | null;
}

export interface BoardRow {
  id: number;
  rank: number;
  name: string;
  color: string;
  me: boolean;
  dead: boolean;
  placed: boolean;
  pct: string;
  troops: string;
  /** Allié : durée restante affichée. */
  ally: string | null;
  request: boolean;
  traitor: boolean;
}

export interface DiploCard {
  key: string;
  kind: 'req' | 'ally' | 'out';
  pid: number;
  name: string;
  color: string;
  sub: string;
  timer: string;
  pct: number;
  soon: boolean;
  /** Boutons d'une alliance : prolonger (« can »), prolongation en attente, rien. */
  renew: 'can' | 'pending' | 'none';
  /** Aide à un allié : quantités qu'un envoi transférerait (0 : impossible) et attente avant le prochain envoi. */
  aid?: { wait: number; troops: number; credits: number; metal: number; full: boolean };
}

export interface SpawnSlice {
  active: boolean;
  spawned: boolean;
  secs: number;
}

export interface ActionInfo {
  /** Coût affiché ; `short` : nom réduit pour la barre. */
  credits: number;
  metal: number;
  uranium: number;
  disabled: boolean;
  why: string;
}

export interface ActionsSlice {
  play: boolean;
  salvo: number;
  stock: { ready: number; capacity: number; reloadSeconds: number };
  build: Record<string, ActionInfo>;
  nuke: Record<string, ActionInfo>;
}

export interface TradeOption {
  label: string;
  qty: number;
  money: number;
  ok: boolean;
  why: string;
}

export interface MarketItem {
  res: MarketRes;
  name: string;
  price: number;
  base: number;
  history: number[];
  owned: number;
  buy: TradeOption[];
  sell: TradeOption[];
}

export interface MarketSlice {
  fee: number;
  hasPort: boolean;
  credits: number;
  items: MarketItem[];
}

export interface TipRow {
  emo?: string;
  img?: string;
  text: string;
}

export interface TileInfo {
  tile: number;
  title: string;
  color: string;
  terrain: string;
  rows: TipRow[];
  badges: { kind: 'ally' | 'traitor'; text: string }[];
  foot: string;
}

export interface CtxIcon {
  img?: string;
  emo?: string;
}

export type CtxItem =
  | { sep: true }
  | {
      sep?: false;
      icon: CtxIcon;
      label: string;
      sub: string;
      ok: boolean;
      why?: string;
      danger?: boolean;
      run: () => void;
    };

export interface CtxMenu {
  x: number;
  y: number;
  info: TileInfo;
  items: CtxItem[];
}

export interface Toast {
  id: number;
  text: string;
  ok: boolean;
}

export interface LogMsg {
  id: number;
  text: string;
  color?: string;
  important: boolean;
  fading: boolean;
}

export interface EndInfo {
  title: string;
  text: string;
  win: boolean;
}

export type Overlay = 'none' | 'pause' | 'help';

export type TradeMult = 1 | 5 | 'max';

export interface UiState {
  connection: string;
  res: ResSlice;
  top: TopSlice;
  board: BoardRow[];
  diplo: DiploCard[];
  spawn: SpawnSlice;
  actions: ActionsSlice;
  market: MarketSlice | null;
  mode: Mode;
  /** Pourquoi l'action en cours est impossible sous le curseur (vide si possible). */
  modeWhy: string;
  touchAim: number;
  voyageSeconds: number | null;
  wideMap: boolean;
  manage: boolean;
  ratio: number;
  speed: number;
  overlay: Overlay;
  marketOpen: boolean;
  ctx: CtxMenu | null;
  tip: TileInfo | null;
  toasts: Toast[];
  log: LogMsg[];
  end: EndInfo | null;
}
