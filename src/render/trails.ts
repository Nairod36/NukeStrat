import * as THREE from 'three';

// Rubans orientés vers la caméra. Leurs points suivent la courbe de jeu même à faible fréquence d’images.
const STEPS = 28;
const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const view = new THREE.Vector3();
const color = new THREE.Color();
const white = new THREE.Color(0xffffff);
const corners = [0, 1, 2, 2, 1, 3];

export class FlightTrails {
  private points = Array.from({ length: STEPS + 1 }, () => new THREE.Vector3());
  private mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({
    transparent: true, vertexColors: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, fog: false, toneMapped: false,
  }));
  private used = 0;
  private capacity = 0;
  constructor(private scene: THREE.Scene) {
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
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
    const n = this.capacity * 2 * STEPS * 6;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
  }

  add(camera: THREE.Camera, width: number, tint: number, point: (t: number, out: THREE.Vector3) => void) {
    const { geometry } = this.mesh;
    const pos = geometry.getAttribute('position');
    const rgba = geometry.getAttribute('color');
    const points = this.points;
    for (let i = 0; i <= STEPS; i++) point(i / STEPS, points[i]);
    for (let layer = 0; layer < 2; layer++) {
      color.setHex(tint);
      if (layer) color.lerp(white, 0.31);
      for (let i = 0; i < STEPS; i++) {
        const a = points[i], b = points[i + 1];
        tangent.subVectors(b, a);
        side.crossVectors(tangent, view.subVectors(camera.position, a)).normalize();
        for (const j of corners) {
          const t = (i + (j >> 1)) / STEPS;
          const p = j < 2 ? a : b;
          const w = (j % 2 ? -1 : 1) * width * (layer ? 0.33 : 1.35) * Math.sqrt(t);
          pos.setXYZ(this.used, p.x + w * side.x, p.y + w * side.y, p.z + w * side.z);
          rgba.setXYZW(this.used++, color.r, color.g, color.b, t * (layer ? 0.95 : 0.32));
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
