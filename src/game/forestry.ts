/** Hachage stable d'une tuile, partagé par la simulation et le rendu des arbres. */
export function treeHash(i: number, k: number): number {
  let h = Math.imul(i * 2 + k * 7919 + 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Nombre d'arbres dessinés sur une tuile de forêt : un sur un quart des tuiles, deux ailleurs. */
export function treeSlots(i: number): number {
  return treeHash(i, 9) < 0.25 ? 1 : 2;
}

/** Chance, chaque seconde, qu'un arbre abattu repousse sur une tuile : environ deux minutes en moyenne. */
export const REGROW_CHANCE = 1 / 120;
