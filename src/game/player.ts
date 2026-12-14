import type { Difficulty } from './constants';

/** Un reçu par nation conquise, conservé même après avoir dépensé le butin. */
export interface Conquest {
  readonly nation: number;
  readonly tick: number;
  readonly credits: number;
  readonly metal: number;
  readonly uranium: number;
}

export class Player {
  forests = 0;
  logging = false;
  /** Parcelle en cours de coupe (−1 : en choisir une) et curseur de recherche dans tileList. */
  fellTile = -1;
  fellCursor = 0;
  /** Tick à partir duquel la nation peut de nouveau aider un allié. */
  aidReadyAt = 0;
  wood = 0;
  rushUntil = 0;
  incomeForests = 0;
  peakTiles = 0;
  reserveUsed = false;
  alive = true;
  spawned = false;
  spawnTile = -1;

  troops = 0;
  maxTroops = 1200;
  supportCapacity = 0;
  citySlots = 0;
  regen = 0; // troupes / seconde
  credits = 1500;
  metal = 100;
  uranium = 0;
  incomeCredits = 0;
  incomeMetal = 0;
  incomeUranium = 0;
  /** Détail de incomeCredits (crédits / s) : territoire, villes, pétrole, commerce maritime (moyenne lissée). */
  incomeTerritory = 0;
  incomeCities = 0;
  incomeOil = 0;
  incomeTrade = 0;
  /** Recettes de commerce encaissées depuis la dernière seconde (livraisons, cargaisons saisies). */
  tradeAcc = 0;
  /** Cumul des recettes de commerce et des gains ou pertes au marché. */
  tradeTotal = 0;
  marketTotal = 0;
  conquests: readonly Conquest[] = [];

  tiles = 0;
  tileList: number[] = [];
  irradiated = 0;
  radSum = 0;
  cx = 0;
  cy = 0;
  labelTile = -1;
  /** Joueurs voisins (0 = terres neutres). */
  neighbors = new Set<number>();

  nukesLaunched = 0;
  eliminatedBy = -1;
  eliminatedAt = -1;

  /** Tick jusqu'auquel le joueur est marqué comme traître (alliance rompue). */
  traitorUntil = 0;
  /** Joueur à qui l'on en veut (alliance rompue, trahison) et jusqu'à quand. */
  grudge = -1;
  grudgeUntil = 0;
  /** Par joueur : tick avant lequel on ne lui propose plus d'alliance. */
  diploCooldown = new Map<number, number>();

  // État IA
  aiDiploNext = 0;
  aiProposeNext = 0;
  aiNavalNext = 0;
  aiNext = 0;
  aiBuildNext = 0;
  aiNukeNext = 0;
  aiMarketNext = 0;

  constructor(
    public id: number,
    public name: string,
    public color: [number, number, number],
    public isBot: boolean,
    public difficulty: Difficulty = 'normal',
  ) {}

  get cssColor(): string {
    const [r, g, b] = this.color;
    return `rgb(${r},${g},${b})`;
  }
}
