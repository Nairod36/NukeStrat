import {
  BUILDINGS, BUNKER_DETECT_RADIUS, NUKES, Res, Terrain, TPS,
} from '../game/constants';
import type { Layer, NukeType } from '../game/constants';
import type { Game, Structure } from '../game/game';

export interface Camera {
  x: number; // position écran de l'origine monde
  y: number;
  scale: number; // pixels par tuile
}

interface Effect {
  kind: 'explosion' | 'intercept';
  x: number;
  y: number;
  r: number;
  start: number;
  nuke?: NukeType;
}

export type Preview =
  | { kind: 'none' }
  | { kind: 'build'; tile: number; radius: number; ok: boolean; icon: string }
  | { kind: 'nuke'; tile: number; radius: number; ok: boolean }
  | { kind: 'tunnel'; tile: number; from: { x: number; y: number } | null; ok: boolean };

const TERRAIN_RGB: [number, number, number][] = [
  [22, 46, 74], // océan
  [35, 72, 108], // côtes
  [126, 156, 88], // plaine
  [82, 122, 66], // forêt
  [150, 144, 100], // collines
  [128, 122, 116], // montagnes
  [206, 186, 132], // désert
];

const pack = (r: number, g: number, b: number) =>
  (255 << 24) | (Math.max(0, Math.min(255, b)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, r));

export class Renderer {
  ctx: CanvasRenderingContext2D;
  cam: Camera = { x: 0, y: 0, scale: 2 };
  view: Layer = 'surface';
  preview: Preview = { kind: 'none' };
  hoverTile = -1;
  /** Taille en pixels CSS et densité de l'écran. */
  width = 800;
  height = 600;
  dpr = 1;

  private mapCanvas: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D;
  private img: ImageData;
  private buf: Uint32Array;
  private baseSurf: Uint32Array;
  private baseUnder: Uint32Array;
  private effects: Effect[] = [];
  private needFull = true;

  constructor(public canvas: HTMLCanvasElement, public game: Game) {
    this.ctx = canvas.getContext('2d')!;
    const { w, h } = game;
    this.mapCanvas = document.createElement('canvas');
    this.mapCanvas.width = w;
    this.mapCanvas.height = h;
    this.mapCtx = this.mapCanvas.getContext('2d')!;
    this.img = this.mapCtx.createImageData(w, h);
    this.buf = new Uint32Array(this.img.data.buffer);
    this.baseSurf = new Uint32Array(w * h);
    this.baseUnder = new Uint32Array(w * h);
    this.computeBase();
  }

  private computeBase(): void {
    const { terrain, shade, surfRes, deepRes } = this.game.map;
    for (let i = 0; i < terrain.length; i++) {
      const t = terrain[i];
      const s = shade[i];
      let [r, g, b] = TERRAIN_RGB[t];
      r *= s;
      g *= s;
      b *= s;
      if (surfRes[i] === Res.Metal) {
        r = r * 0.45 + 200 * 0.55;
        g = g * 0.45 + 205 * 0.55;
        b = b * 0.45 + 215 * 0.55;
      } else if (surfRes[i] === Res.Uranium) {
        r = r * 0.4 + 120 * 0.6;
        g = g * 0.4 + 255 * 0.6;
        b = b * 0.4 + 60 * 0.6;
      }
      this.baseSurf[i] = pack(r | 0, g | 0, b | 0);

      // Sous-sol
      let ur: number;
      let ug: number;
      let ub: number;
      if (t < Terrain.Plains) {
        ur = 14 * s;
        ug = 18 * s;
        ub = 28 * s;
      } else {
        ur = 58 * s;
        ug = 46 * s;
        ub = 38 * s;
        if (deepRes[i] === Res.Metal) {
          ur = 110 * s;
          ug = 128 * s;
          ub = 160 * s;
        } else if (deepRes[i] === Res.Uranium) {
          ur = 70 * s;
          ug = 220 * s;
          ub = 90 * s;
        }
      }
      this.baseUnder[i] = pack(ur | 0, ug | 0, ub | 0);
    }
  }

  setView(v: Layer): void {
    if (v !== this.view) {
      this.view = v;
      this.needFull = true;
    }
  }

  private tileColor(i: number): number {
    const g = this.game;
    const o = g.owner[i];
    const w = g.w;
    const under = this.view === 'underground';
    const base = under ? this.baseUnder[i] : this.baseSurf[i];
    let r = base & 255;
    let gg = (base >> 8) & 255;
    let b = (base >> 16) & 255;
    if (o) {
      const c = g.players[o]!.color;
      const x = i % w;
      const border =
        (x > 0 && g.owner[i - 1] !== o) ||
        (x < w - 1 && g.owner[i + 1] !== o) ||
        (i >= w && g.owner[i - w] !== o) ||
        (i < g.N - w && g.owner[i + w] !== o);
      if (border) {
        const k = under ? 0.7 : 0.8;
        r = c[0] * k;
        gg = c[1] * k;
        b = c[2] * k;
      } else {
        const a = under ? 0.22 : 0.48;
        r = r * (1 - a) + c[0] * a;
        gg = gg * (1 - a) + c[1] * a;
        b = b * (1 - a) + c[2] * a;
      }
    }
    const rad = g.rad[i];
    if (rad > 0 && !under) {
      const a = Math.min(0.65, rad * 0.75);
      r = r * (1 - a) + 160 * a;
      gg = gg * (1 - a) + 230 * a;
      b = b * (1 - a) + 40 * a;
    }
    return pack(r | 0, gg | 0, b | 0);
  }

  private updateMap(): void {
    const g = this.game;
    if (this.needFull || g.dirtyList.length > g.N / 4) {
      for (let i = 0; i < g.N; i++) this.buf[i] = this.tileColor(i);
      this.needFull = false;
    } else {
      for (const i of g.dirtyList) this.buf[i] = this.tileColor(i);
    }
    for (const i of g.dirtyList) g.dirtyFlag[i] = 0;
    g.dirtyList.length = 0;
    this.mapCtx.putImageData(this.img, 0, 0);
  }

  addEffect(kind: 'explosion' | 'intercept', x: number, y: number, r: number, nuke?: NukeType): void {
    this.effects.push({ kind, x, y, r, start: performance.now(), nuke });
  }

  // ─────────── caméra ───────────
  fit(): void {
    const { w, h } = this.game;
    const s = Math.min(this.width / w, this.height / h) * 0.95;
    this.cam.scale = s;
    this.cam.x = (this.width - w * s) / 2;
    this.cam.y = (this.height - h * s) / 2;
  }

  focus(tile: number, scale?: number): void {
    const x = tile % this.game.w;
    const y = (tile / this.game.w) | 0;
    if (scale) this.cam.scale = scale;
    this.cam.x = this.width / 2 - (x + 0.5) * this.cam.scale;
    this.cam.y = this.height / 2 - (y + 0.5) * this.cam.scale;
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    const ns = Math.max(0.5, Math.min(40, this.cam.scale * factor));
    const wx = (sx - this.cam.x) / this.cam.scale;
    const wy = (sy - this.cam.y) / this.cam.scale;
    this.cam.scale = ns;
    this.cam.x = sx - wx * ns;
    this.cam.y = sy - wy * ns;
  }

  screenToTile(sx: number, sy: number): number {
    const x = Math.floor((sx - this.cam.x) / this.cam.scale);
    const y = Math.floor((sy - this.cam.y) / this.cam.scale);
    if (x < 0 || y < 0 || x >= this.game.w || y >= this.game.h) return -1;
    return y * this.game.w + x;
  }

  private sx(x: number): number {
    return this.cam.x + x * this.cam.scale;
  }
  private sy(y: number): number {
    return this.cam.y + y * this.cam.scale;
  }

  // ─────────── dessin ───────────
  draw(interp: number): void {
    const ctx = this.ctx;
    const g = this.game;
    const { scale } = this.cam;
    this.updateMap();

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = this.view === 'surface' ? '#0d1b2a' : '#07080b';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.mapCanvas, this.cam.x, this.cam.y, g.w * scale, g.h * scale);

    if (this.view === 'underground') this.drawTunnels();
    this.drawStructures();
    this.drawNames();
    this.drawMissiles(interp);
    this.drawEffects();
    this.drawPreview();
  }

  private visibleUnderground(s: Structure): boolean {
    const g = this.game;
    const me = g.human.id;
    if (s.owner === me) return true;
    // Les installations ennemies ne sont visibles que près de vos bunkers.
    for (const b of g.structures) {
      if (!b.alive || b.owner !== me || b.type !== 'bunker' || b.progress < 1) continue;
      if ((b.x - s.x) ** 2 + (b.y - s.y) ** 2 <= BUNKER_DETECT_RADIUS * BUNKER_DETECT_RADIUS) return true;
    }
    return false;
  }

  private drawStructures(): void {
    const ctx = this.ctx;
    const g = this.game;
    const { scale } = this.cam;
    const under = this.view === 'underground';
    const size = Math.max(9, Math.min(30, scale * 3.2));
    const W = this.width;
    const H = this.height;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${Math.round(size * 0.7)}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`;
    for (const s of g.structures) {
      if (!s.alive || s.underground !== under) continue;
      if (under && !this.visibleUnderground(s)) continue;
      const x = this.sx(s.x + 0.5);
      const y = this.sy(s.y + 0.5);
      if (x < -size || y < -size || x > W + size || y > H + size) continue;
      const p = g.players[s.owner];
      const col = p ? p.cssColor : '#888';
      if (scale < 1.2) {
        ctx.fillStyle = col;
        ctx.fillRect(x - 2, y - 2, 4, 4);
        continue;
      }
      ctx.globalAlpha = s.progress < 1 ? 0.55 : 1;
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(10,14,20,0.85)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, size / 9);
      ctx.strokeStyle = col;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillText(BUILDINGS[s.type].icon, x, y + 1);
      if (s.progress < 1) {
        ctx.beginPath();
        ctx.arc(x, y, size / 2 + 2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * s.progress);
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (s.cooldown > 0 && (s.type === 'silo' || s.type === 'usilo' || s.type === 'amd')) {
        ctx.beginPath();
        ctx.arc(x, y, size / 2 + 2, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,80,80,0.7)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Sortie de vos tunnels prêts, visible aussi en surface.
    if (!under) {
      for (const t of g.tunnels) {
        if (t.owner !== g.human.id || !t.done) continue;
        this.drawTunnelExit(t.tx, t.ty, true);
      }
    }
  }

  private drawTunnelExit(tx: number, ty: number, ready: boolean): void {
    const ctx = this.ctx;
    const x = this.sx(tx + 0.5);
    const y = this.sy(ty + 0.5);
    const r = Math.max(5, this.cam.scale * 1.6);
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 250);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.strokeStyle = ready ? `rgba(206,147,216,${pulse})` : 'rgba(206,147,216,0.5)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  private drawTunnels(): void {
    const ctx = this.ctx;
    const g = this.game;
    const me = g.human.id;
    for (const t of g.tunnels) {
      if (t.owner !== me && !t.detectedBy.has(me)) continue;
      const f = t.progress / Math.max(1, t.length);
      const x0 = this.sx(t.sx + 0.5);
      const y0 = this.sy(t.sy + 0.5);
      const x1 = this.sx(t.tx + 0.5);
      const y1 = this.sy(t.ty + 0.5);
      const mine = t.owner === me;
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = mine ? 'rgba(206,147,216,0.35)' : 'rgba(255,90,90,0.35)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = mine ? '#ce93d8' : '#ff5a5a';
      ctx.lineWidth = Math.max(2, this.cam.scale * 0.6);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x0 + (x1 - x0) * f, y0 + (y1 - y0) * f);
      ctx.stroke();
      this.drawTunnelExit(t.tx, t.ty, t.done);
    }
  }

  private drawNames(): void {
    const ctx = this.ctx;
    const g = this.game;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of g.players) {
      if (!p || !p.alive || p.labelTile < 0 || p.tiles === 0) continue;
      const size = Math.min(42, Math.sqrt(p.tiles) * this.cam.scale * 0.22);
      if (size < 7) continue;
      const x = this.sx((p.labelTile % g.w) + 0.5);
      const y = this.sy(((p.labelTile / g.w) | 0) + 0.5);
      ctx.font = `700 ${size}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(2, size / 6);
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.fillStyle = p.id === g.human.id ? '#fff' : 'rgba(255,255,255,0.92)';
      ctx.strokeText(p.name, x, y - size * 0.35);
      ctx.fillText(p.name, x, y - size * 0.35);
      ctx.font = `600 ${size * 0.75}px system-ui, sans-serif`;
      const troops = fmt(p.troops);
      ctx.strokeText(troops, x, y + size * 0.55);
      ctx.fillText(troops, x, y + size * 0.55);
    }
  }

  private drawMissiles(interp: number): void {
    const ctx = this.ctx;
    const g = this.game;
    for (const m of g.missiles) {
      const def = NUKES[m.type];
      const traveled = m.traveled + (def.speed / TPS) * interp;
      const f = Math.min(1, traveled / Math.max(1, m.dist));
      // Zone ciblée
      const tx = this.sx(m.tx + 0.5);
      const ty = this.sy(m.ty + 0.5);
      const R = def.radius * this.cam.scale;
      ctx.beginPath();
      ctx.arc(tx, ty, R, 0, Math.PI * 2);
      const blink = 0.35 + 0.3 * Math.sin(performance.now() / 120);
      ctx.fillStyle = `rgba(255,40,40,${0.12 * blink})`;
      ctx.fill();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = `rgba(255,60,60,${0.5 + blink * 0.5})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Trajectoire en arc
      const x0 = this.sx(m.sx + 0.5);
      const y0 = this.sy(m.sy + 0.5);
      const arcH = Math.min(220, m.dist * this.cam.scale * 0.3);
      const pos = (k: number) => ({
        x: x0 + (tx - x0) * k,
        y: y0 + (ty - y0) * k - Math.sin(Math.PI * k) * arcH,
      });
      ctx.beginPath();
      const p0 = pos(Math.max(0, f - 0.25));
      ctx.moveTo(p0.x, p0.y);
      for (let k = Math.max(0, f - 0.25); k <= f; k += 0.01) {
        const p = pos(k);
        ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = 'rgba(255,220,180,0.6)';
      ctx.lineWidth = 2;
      ctx.stroke();
      const p = pos(f);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = m.owner === g.human.id ? '#9fdcff' : '#ffef9a';
      ctx.shadowColor = '#ffb74d';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }
  }

  private drawEffects(): void {
    const ctx = this.ctx;
    const now = performance.now();
    this.effects = this.effects.filter((e) => now - e.start < (e.kind === 'explosion' ? 2600 : 700));
    for (const e of this.effects) {
      const x = this.sx(e.x + 0.5);
      const y = this.sy(e.y + 0.5);
      if (e.kind === 'intercept') {
        const k = (now - e.start) / 700;
        ctx.beginPath();
        ctx.arc(x, y, 4 + k * 22, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(129,212,250,${1 - k})`;
        ctx.lineWidth = 3;
        ctx.stroke();
        continue;
      }
      const k = (now - e.start) / 2600;
      const R = e.r * this.cam.scale;
      // Flash
      if (k < 0.25) {
        const a = 1 - k / 0.25;
        ctx.fillStyle = `rgba(255,255,240,${0.55 * a})`;
        ctx.fillRect(0, 0, this.width, this.height);
      }
      const rr = R * (0.3 + Math.min(1, k * 2.5) * 0.9);
      const grad = ctx.createRadialGradient(x, y, 0, x, y, Math.max(1, rr));
      const a = 1 - k;
      grad.addColorStop(0, `rgba(255,255,220,${a})`);
      grad.addColorStop(0.35, `rgba(255,170,60,${a * 0.9})`);
      grad.addColorStop(0.75, `rgba(200,60,20,${a * 0.6})`);
      grad.addColorStop(1, 'rgba(80,20,10,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, R * (0.5 + k * 1.6), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,240,220,${0.6 * (1 - k)})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }

  private drawPreview(): void {
    const ctx = this.ctx;
    const pv = this.preview;
    const g = this.game;
    if (pv.kind === 'none' || pv.tile < 0) return;
    const tx = pv.tile % g.w;
    const ty = (pv.tile / g.w) | 0;
    const x = this.sx(tx + 0.5);
    const y = this.sy(ty + 0.5);
    const okCol = pv.ok ? 'rgba(120,255,140,' : 'rgba(255,90,90,';
    if (pv.kind === 'build') {
      if (pv.radius) {
        ctx.beginPath();
        ctx.arc(x, y, pv.radius * this.cam.scale, 0, Math.PI * 2);
        ctx.fillStyle = okCol + '0.12)';
        ctx.fill();
        ctx.strokeStyle = okCol + '0.8)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      const size = Math.max(14, Math.min(30, this.cam.scale * 3.2));
      ctx.beginPath();
      ctx.arc(x, y, size / 2, 0, Math.PI * 2);
      ctx.fillStyle = okCol + '0.35)';
      ctx.fill();
      ctx.font = `${Math.round(size * 0.7)}px "Apple Color Emoji","Segoe UI Emoji",sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.fillText(pv.icon, x, y + 1);
    } else if (pv.kind === 'nuke') {
      ctx.beginPath();
      ctx.arc(x, y, pv.radius * this.cam.scale, 0, Math.PI * 2);
      ctx.fillStyle = pv.ok ? 'rgba(255,80,40,0.18)' : 'rgba(120,120,120,0.18)';
      ctx.fill();
      ctx.strokeStyle = pv.ok ? 'rgba(255,120,60,0.9)' : 'rgba(255,90,90,0.8)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 8, y);
      ctx.lineTo(x + 8, y);
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x, y + 8);
      ctx.stroke();
    } else if (pv.kind === 'tunnel') {
      if (pv.from) {
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(this.sx(pv.from.x + 0.5), this.sy(pv.from.y + 0.5));
        ctx.lineTo(x, y);
        ctx.strokeStyle = okCol + '0.9)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.arc(x, y, Math.max(5, this.cam.scale * 1.6), 0, Math.PI * 2);
      ctx.strokeStyle = okCol + '1)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
  }
}

export function fmt(n: number): string {
  if (n < 1000) return Math.floor(n).toString();
  if (n < 1e6) return (n / 1000).toFixed(n < 10000 ? 1 : 0) + 'k';
  return (n / 1e6).toFixed(1) + 'M';
}
