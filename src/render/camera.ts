import * as THREE from 'three';
import type { Insets } from './api';

export const FOV = 35;
export const MIN_PITCH = (25 * Math.PI) / 180;
export const MAX_PITCH = (88 * Math.PI) / 180;
export const DEFAULT_PITCH = (55 * Math.PI) / 180;
export const MAX_ZOOM = 30;

const TAN = Math.tan((FOV * Math.PI) / 360);

/**
 * Caméra orbitale autour d'un point au sol (`target`). `zoom` = pixels CSS par tuile au point visé.
 * Les marges (`insets`) décalent le centre de projection : le point visé apparaît au centre de la zone libre.
 */
export class OrbitCamera {
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 10000);
  readonly target = new THREE.Vector3();
  yaw = 0;
  pitch = DEFAULT_PITCH;
  dist = 400;
  width = 1;
  height = 1;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  minZoom = 0.5;
  /** Emprise des terres émergées (tuiles) : `fit()` cadre ce rectangle plutôt que toute la carte. */
  fitBox: { x0: number; z0: number; x1: number; z1: number } | null = null;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();

  constructor(private mapW: number, private mapH: number, private heightAt: (x: number, z: number) => number) {
    this.target.set(mapW / 2, 0, mapH / 2);
  }

  get zoom(): number {
    return this.height / (2 * this.dist * TAN);
  }

  set zoom(z: number) {
    this.dist = this.height / (2 * Math.max(0.01, z) * TAN);
  }

  /** Centre de la zone libre (hors marges), en pixels CSS. */
  get centerX(): number {
    return (this.width + this.insets.left - this.insets.right) / 2;
  }
  get centerY(): number {
    return (this.height + this.insets.top - this.insets.bottom) / 2;
  }

  /** Recalcule la caméra Three à partir de l'état ; à appeler après toute modification. */
  update(): void {
    const t = this.target;
    t.x = Math.min(this.mapW, Math.max(0, t.x));
    t.z = Math.min(this.mapH, Math.max(0, t.z));
    t.y = Math.max(0, this.heightAt(t.x, t.z));
    const cp = Math.cos(this.pitch);
    const c = this.camera;
    c.position.set(t.x + Math.sin(this.yaw) * cp * this.dist, t.y + Math.sin(this.pitch) * this.dist, t.z + Math.cos(this.yaw) * cp * this.dist);
    // Évite de passer sous le relief quand on rase une montagne.
    const floor = Math.max(0, this.heightAt(c.position.x, c.position.z)) + 1.2;
    if (c.position.y < floor) c.position.y = floor;
    c.up.set(0, 1, 0);
    c.lookAt(t);
    c.aspect = this.width / this.height;
    c.near = Math.min(30, Math.max(0.25, this.dist * 0.03));
    c.far = Math.max(4000, this.dist * 5 + 3000);
    const ox = -(this.insets.left - this.insets.right) / 2;
    const oy = -(this.insets.top - this.insets.bottom) / 2;
    if (ox !== 0 || oy !== 0) c.setViewOffset(this.width, this.height, ox, oy, this.width, this.height);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld(true);
  }

  /** Rayon passant par un point écran (pixels CSS). */
  rayAt(sx: number, sy: number): THREE.Ray {
    this.ndc.set((sx / this.width) * 2 - 1, -(sy / this.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    return this.ray.ray;
  }

  /** Point du plan Y = planeY sous un point écran, ou null si le rayon part vers le ciel. */
  groundAt(sx: number, sy: number, planeY: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.rayAt(sx, sy);
    if (r.direction.y > -1e-3) return null;
    const t = (planeY - r.origin.y) / r.direction.y;
    if (t < 0) return null;
    return r.at(t, out);
  }

  /** Intersection du rayon avec le relief (eau = surface à 0) : point monde ou null. */
  pick(sx: number, sy: number, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.rayAt(sx, sy);
    const o = r.origin;
    const d = r.direction;
    // Boîte englobante de la carte : x ∈ [0, w], z ∈ [0, h], y ∈ [−4, 20].
    let t0 = 0;
    let t1 = Infinity;
    const slab = (oc: number, dc: number, lo: number, hi: number): boolean => {
      if (Math.abs(dc) < 1e-9) return oc >= lo && oc <= hi;
      let a = (lo - oc) / dc;
      let b = (hi - oc) / dc;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
      return t0 <= t1;
    };
    if (!slab(o.x, d.x, 0, this.mapW) || !slab(o.y, d.y, -4, 20) || !slab(o.z, d.z, 0, this.mapH)) return null;
    const f = (t: number): number => o.y + d.y * t - Math.max(0, this.heightAt(o.x + d.x * t, o.z + d.z * t));
    let prev = t0;
    if (f(prev) <= 0) return r.at(prev, out);
    let t = t0;
    for (let i = 0; i < 6000 && t < t1; i++) {
      t = Math.min(t1, t + Math.min(1.6, Math.max(0.25, t * 0.002)));
      if (f(t) <= 0) {
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 10; k++) {
          const mid = (lo + hi) / 2;
          if (f(mid) > 0) lo = mid;
          else hi = mid;
        }
        return r.at(hi, out);
      }
      prev = t;
    }
    return null;
  }

  /** Déplace le point visé pour que le sol suive le curseur (glissement de (dx, dy) pixels). */
  pan(dx: number, dy: number): void {
    const g = this.groundAt(this.centerX - dx, this.centerY - dy, this.target.y);
    if (!g) return;
    this.target.x = g.x;
    this.target.z = g.z;
    this.update();
  }

  /** Zoom (pixels par tuile) borné ; le point sous (sx, sy) reste sous le curseur. */
  zoomAt(sx: number, sy: number, factor: number): void {
    const anchor = this.pick(sx, sy);
    const z = Math.min(MAX_ZOOM, Math.max(this.minZoom, this.zoom * factor));
    if (!anchor) {
      this.zoom = z;
      this.update();
      return;
    }
    this.zoom = z;
    this.update();
    for (let i = 0; i < 3; i++) {
      const g = this.groundAt(sx, sy, anchor.y);
      if (!g) break;
      this.target.x += anchor.x - g.x;
      this.target.z += anchor.z - g.z;
      this.update();
    }
  }

  rotate(dYaw: number, dPitch: number): void {
    const anchor = this.target.clone();
    this.yaw += dYaw;
    this.pitch = Math.min(MAX_PITCH, Math.max(MIN_PITCH, this.pitch + dPitch));
    this.target.copy(anchor);
    this.update();
  }

  /** Cadre l'emprise des terres (`fitBox`) ou, avec `whole`, toute la carte dans la zone libre ; renvoie le zoom obtenu. */
  fitState(whole = false): { x: number; z: number; zoom: number } {
    const b = !whole && this.fitBox ? this.fitBox : { x0: 0, z0: 0, x1: this.mapW, z1: this.mapH };
    const save = { x: this.target.x, z: this.target.z, dist: this.dist };
    const aw = Math.max(50, this.width - this.insets.left - this.insets.right) * 0.985;
    const ah = Math.max(50, this.height - this.insets.top - this.insets.bottom) * 0.985;
    const corners = [
      [b.x0, b.z0],
      [b.x1, b.z0],
      [b.x0, b.z1],
      [b.x1, b.z1],
    ];
    const tmp = new THREE.Vector3();
    this.target.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
    this.dist = Math.max(b.x1 - b.x0, b.z1 - b.z0) * 1.2;
    for (let it = 0; it < 6; it++) {
      this.update();
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const [cx, cz] of corners) {
        tmp.set(cx, 0, cz).project(this.camera);
        const px = (tmp.x * 0.5 + 0.5) * this.width;
        const py = (-tmp.y * 0.5 + 0.5) * this.height;
        x0 = Math.min(x0, px);
        x1 = Math.max(x1, px);
        y0 = Math.min(y0, py);
        y1 = Math.max(y1, py);
      }
      const k = Math.max((x1 - x0) / aw, (y1 - y0) / ah);
      // Recentre : l'emprise doit se centrer sur la zone libre ; l'écart devient un déplacement au sol.
      const c = this.groundAt((x0 + x1) / 2, (y0 + y1) / 2, 0);
      const mid = this.groundAt(this.centerX, this.centerY, 0);
      if (c && mid) {
        this.target.x += c.x - mid.x;
        this.target.z += c.z - mid.z;
      }
      this.dist *= k;
    }
    this.update();
    const out = { x: this.target.x, z: this.target.z, zoom: this.zoom };
    this.target.x = save.x;
    this.target.z = save.z;
    this.dist = save.dist;
    this.update();
    return out;
  }
}
