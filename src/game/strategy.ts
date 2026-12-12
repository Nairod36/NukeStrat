import { TPS } from './constants';
import type { GameMap } from './map';

export const HOLD_TICKS = 90 * TPS;
export const COMMIT_TICKS = 30 * TPS;
export const POLICIES = {
  growth: { name: 'Essor', description: 'Revenus locaux +25 %, recrutement −20 %', income: 1.25, regen: 0.8, build: 1 },
  industry: { name: 'Industrie', description: 'Chantiers +60 %, métal +30 %, revenus locaux −15 %', income: 0.85, regen: 1, build: 1.6 },
  rally: { name: 'Cohésion', description: 'Recrutement +30 %, chantiers −35 %, revenus locaux −15 %', income: 0.85, regen: 1.3, build: 0.65 },
  balance: { name: 'Équilibre', description: 'Production et recrutement standard', income: 1, regen: 1, build: 1 },
};
export type Policy = keyof typeof POLICIES;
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
