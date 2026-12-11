import type { Difficulty } from './constants';

export class Player {
  alive = true;
  spawned = false;
  spawnTile = -1;

  troops = 0;
  maxTroops = 1200;
  regen = 0; // troupes / seconde
  credits = 1500;
  metal = 100;
  uranium = 0;
  incomeCredits = 0;
  incomeMetal = 0;
  incomeUranium = 0;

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

  // État IA
  aiNext = 0;
  aiBuildNext = 0;
  aiNukeNext = 0;
  aiTunnelNext = 0;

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
