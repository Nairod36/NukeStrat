/**
 * Champignon atomique : quelques meshes poolés (pied, rim en tore, dôme du chapeau, anneau de condensation,
 * lueur et onde de choc posées sur le sol) animés par des shaders à bruit, complétés par des bouffées
 * de particules (ent-particles.ts) pour casser la silhouette. Une instance = une explosion.
 * Phases (temps normalisé `tn`, en secondes pour une bombe stratégique) :
 *  0-0.3 éclair · 0-1.3 boule de feu (0.45 R) · 0.2-5 pied et chapeau qui montent · 1-4 anneau de condensation ·
 *  0-2.4 onde de choc jusqu'à R · 4-7.4 refroidissement (jaune → orange → gris-brun) et dissipation.
 */
import * as THREE from 'three';
import type { SceneCtx } from './api';
import { ParticleBatch } from './ent-particles';

const L = ParticleBatch.lin;
const ORANGE = L(0xff8a2a);
const EMBER = L(0xc2370f);
const GRAY = L(0x77706a);
const DARKG = L(0x2a2827);
const DUST = L(0x9a8467);
const HOTW = L(0xfff1c8);

const NOISE = /* glsl */ `
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x){
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.07 + 3.1) + 0.15 * vnoise(p * 4.3 + 7.7); }
`;

const BODY_VERT = /* glsl */ `
attribute vec2 aTW;
uniform float uT, uTurb, uSeed;
uniform float uH, uR0, uFlare;
uniform float uMaj, uTube, uSquash, uRoll;
varying vec3 vN;
varying vec3 vW;
varying float vNoise;
varying float vBias;
${NOISE}
void main() {
  vec3 p = position;
  vec3 n = normal;
  float noise = 0.5;
  float bias = 0.5;
#if defined(MODE_STEM)
  float v = clamp(position.y + 0.5, 0.0, 1.0);
  vec2 d = normalize(position.xz + vec2(1e-5));
  noise = fbm(vec3(d * 1.7, v * 3.2 - uT * 0.8) + uSeed);
  float r = uR0 * (1.0 + uFlare * pow(1.0 - v, 3.2)) * (1.0 + 0.5 * smoothstep(0.78, 1.0, v));
  r *= 1.0 + (noise - 0.5) * uTurb * 1.7 + 0.1 * sin(v * 13.0 - uT * 1.6 + uSeed * 5.0);
  p = vec3(d.x * r, v * uH, d.y * r);
  n = normalize(vec3(d.x, 0.35, d.y));
  bias = 1.0 - v * 0.8;
#elif defined(MODE_TORUS)
  vec3 dir = vec3(cos(aTW.x), 0.0, sin(aTW.x));
  float w = aTW.y;
  float wr = w + uRoll;
  float ring = 1.5 + cos(wr);
  noise = fbm(vec3(dir.x * ring, sin(wr) * 1.5, dir.z * ring) * 1.25 + uSeed);
  float k = 1.0 + (noise - 0.5) * uTurb;
  float rr = uMaj + uTube * cos(w) * k;
  float yy = uTube * sin(w) * uSquash * (0.8 + 0.4 * noise);
  p = dir * rr + vec3(0.0, yy, 0.0);
  n = normalize(vec3(dir.x * cos(w), sin(w) / max(uSquash, 0.25), dir.z * cos(w)));
  bias = 0.55 - 0.45 * sin(w);
#else
  noise = fbm(position * 2.3 + vec3(0.0, -uT * 0.7, 0.0) + uSeed);
  p *= 1.0 + (noise - 0.5) * uTurb;
  bias = 0.85 - 0.45 * normal.y;
#endif
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vW = wp.xyz;
  vN = normalize(mat3(modelMatrix) * n);
  vNoise = noise;
  vBias = bias;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const BODY_FRAG = /* glsl */ `
uniform vec3 uSun, uBase;
uniform float uHeat, uAlpha, uGlow, uDet, uT, uBreak, uHeavy;
varying vec3 vN;
varying vec3 vW;
varying float vNoise;
varying float vBias;
${NOISE}
void main() {
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float fres = abs(dot(N, V));
  float ndl = clamp(dot(N, uSun) * 0.5 + 0.5, 0.0, 1.0);
  vec3 q = vW * uDet + vec3(0.0, -uT * 0.45, 0.0);
  float dn = fbm(q);
  float dn2 = fbm(q + uSun * 0.45);
  float nz = mix(vNoise, dn, 0.7);
  float lit = clamp(ndl + (dn - dn2) * 2.2, 0.0, 1.0);
  float hot = clamp(uHeat * (0.25 + 1.05 * vBias) * (0.25 + 1.5 * nz), 0.0, 1.25);
  vec3 smokeC = uBase * (0.32 + 0.9 * lit) * (0.62 + 0.8 * nz);
  vec3 c1 = vec3(0.42, 0.07, 0.02);
  vec3 c2 = vec3(1.0, 0.36, 0.06);
  vec3 c3 = vec3(1.0, 0.72, 0.2);
  vec3 c4 = vec3(1.0, 0.94, 0.7);
  float ion = uHeavy * (1.0 - smoothstep(0.9, 3.0, uT));
  c1 = mix(c1, vec3(0.35, 0.02, 0.42), ion);
  c2 = mix(c2, vec3(1.0, 0.14, 0.54), ion);
  c3 = mix(c3, vec3(1.0, 0.65, 0.9), ion);
  c4 = mix(c4, vec3(0.89, 0.95, 1.0), ion);
  vec3 fire = hot < 0.4 ? mix(c1, c2, hot / 0.4) : hot < 0.8 ? mix(c2, c3, (hot - 0.4) / 0.4) : mix(c3, c4, min(1.0, (hot - 0.8) / 0.45));
  vec3 col = mix(smokeC, fire * (1.0 + uGlow), smoothstep(0.1, 0.42, hot));
  float a = uAlpha * smoothstep(0.03, 0.55, fres) * (0.8 + 0.3 * nz) * (1.0 + uBreak * (nz - 0.55) * 3.0);
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VERT = /* glsl */ `
attribute vec2 aRU;
varying vec2 vRU;
void main() {
  vRU = aRU;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RING_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha, uSeed;
varying vec2 vRU;
void main() {
  float a;
#ifdef GLOW
  a = pow(max(0.0, 1.0 - vRU.y), 1.5);
#else
  float wob = 0.85 + 0.15 * sin(vRU.x * 19.0 + uSeed) * sin(vRU.x * 7.0 - uSeed * 2.0);
  a = (0.35 * smoothstep(0.0, 0.8, vRU.y) + 0.85 * smoothstep(0.6, 0.95, vRU.y)) * (1.0 - smoothstep(0.96, 1.0, vRU.y)) * wob;
#endif
  gl_FragColor = vec4(uColor, uAlpha * a);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const sstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const easeOut = (t: number, p = 2.2): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** p;

type Mode = 'STEM' | 'TORUS' | 'BALL';

function bodyMaterial(mode: Mode, sun: THREE.Vector3, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    defines: { [`MODE_${mode}`]: '' },
    uniforms: {
      uT: { value: 0 }, uTurb: { value: 0.4 }, uSeed: { value: seed },
      uH: { value: 1 }, uR0: { value: 1 }, uFlare: { value: 1 },
      uMaj: { value: 1 }, uTube: { value: 0.4 }, uSquash: { value: 1 }, uRoll: { value: 0 },
      uSun: { value: sun }, uBase: { value: new THREE.Color(0.3, 0.26, 0.23) },
      uHeavy: { value: 0 }, uHeat: { value: 1 }, uAlpha: { value: 1 }, uGlow: { value: 0 }, uDet: { value: 0.3 }, uBreak: { value: 0 },
    },
    transparent: true,
    depthWrite: true,
    fog: false,
  });
}

function ringMaterial(glow: boolean, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: RING_VERT,
    fragmentShader: RING_FRAG,
    defines: glow ? { GLOW: '' } : {},
    uniforms: { uColor: { value: new THREE.Color(1, 0.6, 0.2) }, uAlpha: { value: 0 }, uSeed: { value: seed } },
    transparent: true,
    depthWrite: false,
    blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
}

/** Ruban circulaire posé sur le sol (disque si r0 = 0). */
class GroundRing {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  private pos: Float32Array;
  private geo = new THREE.BufferGeometry();
  private static readonly N = 80;

  constructor(glow: boolean, order: number, seed: number) {
    const N = GroundRing.N;
    this.pos = new Float32Array((N + 1) * 2 * 3);
    const ru = new Float32Array((N + 1) * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      ru[i * 4] = i / N; ru[i * 4 + 1] = 0; ru[i * 4 + 2] = i / N; ru[i * 4 + 3] = 1;
      if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aRU', new THREE.BufferAttribute(ru, 2));
    this.geo.setIndex(idx);
    this.mat = ringMaterial(glow, seed);
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.visible = false;
  }

  set(cx: number, cz: number, r0: number, r1: number, lift: number, h: (x: number, z: number) => number): void {
    const N = GroundRing.N;
    const p = this.pos;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let k = 0; k < 2; k++) {
        const r = k ? r1 : r0;
        const x = cx + c * r;
        const z = cz + s * r;
        const o = (i * 2 + k) * 3;
        p[o] = x;
        p[o + 1] = Math.max(0.04, h(x, z)) + lift;
        p[o + 2] = z;
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}

function makeTorus(nu: number, nw: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = (nu + 1) * (nw + 1);
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const tw = new Float32Array(n * 2);
  const idx: number[] = [];
  for (let j = 0; j <= nw; j++) {
    for (let i = 0; i <= nu; i++) {
      const k = j * (nu + 1) + i;
      tw[k * 2] = (i / nu) * Math.PI * 2;
      tw[k * 2 + 1] = (j / nw) * Math.PI * 2;
      nor[k * 3 + 1] = 1;
      if (i < nu && j < nw) {
        const a = k;
        const b = k + 1;
        const c = k + nu + 1;
        const d = k + nu + 2;
        idx.push(a, c, b, b, c, d);
      }
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aTW', new THREE.BufferAttribute(tw, 2));
  g.setIndex(idx);
  return g;
}

/** Un champignon : pool de meshes réutilisés d'une explosion à l'autre. */
export class Mushroom {
  active = false;
  t = 0;
  x = 0;
  z = 0;
  gy = 0;
  R = 10;
  /** Facteur de durée : 1 = stratégique (7.4 s), < 1 = tactique, plus court. */
  ts = 1;
  dur = 7.4;
  private strat = true;
  private stem: THREE.Mesh;
  private rim: THREE.Mesh;
  private dome: THREE.Mesh;
  private cond: THREE.Mesh;
  private glow: GroundRing;
  private shock: GroundRing;
  private mats: THREE.ShaderMaterial[];
  private accDust = 0;
  private accSkirt = 0;
  private accPuff = 0;
  private accEmber = 0;
  readonly group = new THREE.Group();

  private static stemGeo: THREE.BufferGeometry | null = null;
  private static torusGeo: THREE.BufferGeometry | null = null;
  private static ballGeo: THREE.BufferGeometry | null = null;
  private static refs = 0;

  constructor(private ctx: SceneCtx, private smoke: ParticleBatch, private fire: ParticleBatch) {
    Mushroom.refs++;
    if (!Mushroom.stemGeo) {
      const g = new THREE.CylinderGeometry(1, 1, 1, 26, 22, true);
      Mushroom.stemGeo = g;
      Mushroom.torusGeo = makeTorus(44, 20);
      Mushroom.ballGeo = new THREE.SphereGeometry(1, 36, 24);
    }
    const sun = ctx.sunDir;
    const s = Math.random() * 50;
    const stemM = bodyMaterial('STEM', sun, s);
    const rimM = bodyMaterial('TORUS', sun, s + 11);
    const domeM = bodyMaterial('BALL', sun, s + 23);
    const condM = bodyMaterial('TORUS', sun, s + 31);
    this.mats = [stemM, rimM, domeM, condM];
    this.stem = new THREE.Mesh(Mushroom.stemGeo, stemM);
    this.rim = new THREE.Mesh(Mushroom.torusGeo!, rimM);
    this.dome = new THREE.Mesh(Mushroom.ballGeo!, domeM);
    this.cond = new THREE.Mesh(Mushroom.torusGeo!, condM);
    this.stem.renderOrder = 6;
    this.rim.renderOrder = 7;
    this.dome.renderOrder = 8;
    this.cond.renderOrder = 9;
    this.glow = new GroundRing(true, 4, s);
    this.shock = new GroundRing(false, 5, s);
    for (const m of [this.stem, this.rim, this.dome, this.cond]) {
      m.frustumCulled = false;
      m.visible = false;
      this.group.add(m);
    }
    this.group.add(this.glow.mesh, this.shock.mesh);
  }

  start(x: number, z: number, gy: number, R: number, strat: boolean): void {
    this.active = true;
    this.t = 0;
    this.x = x;
    this.z = z;
    this.gy = gy;
    this.R = R;
    this.strat = strat;
    for (const m of this.mats) m.uniforms.uHeavy.value = strat ? 1 : 0;
    this.ts = strat ? 1 : 0.72;
    this.dur = 7.4 * this.ts;
    this.accDust = this.accSkirt = this.accPuff = this.accEmber = 0;
    const s = Math.random() * 50;
    for (const m of this.mats) m.uniforms.uSeed.value = s + Math.random() * 30;
    this.glow.mat.uniforms.uSeed.value = s;
    this.shock.mat.uniforms.uSeed.value = s;
  }

  stop(): void {
    this.active = false;
    for (const c of this.group.children) c.visible = false;
  }

  /** Intensité de l'éclair/lumière (0..1) selon le temps normalisé. */
  flash(): number {
    const tn = this.t / this.ts;
    return tn < 0.06 ? tn / 0.06 : Math.exp(-(tn - 0.06) * 2.6);
  }

  /** Centre de la tête (chapeau) pour la lumière et le cadrage. */
  headY(): number {
    return this.gy + this.R * 0.5;
  }

  step(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    if (this.t >= this.dur) {
      this.stop();
      return;
    }
    const R = this.R;
    const tn = this.t / this.ts;
    const dn = this.dur / this.ts; // 7.4
    const hf = (x: number, z: number): number => this.ctx.heightAt(x, z);
    const { x, z, gy } = this;

    // Géométrie du chapeau.
    const rF = R * 0.45 * easeOut(tn / 1.3, 2.4);
    const grow = sstep(1.2, 5.0, tn);
    const rH = rF + R * 0.2 * grow;
    const yc = gy + rH * 0.8 + R * 1.4 * easeOut(tn / 5.2, 1.9);
    const heat = Math.min(1, Math.max(0, 1.15 - (tn - 0.35) / 4.0));
    const fadeOut = 1 - sstep(0.62 * dn, dn, tn);
    const flat = sstep(0.8, 3.2, tn);

    // Boule de feu → dôme du chapeau.
    const dm = this.dome.material as THREE.ShaderMaterial;
    this.dome.visible = true;
    this.dome.position.set(x, yc + rH * 0.12 * flat, z);
    this.dome.scale.set(rH * (0.95 + 0.1 * flat), rH * (1 - 0.42 * flat), rH * (0.95 + 0.1 * flat));
    dm.uniforms.uT.value = this.t;
    dm.uniforms.uTurb.value = 0.35 + 0.15 * flat;
    dm.uniforms.uHeat.value = heat * (1.1 - 0.35 * flat);
    dm.uniforms.uAlpha.value = fadeOut * (tn < 0.12 ? tn / 0.12 : 1);
    dm.uniforms.uGlow.value = 0.5 * (1 - sstep(0, 1.8, tn));
    dm.uniforms.uDet.value = 5 / Math.max(2, rH);
    (dm.uniforms.uBase.value as THREE.Color).setRGB(0.4, 0.31, 0.24);

    // Rim du chapeau (tore qui roule).
    const rimS = sstep(0.7, 1.9, tn);
    const rm = this.rim.material as THREE.ShaderMaterial;
    this.rim.visible = rimS > 0.01;
    this.rim.position.set(x, yc - rH * 0.2, z);
    rm.uniforms.uT.value = this.t;
    rm.uniforms.uMaj.value = rH * 0.7 * rimS;
    rm.uniforms.uTube.value = rH * 0.34 * rimS;
    rm.uniforms.uSquash.value = 0.9;
    rm.uniforms.uTurb.value = 0.5;
    rm.uniforms.uRoll.value = -tn * 1.5;
    rm.uniforms.uHeat.value = heat * 0.95;
    rm.uniforms.uAlpha.value = fadeOut * rimS;
    rm.uniforms.uDet.value = 4.5 / Math.max(2, rH);
    (rm.uniforms.uBase.value as THREE.Color).setRGB(0.42, 0.33, 0.26);

    // Pied.
    const stemTop = yc - rH * 0.3;
    const stemH = Math.max(0.01, stemTop - gy);
    const sm = this.stem.material as THREE.ShaderMaterial;
    const stemA = sstep(0.12, 0.7, tn) * fadeOut;
    this.stem.visible = stemA > 0.01;
    this.stem.position.set(x, gy, z);
    sm.uniforms.uT.value = this.t;
    sm.uniforms.uH.value = stemH;
    sm.uniforms.uR0.value = R * (0.1 + 0.05 * sstep(0.2, 3, tn));
    sm.uniforms.uFlare.value = 1.6;
    sm.uniforms.uTurb.value = 0.42;
    sm.uniforms.uHeat.value = heat * 0.8;
    sm.uniforms.uAlpha.value = stemA;
    sm.uniforms.uDet.value = 5 / Math.max(2, R * 0.3);
    (sm.uniforms.uBase.value as THREE.Color).setRGB(0.4, 0.31, 0.24);

    // Anneau de condensation autour du pied.
    const cb = sstep(1.1, 2.0, tn) * (1 - sstep(3.6, 5.6, tn));
    const cm = this.cond.material as THREE.ShaderMaterial;
    this.cond.visible = cb > 0.01;
    const cf = (tn - 1.0) / 4.4;
    this.cond.position.set(x, gy + (stemTop - gy) * (0.5 + 0.12 * cf), z);
    cm.uniforms.uT.value = this.t;
    cm.uniforms.uMaj.value = R * (0.22 + 0.34 * Math.min(1, Math.max(0, cf)));
    cm.uniforms.uTube.value = R * 0.03;
    cm.uniforms.uBreak.value = 1;
    cm.uniforms.uSquash.value = 0.7;
    cm.uniforms.uTurb.value = 0.5;
    cm.uniforms.uRoll.value = tn * 0.8;
    cm.uniforms.uHeat.value = 0;
    cm.uniforms.uAlpha.value = cb * 0.4 * fadeOut;
    cm.uniforms.uDet.value = 1.2 / Math.max(2, R * 0.2);
    (cm.uniforms.uBase.value as THREE.Color).setRGB(0.95, 0.94, 0.92);

    // Lueur au sol puis onde de choc.
    const gA = (1 - sstep(0.4, 3.4, tn)) * (tn < 0.08 ? tn / 0.08 : 1);
    this.glow.mesh.visible = gA > 0.01;
    this.glow.mat.uniforms.uAlpha.value = gA * 0.8;
    (this.glow.mat.uniforms.uColor.value as THREE.Color).setRGB(1, this.strat ? 0.28 : 0.5 + 0.2 * (1 - heat), this.strat ? 0.89 : 0.14);
    this.glow.set(x, z, 0, R * (0.35 + 0.5 * easeOut(tn / 1.6)), 0.12, hf);
    const sr = R * 1.02 * easeOut(tn / 2.5, 2.0);
    const sw = R * (0.36 - 0.2 * sstep(0, 3, tn));
    const sA = (1 - sstep(1.9, 3.8, tn)) * sstep(0.0, 0.1, tn);
    this.shock.mesh.visible = sA > 0.01 && sr > 0.3;
    this.shock.mat.uniforms.uAlpha.value = sA * 0.9;
    const sh = (1 - sstep(0, 2.4, tn)) * 0.3;
    (this.shock.mat.uniforms.uColor.value as THREE.Color).setRGB(0.95, 0.78 + 0.15 * (1 - sh), this.strat ? 1 : 0.55 + 0.35 * (1 - sh));
    if (this.shock.mesh.visible) this.shock.set(x, z, Math.max(0, sr - sw), sr, 0.2, hf);

    this.emit(dt, tn, rH, yc, heat, sr, fadeOut);
  }

  private emit(dt: number, tn: number, rH: number, yc: number, heat: number, sr: number, fadeOut: number): void {
    const R = this.R;
    const { x, z, gy } = this;
    const q = this.strat ? 1 : 0.6;
    // Éclair : grosse sphère blanche très brève (+ halo orange plus long).
    if (tn < 0.5) {
      const k = 1 - tn / 0.5;
      this.fire.put(x, gy + R * 0.25, z, R * (2.6 + tn * 3), 1, 0.96, 0.82, k * k * k);
      this.fire.put(x, gy + R * 0.3, z, R * 1.2, 1, 0.9, 0.6, Math.min(1, k * 1.5));
    }
    // Poussière rasante portée par l'onde de choc.
    if (tn < 2.6) {
      this.accDust += dt * 230 * q;
      while (this.accDust >= 1) {
        this.accDust--;
        const a = Math.random() * 6.283;
        const rr = sr * (0.82 + Math.random() * 0.18);
        const px = x + Math.cos(a) * rr;
        const pz = z + Math.sin(a) * rr;
        const py = Math.max(0.1, this.ctx.heightAt(px, pz)) + 0.3 + Math.random() * R * 0.05;
        this.smoke.spawn(px, py, pz, Math.cos(a) * R * 0.1, R * 0.05, Math.sin(a) * R * 0.1, 1.8 + Math.random() * 1.4, R * 0.09, R * 0.24, DUST, GRAY, 0.5 * (1 - tn / 2.8), 0.7);
      }
    }
    // Jupe de poussière à la base du pied.
    if (tn > 0.25 && tn < 4.6) {
      this.accSkirt += dt * 55 * q;
      while (this.accSkirt >= 1) {
        this.accSkirt--;
        const a = Math.random() * 6.283;
        const rr = R * (0.1 + Math.random() * 0.22);
        this.smoke.spawn(x + Math.cos(a) * rr, gy + 0.4, z + Math.sin(a) * rr, Math.cos(a) * R * 0.05, R * 0.04, Math.sin(a) * R * 0.05, 2.4 + Math.random() * 1.5, R * 0.16, R * 0.38, DUST, DARKG, 0.42, 0.4);
      }
    }
    // Bouffées sur le chapeau : cassent la silhouette, étincelles incandescentes au début.
    if (tn > 0.2 && tn < 5.8) {
      this.accPuff += dt * 110 * q;
      while (this.accPuff >= 1) {
        this.accPuff--;
        const a = Math.random() * 6.283;
        const rr = rH * (0.85 + Math.random() * 0.3);
        const ey = yc + (Math.random() - 0.35) * rH * 0.7;
        const hot = heat > 0.35;
        this.smoke.spawn(x + Math.cos(a) * rr, ey, z + Math.sin(a) * rr, Math.cos(a) * R * 0.03, R * 0.03, Math.sin(a) * R * 0.03, 1.8 + Math.random() * 1.2, rH * 0.3, rH * 0.5, hot ? ORANGE : GRAY, DARKG, 0.32 * fadeOut, 0.3);
      }
    }
    if (tn < 1.6) {
      this.accEmber += dt * 90 * q;
      while (this.accEmber >= 1) {
        this.accEmber--;
        const a = Math.random() * 6.283;
        const e = (Math.random() - 0.2) * 1.2;
        const s = R * (0.25 + Math.random() * 0.5);
        this.fire.spawn(x, gy + R * 0.2, z, Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + R * 0.2, Math.sin(a) * Math.cos(e) * s, 0.5 + Math.random() * 0.7, R * 0.05, R * 0.02, HOTW, EMBER, 0.9, 1.2, 4);
      }
    }
  }

  dispose(): void {
    for (const m of this.mats) m.dispose();
    this.glow.dispose();
    this.shock.dispose();
    if (--Mushroom.refs === 0) {
      Mushroom.stemGeo?.dispose();
      Mushroom.torusGeo?.dispose();
      Mushroom.ballGeo?.dispose();
      Mushroom.stemGeo = Mushroom.torusGeo = Mushroom.ballGeo = null;
    }
  }
}
