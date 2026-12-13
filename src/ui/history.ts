import { TPS } from '../game/constants';
import type { Game } from '../game/game';

export const SEA = 255;
const LIMIT = 160;

export interface Moment {
  tick: number;
  map: Uint8Array;
  relays: number[];
  tiles: number;
  nations: number;
  troops: number;
}

/** Historique visuel local. Au plus 160 × 256 × 160 octets pour les cartes de la partie. */
export class MatchHistory {
  readonly w: number;
  readonly h: number;
  readonly indices: Uint32Array;
  readonly frames: Moment[] = [];
  private interval = 3 * TPS;
  private next = 0;
  private finished = false;

  constructor(private game: Game) {
    this.w = Math.min(256, game.w);
    this.h = Math.min(160, game.h);
    this.indices = new Uint32Array(this.w * this.h);
    for (let i = 0; i < this.indices.length; i++) {
      const x = Math.floor((i % this.w + .5) * game.w / this.w);
      const y = Math.floor((Math.floor(i / this.w) + .5) * game.h / this.h);
      this.indices[i] = y * game.w + x;
    }
  }

  reset() {
    this.frames.length = 0;
    this.interval = 3 * TPS;
    this.next = 0;
    this.finished = false;
  }

  record(force = false) {
    const g = this.game;
    if (this.finished || g.phase === 'spawn') return;
    if (!force && g.phase !== 'ended' && g.tick < this.next) return;
    if (this.frames.at(-1)?.tick === g.tick) return;
    this.finished = g.phase === 'ended';
    if (this.frames.length >= LIMIT) {
      // Doubler le pas sur les longues parties en gardant la première image.
      for (let i = 0; i < LIMIT / 2; i++) this.frames[i] = this.frames[2 * i];
      this.frames.length = LIMIT / 2;
      this.interval *= 2;
    }
    const map = new Uint8Array(this.indices.length);
    for (let i = 0; i < map.length; i++) {
      const tile = this.indices[i];
      map[i] = g.isLand(tile) ? g.owner[tile] : SEA;
    }
    this.frames.push({
      tick: g.tick, map, relays: g.relays.map(t => g.owner[t]), nations: g.alivePlayers.length,
      tiles: g.human.tiles, troops: Math.floor(g.totalTroops(g.human.id)),
    });
    this.next = g.tick + this.interval;
  }
}
