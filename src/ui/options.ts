import { MAP_SIZES, MAP_SIZE_KEYS, MAP_TYPES, PLAYER_COLORS } from '../game/constants';
import type { Difficulty, MapSize, MapType } from '../game/constants';
import type { GameOptions } from '../game/game';

/** Options de mise au point (URL `?auto=1&ff=…`) : avance rapide et cadrage de départ. */
export interface DevOptions {
  tutorial?: boolean;
  /** Nombre de ticks simulés d'un coup au démarrage. */
  ff?: number;
  /** Pendant l'avance rapide, la nation du joueur est pilotée par l'IA. */
  ai?: boolean;
  /** Centre la caméra sur le territoire du joueur. */
  focus?: boolean;
}

export const RESTART_KEY = 'nukestrat-restart';
export const NAME_KEY = 'nukestrat-name';
export const SETTINGS_KEY = 'nukestrat-settings';

export type SizeKey = MapSize;

/** Nombre maximal d'adversaires par taille de carte (16 noms et 15 couleurs distinctes côté simulation). */
export const MAX_BOTS: Record<SizeKey, number> = { small: 9, medium: 12, large: 15, huge: 15, atlas: 15 };
export const MIN_BOTS = 2;
export const DEFAULT_BOTS = 9;

export const isMapType = (v: unknown): v is MapType => MAP_TYPES.some((m) => m.type === v);
export const isSize = (v: unknown): v is SizeKey => typeof v === 'string' && (MAP_SIZE_KEYS as string[]).includes(v);
export const isDifficulty = (v: unknown): v is Difficulty => v === 'easy' || v === 'normal' || v === 'hard';
export const clampBots = (n: number, size: SizeKey = 'huge'): number =>
  Math.max(MIN_BOTS, Math.min(MAX_BOTS[size], Math.round(n) || DEFAULT_BOTS));
export const clampColor = (n: number): number => (Number.isInteger(n) && n >= 0 && n < PLAYER_COLORS.length ? n : 0);

export const sizeDims = (s: SizeKey): { width: number; height: number } => ({ width: MAP_SIZES[s].w, height: MAP_SIZES[s].h });

export function randomSeed(): number {
  return Math.floor(Math.random() * 1e9);
}

/** Un nombre entier est pris tel quel, tout autre texte est haché. */
export function parseSeed(s: string): number {
  const t = s.trim();
  if (/^\d{1,10}$/.test(t)) return Number(t) >>> 0;
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // stockage indisponible (navigation privée) : on joue sans mémoire
  }
}

export interface Settings {
  campaign: boolean;
  colorIndex: number;
  mapType: MapType;
  size: SizeKey;
  bots: number;
  difficulty: Difficulty;
}

export const DEFAULTS: Settings = { campaign: false, colorIndex: 0, mapType: 'mixed', size: 'large', bots: DEFAULT_BOTS, difficulty: 'normal' };

export function loadSettings(): Settings {
  try {
    const o = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    const size = isSize(o.size) ? o.size : DEFAULTS.size;
    return {
      campaign: o.campaign === true,
      colorIndex: clampColor(Number(o.colorIndex)),
      mapType: isMapType(o.mapType) ? o.mapType : DEFAULTS.mapType,
      size,
      bots: clampBots(Number(o.bots), size),
      difficulty: isDifficulty(o.difficulty) ? o.difficulty : DEFAULTS.difficulty,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Options laissées par « Recommencer » / « Rejouer » avant le rechargement de la page. */
export function restartOptions(): GameOptions | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(RESTART_KEY);
    sessionStorage.removeItem(RESTART_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Partial<GameOptions>;
    const width = Number(o.width);
    const height = Number(o.height);
    const seed = Number(o.seed);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 40 || height < 40 ||
        width > MAP_SIZES.atlas.w || height > MAP_SIZES.atlas.h || !Number.isFinite(seed)) return null;
    return {
      width,
      height,
      seed,
      bots: clampBots(Number(o.bots)),
      difficulty: isDifficulty(o.difficulty) ? o.difficulty : 'normal',
      playerName: typeof o.playerName === 'string' && o.playerName ? o.playerName.slice(0, 20) : 'Vous',
      mapType: isMapType(o.mapType) ? o.mapType : 'continents',
      campaign: o.campaign === true,
      colorIndex: clampColor(Number(o.colorIndex ?? 0)),
    };
  } catch {
    return null;
  }
}

/** `?auto=1&seed=&map=&size=&bots=&diff=&name=&color=` + dev `ff=&ai=1&focus=1` : lance sans menu. */
export function urlOptions(): { opts: GameOptions; dev: DevOptions } | null {
  const q = new URLSearchParams(location.search);
  if (q.get('auto') !== '1') return null;
  const sizeParam = q.get('size');
  const size: SizeKey = isSize(sizeParam) ? sizeParam : DEFAULTS.size;
  const map = q.get('map');
  const diff = q.get('diff');
  const seed = q.get('seed');
  const dev: DevOptions = {};
  const ff = Number(q.get('ff'));
  if (ff > 0) dev.ff = Math.floor(ff);
  if (q.get('ai') === '1') dev.ai = true;
  if (q.get('focus') === '1') dev.focus = true;
  return {
    opts: {
      ...sizeDims(size),
      seed: seed ? parseSeed(seed) : randomSeed(),
      bots: clampBots(Number(q.get('bots') ?? DEFAULT_BOTS), size),
      difficulty: isDifficulty(diff) ? diff : 'normal',
      playerName: (q.get('name') || savedName() || 'Vous').slice(0, 20),
      mapType: isMapType(map) ? map : DEFAULTS.mapType,
      campaign: q.get('campaign') === '1',
      colorIndex: clampColor(Number(q.get('color') ?? 0)),
    },
    dev,
  };
}
