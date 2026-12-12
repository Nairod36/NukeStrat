/**
 * Particules en instances : quadrilatères face caméra (ou à plat sur l'eau) à bords doux, alpha par instance.
 * Un lot = un InstancedMesh. Les particules « du pool » sont simulées ici ; les sprites « immédiats » (halos,
 * flammes d'un missile) sont repoussés à chaque image avec `put()`.
 */
import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec4 aColor;
varying vec4 vColor;
varying vec2 vUv;
void main() {
  vColor = aColor;
  vUv = position.xy * 2.0;
#ifdef FLAT
  vec4 wp = instanceMatrix * vec4(position.x, 0.0, position.y, 1.0);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * wp;
#else
  vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sc = length(instanceMatrix[0].xyz);
  c.xy += position.xy * sc;
  gl_Position = projectionMatrix * c;
#endif
}`;

const FRAG = /* glsl */ `
varying vec4 vColor;
varying vec2 vUv;
void main() {
  float d = length(vUv);
  float a = smoothstep(1.0, 0.35, d);
#ifdef SOFT
  a *= a;
#endif
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface BatchOpts {
  additive?: boolean;
  flat?: boolean;
  soft?: boolean;
  depthTest?: boolean;
  renderOrder?: number;
}

const _c0 = new THREE.Color();

export class ParticleBatch {
  mesh: THREE.InstancedMesh;
  private geo: THREE.PlaneGeometry;
  private mat: THREE.ShaderMaterial;
  private colAttr: THREE.InstancedBufferAttribute;
  private cols: Float32Array;
  private mats: Float32Array;
  // Pool.
  n = 0;
  private px: Float32Array;
  private py: Float32Array;
  private pz: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private c0: Float32Array; // r,g,b de départ
  private c1: Float32Array; // r,g,b d'arrivée
  private a0: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private cursor = 0;

  constructor(public cap: number, o: BatchOpts = {}) {
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: o.depthTest ?? true,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
      defines: { ...(o.flat ? { FLAT: '' } : {}), ...(o.soft ? { SOFT: '' } : {}) },
      fog: false,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = o.renderOrder ?? 10;
    this.mats = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cols = new Float32Array(cap * 4);
    this.colAttr = new THREE.InstancedBufferAttribute(this.cols, 4);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aColor', this.colAttr);
    const f = (): Float32Array => new Float32Array(cap);
    this.px = f(); this.py = f(); this.pz = f();
    this.vx = f(); this.vy = f(); this.vz = f();
    this.age = f(); this.life = f(); this.s0 = f(); this.s1 = f();
    this.a0 = f(); this.drag = f(); this.grav = f();
    this.c0 = new Float32Array(cap * 3);
    this.c1 = new Float32Array(cap * 3);
  }

  /** Couleur 0xRRGGBB (sRGB) → composantes linéaires, sans allocation. */
  static lin(hex: number): [number, number, number] {
    _c0.setHex(hex);
    return [_c0.r, _c0.g, _c0.b];
  }

  spawn(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    life: number, size0: number, size1: number,
    c0: readonly [number, number, number], c1: readonly [number, number, number],
    alpha: number, drag = 0, grav = 0,
  ): void {
    if (this.n >= this.cap - 64) return;
    const i = this.n++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.age[i] = 0; this.life[i] = life;
    this.s0[i] = size0; this.s1[i] = size1;
    this.a0[i] = alpha; this.drag[i] = drag; this.grav[i] = grav;
    const k = i * 3;
    this.c0[k] = c0[0]; this.c0[k + 1] = c0[1]; this.c0[k + 2] = c0[2];
    this.c1[k] = c1[0]; this.c1[k + 1] = c1[1]; this.c1[k + 2] = c1[2];
  }

  /** Avance le pool et réécrit les instances ; à appeler une fois par image avant les `put()`. */
  step(dt: number): void {
    let i = 0;
    const damp0 = dt;
    while (i < this.n) {
      const a = (this.age[i] += dt);
      const L = this.life[i];
      if (a >= L) {
        // Suppression par échange avec la dernière.
        const j = --this.n;
        if (j !== i) this.copy(j, i);
        continue;
      }
      const d = Math.max(0, 1 - this.drag[i] * damp0);
      this.vx[i] *= d; this.vy[i] = this.vy[i] * d - this.grav[i] * dt; this.vz[i] *= d;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      i++;
    }
    this.cursor = 0;
    for (let k = 0; k < this.n; k++) {
      const t = this.age[k] / this.life[k];
      const s = this.s0[k] + (this.s1[k] - this.s0[k]) * t;
      // Alpha : montée rapide puis décroissance.
      const al = this.a0[k] * Math.min(1, t * 10) * (1 - t);
      this.write(this.px[k], this.py[k], this.pz[k], s,
        this.c0[k * 3] + (this.c1[k * 3] - this.c0[k * 3]) * t,
        this.c0[k * 3 + 1] + (this.c1[k * 3 + 1] - this.c0[k * 3 + 1]) * t,
        this.c0[k * 3 + 2] + (this.c1[k * 3 + 2] - this.c0[k * 3 + 2]) * t, al);
    }
  }

  /** Sprite d'une image (non conservé). */
  put(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a: number): void {
    if (this.cursor >= this.cap) return;
    this.write(x, y, z, size, r, g, b, a);
  }

  /** À la fin de l'image : publie le nombre d'instances. */
  end(): void {
    this.mesh.count = this.cursor;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }

  private write(x: number, y: number, z: number, s: number, r: number, g: number, b: number, a: number): void {
    const o = this.cursor * 16;
    const m = this.mats;
    m[o] = s; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = s; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const c = this.cursor * 4;
    this.cols[c] = r; this.cols[c + 1] = g; this.cols[c + 2] = b; this.cols[c + 3] = a;
    this.cursor++;
  }

  private copy(from: number, to: number): void {
    this.px[to] = this.px[from]; this.py[to] = this.py[from]; this.pz[to] = this.pz[from];
    this.vx[to] = this.vx[from]; this.vy[to] = this.vy[from]; this.vz[to] = this.vz[from];
    this.age[to] = this.age[from]; this.life[to] = this.life[from];
    this.s0[to] = this.s0[from]; this.s1[to] = this.s1[from];
    this.a0[to] = this.a0[from]; this.drag[to] = this.drag[from]; this.grav[to] = this.grav[from];
    for (let k = 0; k < 3; k++) {
      this.c0[to * 3 + k] = this.c0[from * 3 + k];
      this.c1[to * 3 + k] = this.c1[from * 3 + k];
    }
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}
