import { BUILDINGS } from './constants';
import type { BuildingType } from './constants';
import type { Structure } from './game';

export function maxLevel(type: BuildingType): number {
  return type === 'city' ? 6 : 3;
}

export const CITY_RANKS = ['Bourg', 'Ville', 'Cité', 'Métropole', 'Capitale régionale', 'Mégalopole'];
export const cityIncome = (level: number) => 6 * (level + 1);
export const cityCapacity = (level: number) => 1250 * (level + 1);

export const BENEFIT: Record<BuildingType, string> = {
  city: '+6 crédits/s et +1 250 de capacité',
  mine: '+50 % du rendement initial',
  oilwell: '+50 % du rendement initial',
  port: '+50 % de la valeur initiale des départs',
  shelter: '+500 places (soutien limité à 1 000)',
  bastion: '+0,5 de défense locale',
  battery: '+3 cases de portée, recharge −0,2 s',
  amd: '+1 interception simultanée, +6 de portée, +7 de plafond, −1 s de recharge',
  silo: '+1 métal/s',
};

export function upgradeCost(s: Structure) {
  const b = BUILDINGS[s.type];
  const factor = 0.65 + 0.45 * (s.level - 1);
  return {
    credits: Math.round(b.credits * factor),
    metal: Math.max(20, Math.round(b.metal * factor)),
    seconds: Math.ceil(b.time * factor),
  };
}
