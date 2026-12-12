import * as THREE from 'three';
import type { Arc } from '../game/constants';
import type { SceneCtx } from './api';

const arcFactor = { basse: 0.48, standard: 1, haute: 1.65 };

/** La courbe de visée et celle du modèle sont échantillonnées de façon identique. */
export function flightCurve(ctx: Pick<SceneCtx, 'heightAt' | 'zoom'>,
  sx: number, sz: number, ex: number, ez: number, arc: Arc = 'standard', lane = 0) {
  const distance = Math.hypot(ex - sx, ez - sz);
  const peak = Math.min(60, 5 + distance * 0.2) * arcFactor[arc];
  // Perpendiculaire au trajet sur la carte, même pour une salve horizontale.
  const spread = lane * Math.min(distance * 0.14, THREE.MathUtils.clamp(14 / Math.max(0.1, ctx.zoom), 1.35, 9));
  const dx = (sz - ez) / Math.max(distance, 1), dz = (ex - sx) / Math.max(distance, 1);
  const a = Math.max(0, ctx.heightAt(sx, sz)), b = Math.max(0, ctx.heightAt(ex, ez));
  return (f: number, out: THREE.Vector3) => {
    const k = 4 * f * (1 - f);
    const x = sx + (ex - sx) * f + dx * spread * k;
    const z = sz + (ez - sz) * f + dz * spread * k;
    return out.set(x, 0.6 + Math.max(a + (b - a) * f + peak * k, ctx.heightAt(x, z)), z);
  };
}

// Rubans orientés vers la caméra. Leurs points suivent la courbe de jeu même à faible fréquence d’images.
type Style = 'flight' | 'guide' | 'wake';
const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const view = new THREE.Vector3();
const color = new THREE.Color();
const white = new THREE.Color(0xffffff);
const corners = [0, 1, 2, 2, 1, 3];

export class FlightTrails {
  private points: THREE.Vector3[];
  private steps: number;
  private mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    transparent: true, vertexColors: true, depthWrite: false, side: THREE.DoubleSide,
    fog: false, toneMapped: false,
  }));
  private used = 0;
  private capacity = 0;
  constructor(private scene: THREE.Scene, private style: Style = 'flight') {
    this.steps = style === 'guide' ? 120 : 32;
    this.points = Array.from({ length: this.steps + 1 }, () => new THREE.Vector3());
    this.mesh.material.depthTest = style !== 'guide';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = style === 'guide' ? 18 : style === 'wake' ? 3 : 12;
    this.mesh.material.forceSinglePass = true;
    scene.add(this.mesh);
  }

  begin(count: number) {
    this.used = 0;
    this.mesh.visible = false;
    if (count <= this.capacity) return;
    this.capacity = Math.max(12, count * 2);
    this.mesh.geometry.dispose();
    const g = this.mesh.geometry = new THREE.BufferGeometry();
    const n = this.capacity * 2 * this.steps * 6;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
  }

  add(camera: THREE.Camera, width: number, tint: number, point: (t: number, out: THREE.Vector3) => void, time = 0) {
    const { geometry } = this.mesh;
    const pos = geometry.getAttribute('position');
    const rgba = geometry.getAttribute('color');
    const { points, steps, style } = this;
    const guide = style === 'guide', wake = style === 'wake';
    for (let i = 0; i <= steps; i++) point(i / steps, points[i]);
    for (let layer = 0; layer < 2; layer++) {
      color.setHex(tint);
      if (guide && !layer) color.setHex(0x121425);
      if (layer && !guide) color.lerp(white, wake ? 0.08 : 0.46);
      for (let i = 0; i < steps; i++) {
        const a = points[i], b = points[i + 1];
        tangent.subVectors(b, a);
        if (wake) side.set(-tangent.z, 0, tangent.x).normalize();
        else side.crossVectors(tangent, view.subVectors(camera.position, a)).normalize();
        const bright = (i - Math.floor(time * 17) % 8 + 8) % 8 < 5;
        for (const j of corners) {
          const t = (i + (j >> 1)) / steps;
          const p = j < 2 ? a : b;
          const sweep = guide ? Math.pow(Math.max(0, 1 - Math.abs(t - time * 0.5 % 1) * 19), 2) : 0;
          const radius = guide ? (layer ? 0.65 : 1.24) + sweep :
            wake ? (layer ? 0.6 : 1.2) * (1.3 - t * 0.56) : (layer ? 0.35 : 1.24) * Math.sqrt(t);
          const opacity = guide ? (layer ? (bright ? 1 : 0.24) : 0.52) :
            wake ? t * (layer ? 0.97 : 0.55) : t * (layer ? 1 : 0.62);
          const w = (j % 2 ? -1 : 1) * width * radius;
          pos.setXYZ(this.used, p.x + w * side.x, p.y + w * side.y, p.z + w * side.z);
          rgba.setXYZW(this.used++, color.r + sweep, color.g + sweep, color.b + sweep, opacity);
        }
      }
    }
  }

  end() {
    if (!this.used) return;
    const g = this.mesh.geometry;
    this.mesh.visible = true;
    g.setDrawRange(0, this.used);
    for (const k of ['position', 'color']) {
      const a = g.getAttribute(k) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.used * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
  }
}
