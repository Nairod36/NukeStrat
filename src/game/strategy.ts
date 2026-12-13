import { TPS } from './constants';
import type { Player } from './player';
import type { GameMap } from './map';

export const CAMPAIGN_MINUTES = 12;
export const HOLD_SECONDS = 150;
export const HOLD_TICKS = HOLD_SECONDS * TPS;
/** Bonus de chantier par groupe de dix cases boisées saines, plafonné à 30 %. */
export function forestBonus(woods: number): number {
  return Math.min(30, 2 * Math.floor(woods / 10));
}

export const WOOD_CAP = 180;
export const RUSH_COST = 60;
export const RUSH_SECONDS = 30;
export const RUSH_BONUS = 50;

/** Coupe sélective. À réserve pleine, l'intégralité des crédits est à nouveau versée. */
export function harvest(p: Player): number {
  return p.logging ? Math.min(WOOD_CAP - p.wood, Math.ceil(Math.sqrt(p.forests) / 5)) : 0;
}

export function workBonus(p: Player, tick: number): number {
  return forestBonus(p.forests) + (p.rushUntil >= tick && p.rushUntil > 0 ? RUSH_BONUS : 0);
}

/** Durée d'un nouveau chantier, y compris si l'accélération expire en cours de travaux. */
export function workSeconds(p: Player, tick: number, seconds: number): number {
  const base = 1 + forestBonus(p.forests) / 100;
  const boosted = base + RUSH_BONUS / 100;
  const first = Math.min(Math.max(0, p.rushUntil - tick) / TPS, seconds / boosted);
  return Math.ceil(first + Math.max(0, seconds - first * boosted) / base - 1e-9);
}

export type Reserve = 'people' | 'funds';

/** Trois emplacements espacés sur des terres habitables, sans consommer le hasard de la simulation. */
export function relaySites(map: GameMap): number[] {
  const sites: number[] = [];
  for (const [u, v] of [[0.24, 0.35], [0.76, 0.35], [0.5, 0.75]]) {
    let best = -1;
    let score = Infinity;
    for (let i = 0; i < map.spawnable.length; i++) {
      if (!map.spawnable[i] || sites.includes(i)) continue;
      const x = (i % map.w) / map.w;
      const y = Math.floor(i / map.w) / map.h;
      let d = (x - u) ** 2 + (y - v) ** 2;
      for (const t of sites) {
        const gap = (x - (t % map.w) / map.w) ** 2 + (y - Math.floor(t / map.w) / map.h) ** 2;
        d += 4 * Math.max(0, 0.09 - gap);
      }
      if (d < score) { best = i; score = d; }
    }
    if (best >= 0) sites.push(best);
  }
  return sites;
}
