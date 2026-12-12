import { BUILDINGS } from './constants';
import type { BuildingType } from './constants';
import type { Structure } from './game';

export const MAX_LEVEL = 3;
export const BENEFIT: Record<BuildingType, string> = {
  city: '+6 crédits/s et +1 250 de capacité',
  mine: '+50 % du rendement initial',
  oilwell: '+50 % du rendement initial',
  port: '+50 % de la valeur initiale des départs',
  shelter: '+500 de capacité',
  bastion: '+0,5 de défense locale',
  battery: '+500 de capacité',
  amd: '+1 000 de capacité',
  silo: '+1 métal/s',
};

export function upgradeCost(s: Structure) {
  const b = BUILDINGS[s.type];
  const factor = s.level === 1 ? 0.65 : 1.1;
  return {
    credits: Math.round(b.credits * factor),
    metal: Math.max(20, Math.round(b.metal * factor)),
    seconds: Math.ceil(b.time * factor),
  };
}
