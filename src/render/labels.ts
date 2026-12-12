import * as THREE from 'three';
import type { Game } from '../game/game';
import { drawMiscIcon } from './icons';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Format compact d'un effectif. */
export function fmt(n: number): string {
  if (n < 1000) return Math.floor(n).toString();
  if (n < 1e6) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + 'k';
  return (n / 1e6).toFixed(1) + 'M';
}

interface Label {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  key: string;
  aspect: number;
}

const NAME_PX = 44;
const TROOP_PX = 34;

/** Nom et effectif de chaque nation au-dessus de son territoire : sprites de taille constante à l'écran. */
export class NameLabels {
  readonly group = new THREE.Group();
  private labels = new Map<number, Label>();

  constructor(private game: Game, private heightAt: (x: number, z: number) => number) {}

  private make(): Label {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.anisotropy = 4;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.center.set(0.5, 0);
    sprite.renderOrder = 100;
    sprite.frustumCulled = false;
    this.group.add(sprite);
    return { sprite, mat, canvas, tex, key: '', aspect: 1 };
  }

  private paint(l: Label, name: string, troops: string, ally: boolean): void {
    const c = l.canvas;
    const ctx = c.getContext('2d')!;
    ctx.font = `700 ${NAME_PX}px ${FONT}`;
    const nw = ctx.measureText(name).width;
    ctx.font = `600 ${TROOP_PX}px ${FONT}`;
    const tw = ctx.measureText(troops).width;
    const pad = 14;
    const icon = ally ? NAME_PX * 1.4 : 0;
    const W = Math.ceil(Math.max(nw + icon, tw) + pad * 2);
    const H = Math.ceil(NAME_PX + TROOP_PX + pad * 2 + 6);
    c.width = W;
    c.height = H;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const ny = pad + NAME_PX * 0.5;
    const nx = W / 2 + icon / 2;
    ctx.font = `700 ${NAME_PX}px ${FONT}`;
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(6,10,16,0.82)';
    ctx.strokeText(name, nx, ny);
    ctx.fillStyle = ally ? '#c4f7d6' : '#fff';
    ctx.fillText(name, nx, ny);
    if (ally) drawMiscIcon(ctx, 'alliance', nx - nw / 2 - NAME_PX * 0.8, ny, NAME_PX * 1.25);
    const ty = pad + NAME_PX + 6 + TROOP_PX * 0.5;
    ctx.font = `600 ${TROOP_PX}px ${FONT}`;
    ctx.lineWidth = 7;
    ctx.strokeText(troops, W / 2, ty);
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(troops, W / 2, ty);
    l.aspect = W / H;
    l.tex.dispose();
    l.tex.needsUpdate = true;
  }

  /** `pxScale` : pixels CSS par unité de hauteur de sprite (sizeAttenuation faux) = H · P11 / 2. */
  update(zoom: number, viewH: number, cam: THREE.PerspectiveCamera, allyOf: (id: number) => boolean, aim: number): void {
    const g = this.game;
    const me = g.human.id;
    const k = 2 / (viewH * cam.projectionMatrix.elements[5]);
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const projected = new THREE.Vector3();
    // Donner la priorité au joueur local puis aux plus grands territoires.
    const players = g.alivePlayers.sort((a, b) => Number(b.id === me) - Number(a.id === me) || b.tiles - a.tiles);
    for (const l of this.labels.values()) l.sprite.visible = false;
    for (const p of players) {
      if (zoom >= 27 || p.labelTile < 0 || !p.tiles) continue;
      let l = this.labels.get(p.id);
      const span = Math.sqrt(p.tiles) * zoom;
      const mine = p.id === me;
      const floor = mine ? 11 : 8;
      let size = Math.min(mine ? 16 : 13, span * 0.14);
      if (mine) size = Math.max(size, floor);
      if (size < floor) {
        if (l) l.sprite.visible = false;
        continue;
      }
      if (!l) {
        l = this.make();
        this.labels.set(p.id, l);
      }
      const ally = allyOf(p.id);
      const troops = fmt(g.totalTroops(p.id));
      const key = `${p.name}|${troops}|${ally ? 1 : 0}`;
      if (key !== l.key) {
        l.key = key;
        this.paint(l, p.name, troops, ally);
      }
      // Le nom doit tenir dans le territoire : on rétrécit sinon.
      const room = span * 1.22;
      const nameW = size * (l.canvas.width / NAME_PX) * 0.62;
      if (nameW > room) size = Math.max(size * (room / nameW), mine ? floor : 0);
      if (size < floor) {
        l.sprite.visible = false;
        continue;
      }
      const hPx = (size * l.canvas.height) / NAME_PX;
      const lx = (p.labelTile % g.w) + 0.5;
      const lz = ((p.labelTile / g.w) | 0) + 0.5;
      l.sprite.position.set(lx, Math.max(0, this.heightAt(lx, lz)) + 0.6, lz);
      projected.copy(l.sprite.position).project(cam);
      if (projected.z < -1 || projected.z > 1) continue;
      const x = projected.x * viewH * cam.aspect / 2;
      const y = projected.y * viewH / 2 + hPx / 2;
      const w = hPx * l.aspect;
      if (placed.some((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 5 && Math.abs(q.y - y) < (q.h + hPx) / 2 + 3)) continue;
      placed.push({ x, y, w, h: hPx });
      l.sprite.scale.set(hPx * k * l.aspect, hPx * k, 1);
      l.mat.opacity = (mine ? 0.97 : 0.88) * (1 - THREE.MathUtils.smoothstep(zoom, 13, 27));
      if (aim >= 0 && Math.hypot(lx - aim % g.w, lz - Math.floor(aim / g.w)) * zoom < 75)
        l.mat.opacity *= 0.18;
      l.sprite.visible = true;
    }
  }

  dispose(): void {
    for (const l of this.labels.values()) {
      l.tex.dispose();
      l.mat.dispose();
    }
    this.labels.clear();
  }
}
