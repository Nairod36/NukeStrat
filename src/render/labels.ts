import * as THREE from 'three';
import type { Game } from '../game/game';
import type { RendererApi } from './api';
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

  private paint(l: Label, name: string, troops: string, color: string, ally: boolean, mine: boolean): void {
    const c = l.canvas;
    const ctx = c.getContext('2d')!;
    const title = `800 ${NAME_PX}px ${FONT}`;
    const count = `700 ${TROOP_PX}px ${FONT}`;
    ctx.font = title;
    const icon = ally ? NAME_PX * 1.3 : 0;
    const nw = name ? ctx.measureText(name).width + icon : 0;
    ctx.font = count;
    const ribbon = Math.ceil(ctx.measureText(troops).width + 74);
    const W = c.width = Math.ceil(Math.max(nw + 28, ribbon + 12));
    const top = name ? NAME_PX + 16 : 4;
    const H = c.height = top + TROOP_PX + 26;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    if (name) {
      ctx.font = title;
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#061425ed';
      ctx.strokeText(name, (W + icon) / 2, top / 2);
      ctx.fillStyle = ally ? '#c4f7d6' : '#fff';
      ctx.fillText(name, (W + icon) / 2, top / 2);
      if (ally) drawMiscIcon(ctx, 'alliance', (W - nw + icon) / 2, top / 2, icon);
    }
    const x = (W - ribbon) / 2, y = top + 26;
    ctx.fillStyle = '#071523eb';
    ctx.beginPath();
    ctx.roundRect(x, top, ribbon, 52, 13);
    ctx.fill();
    ctx.lineWidth = mine ? 4 : 3;
    ctx.strokeStyle = mine ? '#fff' : color;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    if (mine) {
      ctx.moveTo(x + 13, y + 11);
      ctx.lineTo(x + 28, y - 15);
      ctx.lineTo(x + 43, y + 11);
      ctx.lineTo(x + 28, y + 5);
    } else ctx.arc(x + 28, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = count;
    ctx.fillStyle = '#faffff';
    ctx.fillText(troops, W / 2 + 17, y);
    l.aspect = W / H;
    l.tex.dispose();
    l.tex.needsUpdate = true;
  }

  update(zoom: number, viewH: number, cam: THREE.PerspectiveCamera, allyOf: (id: number) => boolean,
         aim: number, markers: RendererApi['markerBoxes']): void {
    const g = this.game;
    const me = g.human.id;
    const k = 2 / (viewH * cam.projectionMatrix.elements[5]);
    const placed = markers.slice();
    const projected = new THREE.Vector3();
    const players = g.alivePlayers.sort((a, b) => Number(b.id === me) - Number(a.id === me) || b.tiles - a.tiles);
    for (const l of this.labels.values()) l.sprite.visible = false;
    for (const p of players) {
      if (zoom >= 26 || p.labelTile < 0 || !p.tiles) continue;
      const mine = p.id === me;
      const span = Math.sqrt(p.tiles) * zoom;
      if (!mine && span < 22) continue;
      const lx = p.labelTile % g.w + .5;
      const lz = Math.floor(p.labelTile / g.w) + .5;
      projected.set(lx, Math.max(0, this.heightAt(lx, lz)) + .6, lz);
      const position = projected.clone();
      projected.project(cam);
      if (Math.abs(projected.z) > 1 || Math.abs(projected.x) > 1 || Math.abs(projected.y) > 1) continue;
      const x = (1 + projected.x) * viewH * cam.aspect / 2;
      const y = (1 - projected.y) * viewH / 2;
      let l = this.labels.get(p.id);
      if (!l) { l = this.make(); this.labels.set(p.id, l); }
      const ally = allyOf(p.id);
      const troops = fmt(g.totalTroops(p.id));
      const size = THREE.MathUtils.clamp(span * .095, 12, 15) + (mine ? 2 : 0);
      // En vue monde, une petite nation reste repérable par couleur, avec un effectif lisible.
      const name = mine || span > Math.max(64, p.name.length * 5.2) ? p.name : '';
      const key = `${name}|${troops}|${ally}`;
      if (key !== l.key) {
        this.paint(l, name, troops, p.cssColor, ally, mine);
        l.key = key;
      }
      const h = size * l.canvas.height / NAME_PX, w = h * l.aspect;
      const offset = [0, -h - 3, h + 4].find(dy =>
        !placed.some(q => Math.abs(q.x - x) < (q.w + w) / 2 + 4 && Math.abs(q.y - y - dy) < (q.h + h) / 2 + 3));
      if (offset === undefined) continue;
      placed.push({ x, y: y + offset, w, h });
      l.sprite.position.copy(position);
      l.sprite.center.set(.5, .5 + offset / h);
      l.sprite.scale.set(w * k, h * k, 1);
      l.mat.opacity = 1 - THREE.MathUtils.smoothstep(zoom, 16, 26);
      if (aim >= 0 && Math.hypot(lx - aim % g.w - .5, lz - Math.floor(aim / g.w) - .5) * zoom < w / 2 + 12)
        l.mat.opacity *= .22;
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
