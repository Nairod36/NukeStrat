/**
 * Effets : explosions (champignon atomique, explosions classiques), interceptions, obus de batterie,
 * gerbes d'eau, textes flottants. Tout passe par des lots de particules en instances (ent-particles.ts)
 * et quelques meshes poolés (dômes de choc), sans allocation par image.
 */
import * as THREE from 'three';
import type { NukeType } from '../game/constants';
import type { SceneCtx } from './api';
import { ParticleBatch } from './ent-particles';
import { Mushroom } from './ent-mushroom';

const L = ParticleBatch.lin;
const ORANGE = L(0xff8a2a);
const YELLOW = L(0xffd45a);
const WHITE = L(0xffffff);
const HOTW = L(0xfff1c8);
const EMBER = L(0xc2370f);
const GRAY = L(0x77706a);
const GRAYL = L(0xa49c94);
const DARKG = L(0x2a2827);
const BLACK = L(0x141414);
const WATER = L(0xe6f3ff);
const WATERD = L(0x9cc4e4);

const rnd = Math.random;

interface Boom {
  active: boolean;
  x: number;
  z: number;
  gy: number;
  R: number;
  t: number;
  dur: number;
}

interface Shell {
  active: boolean;
  x1: number; y1: number; z1: number;
  x2: number; y2: number; z2: number;
  t: number;
  T: number;
  peak: number;
  sunk: boolean;
}

interface Float {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  tex: THREE.CanvasTexture;
  aspect: number;
  x: number; y: number; z: number;
  t: number;
}

const MAX_BOOMS = 6;
const MAX_SHELLS = 24;

export class Effects {
  readonly group = new THREE.Group();
  readonly smoke: ParticleBatch;
  readonly fire: ParticleBatch;
  readonly foam: ParticleBatch;
  private booms: Boom[] = [];
  private shells: Shell[] = [];
  private floats: Float[] = [];
  private mush: Mushroom[] = [];
  private lightMush: Mushroom | null = null;
  private light = new THREE.PointLight(0xffb066, 0, 0, 2);
  private lightBoom: Boom | null = null;
  private _fwd = new THREE.Vector3();
  private _p = new THREE.Vector3();
  private d0 = 100;

  constructor(private ctx: SceneCtx) {
    this.smoke = new ParticleBatch(12000, { soft: true, renderOrder: 11 });
    this.fire = new ParticleBatch(4000, { additive: true, soft: true, renderOrder: 12 });
    this.foam = new ParticleBatch(3000, { flat: true, soft: true, renderOrder: 9 });
    this.group.add(this.foam.mesh, this.smoke.mesh, this.fire.mesh, this.light);
    for (let i = 0; i < MAX_BOOMS; i++) {
      this.booms.push({ active: false, x: 0, z: 0, gy: 0, R: 1, t: 0, dur: 1 });
      const mu = new Mushroom(ctx, this.smoke, this.fire);
      this.mush.push(mu);
      this.group.add(mu.group);
    }
    for (let i = 0; i < MAX_SHELLS; i++) this.shells.push({ active: false, x1: 0, y1: 0, z1: 0, x2: 0, y2: 0, z2: 0, t: 0, T: 1, peak: 1, sunk: false });
    ctx.scene.add(this.group);
  }

  // ───────────────────────── API ─────────────────────────

  explosion(x: number, y: number, r: number, nuke?: NukeType): void {
    const cx = x + 0.5;
    const cz = y + 0.5;
    const gy = Math.max(0, this.ctx.heightAt(cx, cz));
    if (nuke) {
      let mu = this.mush.find((q) => !q.active);
      if (!mu) {
        mu = this.mush[0];
        for (const q of this.mush) if (q.t > mu.t) mu = q;
      }
      mu.start(cx, cz, gy, Math.max(4, r), nuke === 'strategic');
      this.lightMush = mu;
      return;
    }
    let idx = this.booms.findIndex((b) => !b.active);
    if (idx < 0) {
      idx = 0;
      for (let i = 1; i < this.booms.length; i++) if (this.booms[i].t > this.booms[idx].t) idx = i;
    }
    const b = this.booms[idx];
    b.active = true;
    b.x = cx;
    b.z = cz;
    b.gy = gy;
    b.t = 0;
    b.R = Math.max(1.5, Math.min(r, 6));
    b.dur = 3;
    this.lightBoom = b;
    {
      // Explosion classique : boule de feu et fumée brève.
      for (let i = 0; i < 26; i++) {
        const a = rnd() * 6.283;
        const s = (1 + rnd() * 3) * b.R * 0.5;
        this.fire.spawn(cx + Math.cos(a) * b.R * 0.15, b.gy + 0.5 + rnd() * b.R * 0.3, cz + Math.sin(a) * b.R * 0.15, Math.cos(a) * s, 2 + rnd() * 4, Math.sin(a) * s, 0.5 + rnd() * 0.5, b.R * 0.5, b.R * 0.9, YELLOW, EMBER, 0.9, 1.5);
      }
      for (let i = 0; i < 18; i++) {
        const a = rnd() * 6.283;
        const s = rnd() * b.R * 0.4;
        this.smoke.spawn(cx, b.gy + 0.5, cz, Math.cos(a) * s, 1.5 + rnd() * 2.5, Math.sin(a) * s, 1.8 + rnd() * 1.4, b.R * 0.4, b.R * 1.2, DARKG, GRAYL, 0.7, 0.6);
      }
    }
  }

  intercept(x: number, y: number, alt: number): void {
    const cx = x + 0.5;
    const cz = y + 0.5;
    const cy = alt;
    this.fire.spawn(cx, cy, cz, 0, 0, 0, 0.5, 3, 7, HOTW, [0.08, 0.76, 1], 1, 0);
    for (let i = 0; i < 30; i++) {
      const a = rnd() * 6.283;
      const e = (rnd() - 0.5) * 3.1;
      const s = 4 + rnd() * 9;
      this.fire.spawn(cx, cy, cz, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s, Math.sin(a) * Math.cos(e) * s, 0.5 + rnd() * 0.6, 0.7, 0.25, [0.8, 1, 1], [0.04, 0.43, 1], 1, 1.2, 4);
    }
    for (let i = 0; i < 14; i++) {
      const a = rnd() * 6.283;
      const s = 1 + rnd() * 3;
      this.smoke.spawn(cx, cy, cz, Math.cos(a) * s, rnd() * 2 - 1, Math.sin(a) * s, 2 + rnd(), 1.2, 3.5, GRAY, GRAYL, 0.55, 0.8);
    }
  }

  shot(x1: number, y1: number, x2: number, y2: number, sunk: boolean, aimX?: number, aimZ?: number, muz = 1, muzH = 0.75): void {
    let s = this.shells.find((q) => !q.active);
    if (!s) s = this.shells[0];
    const ax = x1 + 0.5;
    const az = y1 + 0.5;
    const bx = aimX ?? x2 + 0.5;
    const bz = aimZ ?? y2 + 0.5;
    const d = Math.hypot(bx - ax, bz - az);
    s.active = true;
    s.t = 0;
    s.T = Math.max(0.35, d / 34);
    s.x1 = ax; s.z1 = az; s.y1 = Math.max(0, this.ctx.heightAt(ax, az)) + muzH;
    s.x2 = bx; s.z2 = bz; s.y2 = 0.15;
    s.peak = 1.2 + d * 0.22;
    s.sunk = sunk;
    // Flamme de bouche.
    const dx = (bx - ax) / Math.max(0.01, d);
    const dz = (bz - az) / Math.max(0.01, d);
    this.fire.spawn(ax + dx * muz, s.y1 + 0.2, az + dz * 1.0, dx * 2, 0.5, dz * 2, 0.22, 1.1, 2.4, HOTW, ORANGE, 1, 3);
    for (let i = 0; i < 6; i++) {
      this.smoke.spawn(ax + dx * (muz * 0.8 + i * 0.2), s.y1 + 0.2, az + dz * (muz * 0.8 + i * 0.2), dx * 2 + (rnd() - 0.5), 0.5 + rnd(), dz * 2 + (rnd() - 0.5), 1.2 + rnd() * 0.6, 0.35, 1.5, GRAYL, GRAY, 0.5, 1.2);
    }
  }

  /** Un point de projection pour jauger la hauteur : voir EntityLayer. */
  floatText(x: number, y: number, text: string, color = '#ffe27a'): void {
    if (this.floats.length >= 24) this.removeFloat(0);
    const cv = document.createElement('canvas');
    const g = cv.getContext('2d')!;
    const fs = 44;
    g.font = `800 ${fs}px system-ui, sans-serif`;
    const w = Math.ceil(g.measureText(text).width) + 20;
    cv.width = w;
    cv.height = fs + 20;
    g.font = `800 ${fs}px system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = 9;
    g.strokeStyle = 'rgba(8,12,18,0.9)';
    g.strokeText(text, w / 2, cv.height / 2 + 2);
    g.fillStyle = color;
    g.fillText(text, w / 2, cv.height / 2 + 2);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 100;
    sprite.frustumCulled = false;
    const cx = x + 0.5;
    const cz = y + 0.5;
    this.floats.push({ sprite, mat, tex, aspect: cv.width / cv.height, x: cx, y: Math.max(0, this.ctx.heightAt(cx, cz)) + 1.2, z: cz, t: 0 });
    this.group.add(sprite);
  }

  /** Unités monde par pixel écran à `dist` de la caméra. */
  upp(dist: number): number {
    return dist / (this.d0 * Math.max(0.05, this.ctx.zoom));
  }

  // ───────────────────────── boucle ─────────────────────────

  update(dt: number): void {
    const cam = this.ctx.camera;
    cam.getWorldDirection(this._fwd);
    this.d0 = this._fwd.y < -0.02 ? Math.max(5, cam.position.y / -this._fwd.y) : Math.max(5, cam.position.length());
    dt = Math.min(0.25, Math.max(0, dt));
    this.foam.step(dt);
    this.smoke.step(dt);
    this.fire.step(dt);

    for (let i = 0; i < this.booms.length; i++) if (this.booms[i].active) this.stepBoom(this.booms[i], dt);
    for (const m of this.mush) m.step(dt);
    for (const s of this.shells) if (s.active) this.stepShell(s, dt);
    for (let i = this.floats.length - 1; i >= 0; i--) this.stepFloat(i, dt);

    // Lumière de l'éclair : la plus récente des explosions.
    const lm = this.lightMush;
    const lb = this.lightBoom;
    if (lm && lm.active && (!lb || !lb.active || lm.t < lb.t)) {
      this.light.intensity = lm.flash() * 2.4 * lm.R * lm.R;
      this.light.position.set(lm.x, lm.gy + lm.R * 0.55, lm.z);
    } else if (lb && lb.active) {
      this.light.intensity = Math.exp(-lb.t * 4) * 6 * lb.R * lb.R;
      this.light.position.set(lb.x, lb.gy + 2, lb.z);
    } else this.light.intensity = 0;
  }

  /** Publie les sprites immédiats poussés depuis EntityLayer. */
  finish(): void {
    this.foam.end();
    this.smoke.end();
    this.fire.end();
  }

  private stepBoom(b: Boom, dt: number): void {
    b.t += dt;
    if (b.t >= b.dur) b.active = false;
  }

  private stepShell(s: Shell, dt: number): void {
    s.t += dt;
    const f = Math.min(1, s.t / s.T);
    const x = s.x1 + (s.x2 - s.x1) * f;
    const z = s.z1 + (s.z2 - s.z1) * f;
    const y = s.y1 + (s.y2 - s.y1) * f + s.peak * 4 * f * (1 - f);
    // Traînée.
    this.fire.put(x, y, z, 0.9, 1, 0.85, 0.5, 0.95);
    this.fire.spawn(x, y, z, 0, 0, 0, 0.18, 0.5, 0.2, YELLOW, EMBER, 0.9, 0);
    this.smoke.spawn(x, y, z, (rnd() - 0.5) * 0.4, 0.2, (rnd() - 0.5) * 0.4, 1.0, 0.25, 0.9, GRAYL, GRAY, 0.35, 0.8);
    if (f >= 1) {
      s.active = false;
      this.splash(s.x2, s.z2, s.sunk);
    }
  }

  private splash(x: number, z: number, big: boolean): void {
    const n = big ? 60 : 26;
    const k = big ? 1.7 : 1;
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const sp = (0.5 + rnd() * 2.2) * k;
      this.smoke.spawn(x, 0.1, z, Math.cos(a) * sp, (4 + rnd() * 5) * k, Math.sin(a) * sp, 0.9 + rnd() * 0.5, 0.35 * k, 0.55 * k, WATER, WATERD, 0.85, 0.3, 12);
    }
    this.smoke.spawn(x, 0.6 * k, z, 0, 2.2 * k, 0, 1.3, 1.1 * k, 2.8 * k, WATER, WATERD, 0.55, 0.9);
    this.foam.spawn(x, 0.1, z, 0, 0, 0, 1.6, 0.6 * k, 4.2 * k, WHITE, WATERD, 0.7, 0);
    this.foam.spawn(x, 0.1, z, 0, 0, 0, 1.0, 0.3 * k, 2.4 * k, WHITE, WATERD, 0.8, 0);
    if (big) {
      this.fire.spawn(x, 0.5, z, 0, 1.5, 0, 0.7, 2.2, 3.2, HOTW, ORANGE, 1, 0.5);
      for (let i = 0; i < 16; i++) {
        const a = rnd() * 6.283;
        const sp = rnd() * 2.5;
        this.fire.spawn(x, 0.4, z, Math.cos(a) * sp, 1 + rnd() * 3, Math.sin(a) * sp, 0.5 + rnd() * 0.6, 0.9, 1.6, YELLOW, EMBER, 0.9, 0.8);
      }
      for (let i = 0; i < 14; i++) {
        const a = rnd() * 6.283;
        const sp = rnd() * 1.3;
        this.smoke.spawn(x, 0.5, z, Math.cos(a) * sp, 1.5 + rnd() * 2, Math.sin(a) * sp, 2.5 + rnd() * 1.5, 0.8, 2.6, BLACK, GRAY, 0.75, 0.5);
      }
    }
  }

  private stepFloat(i: number, dt: number): void {
    const f = this.floats[i];
    f.t += dt;
    const DUR = 2.0;
    if (f.t >= DUR) {
      this.removeFloat(i);
      return;
    }
    const cam = this.ctx.camera;
    const px = this._p.set(f.x, f.y, f.z);
    const u = this.upp(cam.position.distanceTo(px));
    const rise = Math.min(1, f.t / DUR);
    f.sprite.position.set(f.x, f.y + (1 - (1 - rise) ** 2) * 46 * u, f.z);
    const h = 24 * u;
    f.sprite.scale.set(h * f.aspect, h, 1);
    f.mat.opacity = Math.min(1, f.t * 8) * (rise < 0.6 ? 1 : 1 - (rise - 0.6) / 0.4);
  }

  private removeFloat(i: number): void {
    const f = this.floats[i];
    this.group.remove(f.sprite);
    f.mat.dispose();
    f.tex.dispose();
    this.floats.splice(i, 1);
  }

  dispose(): void {
    for (let i = this.floats.length - 1; i >= 0; i--) this.removeFloat(i);
    for (const m of this.mush) m.dispose();
    this.smoke.dispose();
    this.fire.dispose();
    this.foam.dispose();
    this.light.dispose();
    this.ctx.scene.remove(this.group);
  }
}
