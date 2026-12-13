import * as THREE from 'three';
import { Terrain, TPS } from '../game/constants';
import type { Game } from '../game/game';

/**
 * Texture des territoires, w×h RGBA8, une tuile par texel (lecture exacte par texelFetch) :
 *  R = propriétaire, G = bits (1 nord, 2 sud, 4 ouest, 8 est : voisin terrestre d'un autre propriétaire ; 16 allié ; 32 vous),
 *  B = radiation (0..255 pour 0..1), A = éclat temporaire du front (0..255).
 * Mise à jour partielle : seules les tuiles du `dirtyList` (et leurs voisines) sont recalculées, et seul
 * le rectangle englobant est envoyé au GPU.
 */
export class TerritoryTexture {
  readonly data: Uint8Array;
  readonly tex: THREE.DataTexture;
  readonly palette: THREE.DataTexture;
  private src: THREE.DataTexture;
  private ally: Uint8Array;
  private diploSeen = -1;
  private uploaded = false;
  private full = true;
  private advance = new Map<number, number>();
  private lastTick = -1;

  constructor(private game: Game) {
    const { w, h } = game;
    this.data = new Uint8Array(w * h * 4);
    this.tex = new THREE.DataTexture(this.data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    this.tex.colorSpace = THREE.NoColorSpace;
    this.src = new THREE.DataTexture(this.data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    const pal = new Uint8Array(256 * 4);
    this.palette = new THREE.DataTexture(pal, 256, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.palette.magFilter = this.palette.minFilter = THREE.NearestFilter;
    this.palette.generateMipmaps = false;
    this.palette.colorSpace = THREE.NoColorSpace;
    game.players.forEach((p, id) => {
      if (!p || id > 255) return;
      pal[id * 4] = p.color[0];
      pal[id * 4 + 1] = p.color[1];
      pal[id * 4 + 2] = p.color[2];
      pal[id * 4 + 3] = 255;
    });
    this.palette.needsUpdate = true;
    this.ally = new Uint8Array(game.players.length);
  }

  /** 1 si la nation `id` est alliée de l'humain. */
  isAlly(id: number): boolean {
    return this.ally[id] === 1;
  }

  invalidate(): void {
    this.advance.clear();
    this.uploaded = false;
    this.lastTick = this.game.tick;
    this.diploSeen = -1;
    this.full = true;
  }

  private syncDiplomacy(): void {
    const g = this.game;
    if (g.diploVersion === this.diploSeen && this.ally.length === g.players.length) return;
    this.diploSeen = g.diploVersion;
    this.ally = new Uint8Array(g.players.length);
    const me = g.human.id;
    for (const p of g.players) if (p && p.id !== me && g.areAllied(me, p.id)) this.ally[p.id] = 1;
    this.full = true;
  }

  private fill(i: number): void {
    const g = this.game;
    const { w, h } = g;
    const o = g.owner[i];
    const d = this.data;
    const terrain = g.map.terrain;
    let bits = 0;
    if (o) {
      const x = i % w;
      const y = (i / w) | 0;
      if (y > 0 && terrain[i - w] >= Terrain.Plains && g.owner[i - w] !== o) bits |= 1;
      if (y < h - 1 && terrain[i + w] >= Terrain.Plains && g.owner[i + w] !== o) bits |= 2;
      if (x > 0 && terrain[i - 1] >= Terrain.Plains && g.owner[i - 1] !== o) bits |= 4;
      if (x < w - 1 && terrain[i + 1] >= Terrain.Plains && g.owner[i + 1] !== o) bits |= 8;
      if (this.ally[o]) bits |= 16;
      if (o === g.human.id) bits |= 32;
      if (g.enclaves.owner[i] === o) bits |= 64;
    }
    const r = g.rad[i];
    d[i * 4] = o;
    d[i * 4 + 1] = bits;
    d[i * 4 + 2] = r > 0 ? Math.min(255, Math.round(r * 255)) : 0;
    const at = this.advance.get(i);
    d[i * 4 + 3] = o && at !== undefined ? Math.round(255 * Math.max(0, 1 - (g.tick - at) / (TPS * 1.8))) : 0;
  }

  /** Recalcule les tuiles modifiées ; à appeler avant le rendu. `gl` sert à l'envoi partiel. */
  update(gl: THREE.WebGLRenderer): void {
    const g = this.game;
    const { w, h, N } = g;
    this.syncDiplomacy();
    const dirty = g.dirtyList;
    // Le sillage suit les cases réellement conquises, même sur deux fronts disjoints.
    if (this.uploaded && g.phase === 'play') {
      for (const i of dirty) {
        if (g.owner[i] && g.owner[i] !== this.data[i * 4]) this.advance.set(i, g.tick);
        if (!g.owner[i]) this.advance.delete(i);
      }
    }
    if (this.lastTick !== g.tick) {
      this.lastTick = g.tick;
      for (const [i, at] of this.advance) {
        if (!g.dirtyFlag[i]) { g.dirtyFlag[i] = 1; dirty.push(i); }
        if (g.tick - at >= TPS * 1.8) this.advance.delete(i);
      }
    }
    let x0 = w;
    let x1 = -1;
    let y0 = h;
    let y1 = -1;
    if (this.full || dirty.length > N / 4) {
      for (let i = 0; i < N; i++) this.fill(i);
      this.full = false;
      x0 = 0;
      x1 = w - 1;
      y0 = 0;
      y1 = h - 1;
    } else if (dirty.length) {
      for (const i of dirty) {
        const x = i % w;
        const y = (i / w) | 0;
        this.fill(i);
        if (x > 0) this.fill(i - 1);
        if (x < w - 1) this.fill(i + 1);
        if (y > 0) this.fill(i - w);
        if (y < h - 1) this.fill(i + w);
        if (x - 1 < x0) x0 = Math.max(0, x - 1);
        if (x + 1 > x1) x1 = Math.min(w - 1, x + 1);
        if (y - 1 < y0) y0 = Math.max(0, y - 1);
        if (y + 1 > y1) y1 = Math.min(h - 1, y + 1);
      }
    }
    for (const i of dirty) g.dirtyFlag[i] = 0;
    dirty.length = 0;
    if (x1 < 0) {
      if (!this.uploaded) this.tex.needsUpdate = true;
      return;
    }
    const area = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (!this.uploaded || area > 0.5 * w * h) {
      this.tex.needsUpdate = true;
      this.uploaded = true;
      return;
    }
    // Envoi partiel du rectangle englobant (texSubImage2D).
    gl.copyTextureToTexture(this.src, this.tex, new THREE.Box2(new THREE.Vector2(x0, y0), new THREE.Vector2(x1 + 1, y1 + 1)), new THREE.Vector2(x0, y0));
  }

  dispose(): void {
    this.tex.dispose();
    this.src.dispose();
    this.palette.dispose();
  }
}
