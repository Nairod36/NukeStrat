import * as THREE from 'three';
import { arcHeight, type Arc } from '../game/constants';
import type { SceneCtx } from './api';


/** La courbe de visée et celle du modèle sont échantillonnées de façon identique. */
export function flightCurve(ctx: Pick<SceneCtx, 'heightAt' | 'zoom'>,
  sx: number, sz: number, ex: number, ez: number, arc: Arc = 'standard', lane = 0) {
  const distance = Math.hypot(ex - sx, ez - sz);
  // Perpendiculaire au trajet sur la carte, même pour une salve horizontale.
  const spread = lane * Math.min(distance * 0.14, THREE.MathUtils.clamp(14 / Math.max(0.1, ctx.zoom), 1.35, 9));
  const dx = (sz - ez) / Math.max(distance, 1), dz = (ex - sx) / Math.max(distance, 1);
  const a = Math.max(0, ctx.heightAt(sx, sz)), b = Math.max(0, ctx.heightAt(ex, ez));
  return (f: number, out: THREE.Vector3) => {
    const k = 4 * f * (1 - f);
    const x = sx + (ex - sx) * f + dx * spread * k;
    const z = sz + (ez - sz) * f + dz * spread * k;
    return out.set(x, 0.6 + Math.max(a + (b - a) * f + arcHeight(distance, arc, f), ctx.heightAt(x, z)), z);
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
    this.steps = style === 'wake' ? 32 : 120;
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
    const n = this.capacity * (this.style === 'flight' ? 4 : 2) * this.steps * 6;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
  }

  add(camera: THREE.Camera, width: number, tint: number, point: (t: number, out: THREE.Vector3) => void, time = 0, fade = 1, progress = 1) {
    const { geometry } = this.mesh;
    const pos = geometry.getAttribute('position');
    const rgba = geometry.getAttribute('color');
    const { points, steps, style } = this;
    const guide = style === 'guide', wake = style === 'wake';
    for (let i = 0; i <= steps; i++) point(i / steps, points[i]);
    if (style === 'flight') {
      // Ruban de vapeur à bords progressifs. Le bruit est ancré le long du trajet,
      // pour que les ondulations restent en place à mesure que le sillage grandit.
      for (let i = 0; i < steps; i++) {
        const a = points[i], b = points[i + 1];
        tangent.subVectors(b, a);
        side.crossVectors(tangent, view.subVectors(camera.position, a)).normalize();
        for (let end = 0; end < 2; end++) {
          const t = (i + end) / steps;
          const p = end ? b : a;
          const phase = (t * progress * 120) + time;
          const old = Math.sqrt((1 - t) * progress);
          const heat = Math.pow(t, 12) * fade;
          const curl = .6 * Math.sin(phase * .37) + .4 * Math.sin(phase * .91);
          const w = width * (.63 + old * (1.13 + .32 * curl) + .45 * (1 - fade));
          color.setHex(tint).lerp(white, .77 - .55 * heat);
          const density = (.62 - old * .26 + .08 * curl + .21 * heat) * fade;
          for (let band = 0; band < 4; band++) {
            for (let j = 0; j < corners.length; j++) {
              if ((corners[j] >> 1) !== end) continue;
              const edge = band + (corners[j] & 1) - 2;
              const d = w * ((Math.abs(edge) === 2 ? edge : edge * .42) + old * curl * .62);
              const alpha = Math.abs(edge) === 2 ? 0 : edge ? .52 : 1;
              const glow = edge ? 0 : heat * .6;
              const index = this.used + band * 6 + j;
              pos.setXYZ(index, p.x + side.x * d, p.y + side.y * d, p.z + side.z * d);
              rgba.setXYZW(index, color.r + glow, color.g + glow, color.b + glow, alpha * density);
            }
          }
        }
        this.used += 24;
      }
      return;
    }
    for (let layer = 0; layer < 2; layer++) {
      color.setHex(tint);
      if (guide && !layer) color.setHex(0x121425);
      if (layer && wake) color.lerp(white, 0.08);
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
            (layer ? 0.6 : 1.2) * (1.3 - t * 0.56);
          const opacity = guide ? (layer ? (bright ? 1 : 0.24) : 0.52) :
            t * (layer ? 0.97 : 0.55);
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
