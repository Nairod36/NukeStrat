import { TPS } from './constants';

export interface Storm {
  x: number;
  y: number;
  radius: number;
  remaining: number;
}

export const RAIN_PENALTY = 20;
const FIRST = 120 * TPS;
const PERIOD = 150 * TPS;
const DURATION = 60 * TPS;

/** Trajet en cases entières. Même résultat à un tick donné, sans toucher au générateur de la partie. */
export function stormAt(seed: number, tick: number, w: number, h: number): Storm | null {
  if (tick < FIRST) return null;
  const age = (tick - FIRST) % PERIOD;
  if (age >= DURATION) return null;
  const cycle = Math.floor((tick - FIRST) / PERIOD);
  const route = Math.imul((seed ^ (seed >>> 16)) + cycle, 2654435761) >>> 0;
  const start = 25 + (route >>> 8) % 51;
  const finish = 25 + (route >>> 16) % 51;
  const radius = Math.round(h * 0.21);
  const x = Math.round((w + 2 * radius) * age / DURATION) - radius;
  const y = Math.round(h * (start * DURATION + (finish - start) * age) / (100 * DURATION));
  return { x: route & 1 ? w - x : x, y, radius, remaining: Math.ceil((DURATION - age) / TPS) };
}

export function inStorm(storm: Storm | null, tile: number | undefined, width: number): boolean {
  if (!storm || tile === undefined || tile < 0) return false;
  const dx = tile % width - storm.x;
  const dy = Math.floor(tile / width) - storm.y;
  return dx * dx + dy * dy <= storm.radius * storm.radius;
}
