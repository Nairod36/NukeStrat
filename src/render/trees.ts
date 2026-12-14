import * as THREE from 'three';
import { Terrain } from '../game/constants';
import type { GameMap } from '../game/map';
import { treeHash as hash, treeSlots } from '../game/forestry';
import type { HeightField } from './terrain';

const CHUNK = 32;

/** Forêts : petits conifères en instances, un bloc par carré de 32×32 tuiles (élagage par la caméra). */
export class Trees {
  readonly group = new THREE.Group();
  private w: number;
  private h: number;
  private distant: THREE.BufferGeometry;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshLambertMaterial;
  /** `base` garde les matrices d'origine pour faire repousser les arbres abattus ; un impact y met l'échelle à 0 pour de bon. */
  private chunks: { mesh: THREE.InstancedMesh; cx: number; cz: number; tiles: number[]; first: Uint32Array; base: Float32Array }[] = [];
  private cols: number;
  private chunkAt = new Map<number, number>();

  constructor(map: GameMap, f: HeightField) {
    const { w, h } = map;
    this.w = w;
    this.h = h;
    this.cols = Math.ceil(w / CHUNK);
    // Deux cônes superposés (feuillage) sur un petit tronc ; couleur de sommet : base sombre, pointe claire.
    const parts: THREE.BufferGeometry[] = [];
    const cone = (r: number, hgt: number, y: number, dark: number, light: number): void => {
      const g = new THREE.ConeGeometry(r, hgt, 6, 1, true);
      g.translate(0, y + hgt / 2, 0);
      const p = g.getAttribute('position');
      const col = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const t = THREE.MathUtils.clamp((p.getY(i) - y) / hgt, 0, 1);
        const v = dark + (light - dark) * t;
        col[i * 3] = v * 0.22;
        col[i * 3 + 1] = v * 0.46;
        col[i * 3 + 2] = v * 0.2;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts.push(g);
    };
    // À quelques pixels par arbre, une seule couronne évite le scintillement des branches.
    cone(.34, 1.05, .02, .40, .93);
    this.distant = mergeColored(parts);
    parts.length = 0;
    cone(0.33, 0.5, 0.14, 0.36, 0.78);
    cone(0.28, 0.46, 0.38, 0.5, 0.87);
    cone(0.2, 0.44, 0.65, 0.68, 1.0);
    const trunk = new THREE.CylinderGeometry(0.04, 0.05, 0.2, 4);
    trunk.translate(0, 0.1, 0);
    const tc = new Float32Array(trunk.getAttribute('position').count * 3);
    for (let i = 0; i < tc.length; i += 3) {
      tc[i] = 0.3;
      tc[i + 1] = 0.2;
      tc[i + 2] = 0.12;
    }
    trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    parts.push(trunk);
    this.geo = mergeColored(parts);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const sc = new THREE.Vector3();
    const ps = new THREE.Vector3();
    const col = new THREE.Color();
    for (let cz = 0; cz < h; cz += CHUNK) {
      for (let cx = 0; cx < w; cx += CHUNK) {
        const list: number[] = [];
        for (let z = cz; z < Math.min(h, cz + CHUNK); z++) {
          for (let x = cx; x < Math.min(w, cx + CHUNK); x++) {
            const i = z * w + x;
            if (map.terrain[i] === Terrain.Forest) list.push(i);
          }
        }
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(this.geo, this.mat, list.length * 2);
        let n = 0;
        const first = new Uint32Array(list.length + 1);
        let li = 0;
        for (const i of list) {
          first[li++] = n;
          const x = i % w;
          const z = (i / w) | 0;
          for (let k = 0; k < 2; k++) {
            if (k >= treeSlots(i)) continue;
            const px = x + 0.18 + hash(i, k * 3 + 1) * 0.64;
            const pz = z + 0.18 + hash(i, k * 3 + 2) * 0.64;
            const s = 0.85 + hash(i, k * 3 + 3) * 0.7;
            ps.set(px, f.at(px, pz) - 0.03, pz);
            e.set(0, hash(i, k + 20) * 6.28, 0);
            q.setFromEuler(e);
            sc.set(s, s * (0.9 + hash(i, k + 30) * 0.5), s);
            m.compose(ps, q, sc);
            mesh.setMatrixAt(n, m);
            const tone = 0.8 + hash(i, k + 40) * 0.4;
            col.setRGB(tone * (0.85 + hash(i, k + 50) * 0.25), tone, tone * 0.9);
            mesh.setColorAt(n, col);
            n++;
          }
        }
        first[li] = n;
        mesh.castShadow = true;
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        this.chunkAt.set((cz / CHUNK) * this.cols + cx / CHUNK, this.chunks.length);
        this.chunks.push({ mesh, cx: cx + CHUNK / 2, cz: cz + CHUNK / 2, tiles: list, first,
          base: (mesh.instanceMatrix.array as Float32Array).slice(0, n * 16) });
      }
    }
  }

  /** Rase les arbres dont le pied est à moins de `r` tuiles de (x, z) (coordonnées flottantes) : échelle mise à 0. */
  clear(x: number, z: number, r: number): void {
    const r2 = r * r;
    const tx0 = Math.max(0, Math.floor(x - r));
    const tx1 = Math.min(this.w - 1, Math.floor(x + r));
    const tz0 = Math.max(0, Math.floor(z - r));
    const tz1 = Math.min(this.h - 1, Math.floor(z + r));
    const touched = new Set<number>();
    for (let tz = tz0; tz <= tz1; tz++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const found = this.find(tz * this.w + tx);
        if (!found) continue;
        const { ci, k } = found;
        const c = this.chunks[ci];
        const a = c.mesh.instanceMatrix.array as Float32Array;
        for (let n = c.first[k]; n < c.first[k + 1]; n++) {
          const o = n * 16;
          const dx = c.base[o + 12] - x;
          const dz = c.base[o + 14] - z;
          if (dx * dx + dz * dz > r2) continue;
          flatten(a, o);
          flatten(c.base, o);
          touched.add(ci);
        }
      }
    }
    for (const ci of touched) this.chunks[ci].mesh.instanceMatrix.needsUpdate = true;
  }

  /** Laisse debout les `standing` premiers arbres de la tuile, abat les suivants (coupe et repousse). */
  setStanding(tile: number, standing: number): void {
    const found = this.find(tile);
    if (!found) return;
    const c = this.chunks[found.ci];
    const a = c.mesh.instanceMatrix.array as Float32Array;
    for (let n = c.first[found.k], j = 0; n < c.first[found.k + 1]; n++, j++) {
      const o = n * 16;
      if (j < standing) a.set(c.base.subarray(o, o + 16), o);
      else flatten(a, o);
    }
    c.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Bloc et rang d'une tuile boisée (recherche dichotomique dans la liste triée du bloc). */
  private find(id: number): { ci: number; k: number } | null {
    const ci = this.chunkAt.get(Math.floor(Math.floor(id / this.w) / CHUNK) * this.cols + Math.floor((id % this.w) / CHUNK));
    if (ci === undefined) return null;
    const tiles = this.chunks[ci].tiles;
    let lo = 0;
    let hi = tiles.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const v = tiles[mid];
      if (v === id) return { ci, k: mid };
      if (v < id) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  /** Visible seulement de près : de loin, la teinte du terrain suffit. */
  update(zoom: number, tx: number, tz: number, dist: number): void {
    this.group.visible = zoom > 5.5;
    if (!this.group.visible) return;
    const reach = Math.max(60, dist * 3.2);
    const geometry = zoom < 12 ? this.distant : this.geo;
    for (const c of this.chunks) {
      c.mesh.geometry = geometry;
      c.mesh.visible = Math.hypot(c.cx - tx, c.cz - tz) < reach + CHUNK;
    }
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh.dispose();
    this.distant.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}

/** Échelle nulle : l'instance disparaît sans changer l'ordre des autres. */
function flatten(a: Float32Array, o: number): void {
  a[o] = a[o + 1] = a[o + 2] = a[o + 4] = a[o + 5] = a[o + 6] = a[o + 8] = a[o + 9] = a[o + 10] = 0;
}

/** Fusionne des géométries non indexées avec attribut `color`. */
function mergeColored(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let total = 0;
  for (const g of flat) total += g.getAttribute('position').count;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of flat) {
    pos.set(g.getAttribute('position').array as Float32Array, o * 3);
    nor.set(g.getAttribute('normal').array as Float32Array, o * 3);
    col.set(g.getAttribute('color').array as Float32Array, o * 3);
    o += g.getAttribute('position').count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const g of parts) g.dispose();
  for (const g of flat) g.dispose();
  return out;
}
