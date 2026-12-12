import * as THREE from 'three';
import { Res, Terrain } from '../game/constants';
import type { GameMap } from '../game/map';
import { albedoColors } from './palette';

/**
 * Relief : altitude monde (Y) d'une tuile à partir de l'altitude normalisée `elev`.
 * Terre : 0.08 + 13·e^1.8 (plaines ≈ 0.4 à 1.5, collines 3 à 6, sommets jusqu'à ≈ 13).
 * Eau : −(0.06 + 2.6·|e|^0.9) (hauts-fonds ≈ −0.4, abysses ≈ −2.7).
 */
export function tileY(e: number): number {
  return e > 0 ? 0.08 + 13 * Math.pow(e, 1.8) : -(0.06 + 2.6 * Math.pow(-e, 0.9));
}

function ihash(x: number, z: number): number {
  let h = Math.imul(x * 374761393 + z * 668265263 + 0x51ed27, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Bruit de valeur lissé, dans [0, 1]. */
function vnoise2(x: number, z: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  let fx = x - x0;
  let fz = z - z0;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = ihash(x0, z0);
  const b = ihash(x0 + 1, z0);
  const c = ihash(x0, z0 + 1);
  const d = ihash(x0 + 1, z0 + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

/** Crêtes : 1 - |2n - 1| sur trois octaves, élevé au carré pour affiner les arêtes ; dans [0, 1]. */
function ridged(x: number, z: number): number {
  let sum = 0;
  let amp = 0.55;
  let f = 0.11;
  let tot = 0;
  for (let o = 0; o < 3; o++) {
    const r = 1 - Math.abs(2 * vnoise2(x * f + o * 17.3, z * f - o * 9.1) - 1);
    sum += r * r * amp;
    tot += amp;
    amp *= 0.5;
    f *= 2.1;
  }
  return sum / tot;
}

/** Direction vers le soleil : nord-ouest, ≈ 40° au-dessus de l'horizon. */
export const SUN_DIR = new THREE.Vector3(-0.62, 0.52, -0.56).normalize();

/** Champ d'altitudes aux centres des tuiles. */
export class HeightField {
  readonly y: Float32Array;
  constructor(readonly w: number, readonly h: number, map: GameMap) {
    this.y = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      let v = tileY(map.elev[i]);
      // Relief de montagne : crêtes ajoutées au-dessus de ≈ 3.5 d'altitude seulement (plaines et côtes intactes).
      if (v > 3.5) {
        const m = Math.min(1, (v - 3.5) / 4.5);
        const k = m * m * (3 - 2 * m);
        v += k * (ridged(i % w, (i / w) | 0) * 4.2 - 1.4) * (0.55 + 0.45 * Math.min(1, v / 10));
      }
      this.y[i] = v;
    }
  }

  /** Altitude en (x, z) flottants (tuiles) : interpolation sur les mêmes triangles que le maillage. */
  at(x: number, z: number): number {
    const { w, h, y } = this;
    const fx = Math.min(w - 1, Math.max(0, x - 0.5));
    const fz = Math.min(h - 1, Math.max(0, z - 0.5));
    const x0 = Math.min(w - 2, fx | 0);
    const z0 = Math.min(h - 2, fz | 0);
    const tx = fx - x0;
    const tz = fz - z0;
    const i = z0 * w + x0;
    // Quad (a, a+1, b, b+1) coupé selon la diagonale (a+1, b).
    if (tx + tz <= 1) return y[i] + (y[i + 1] - y[i]) * tx + (y[i + w] - y[i]) * tz;
    return y[i + w + 1] + (y[i + w] - y[i + w + 1]) * (1 - tx) + (y[i + 1] - y[i + w + 1]) * (1 - tz);
  }
}

/** Ombre portée du relief sur chaque tuile (255 = au soleil). */
function bakeShadows(f: HeightField): Uint8Array {
  const { w, h, y } = f;
  const out = new Uint8Array(w * h);
  const hl = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const dx = SUN_DIR.x / hl;
  const dz = SUN_DIR.z / hl;
  const rise = SUN_DIR.y / hl;
  let maxY = 0;
  for (let i = 0; i < y.length; i++) if (y[i] > maxY) maxY = y[i];
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const i = z * w + x;
      const h0 = Math.max(0, y[i]);
      let occ = 0;
      for (let d = 1; d <= 24; d++) {
        const ray = h0 + d * rise;
        if (ray > maxY) break;
        const px = Math.round(x + dx * d);
        const pz = Math.round(z + dz * d);
        if (px < 0 || pz < 0 || px >= w || pz >= h) break;
        const th = y[pz * w + px];
        if (th > ray) {
          const o = (th - ray) / (0.6 + d * 0.16);
          if (o > occ) occ = o;
        }
      }
      out[i] = 255 - Math.min(1, occ) * 255;
    }
  }
  return out;
}

export interface TerrainTextures {
  base: THREE.DataTexture;
  info: THREE.DataTexture;
  height: THREE.DataTexture;
}

function mk(data: Uint8Array | Uint16Array, w: number, h: number, format: THREE.PixelFormat, type: THREE.TextureDataType, mips: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, format, type);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.generateMipmaps = mips;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Textures statiques du terrain : albedo, infos (ombre, gisement, biome) et altitude (demi-flottant). */
export function buildTextures(map: GameMap, f: HeightField): TerrainTextures {
  const { w, h } = map;
  const shadow = bakeShadows(f);
  const info = new Uint8Array(w * h * 4);
  const hh = new Uint16Array(w * h);
  for (let i = 0; i < w * h; i++) {
    info[i * 4] = shadow[i];
    // Gisement : 0 aucun, 85 métal, 170 uranium, 255 pétrole (res / 3).
    info[i * 4 + 1] = map.surfRes[i] === Res.None ? 0 : map.surfRes[i] * 85;
    info[i * 4 + 2] = map.terrain[i] * 42;
    info[i * 4 + 3] = 255;
    hh[i] = THREE.DataUtils.toHalfFloat(f.y[i]);
  }
  return {
    base: mk(albedoColors(map), w, h, THREE.RGBAFormat, THREE.UnsignedByteType, true),
    info: mk(info, w, h, THREE.RGBAFormat, THREE.UnsignedByteType, false),
    height: mk(hh, w, h, THREE.RedFormat, THREE.HalfFloatType, false),
  };
}

/** Niveau de la jupe qui ferme le bord de la carte. */
const SKIRT_Y = -4;

/** Maillage unique du terrain : un sommet par centre de tuile, normales lissées, jupe d'une demi-tuile au bord. */
export function buildGeometry(map: GameMap, f: HeightField): THREE.BufferGeometry {
  const { w, h } = map;
  const W = w + 2;
  const H = h + 2;
  const pos = new Float32Array(W * H * 3);
  const nor = new Float32Array(W * H * 3);
  const y = f.y;
  for (let gz = 0; gz < H; gz++) {
    for (let gx = 0; gx < W; gx++) {
      const k = (gz * W + gx) * 3;
      const x = gx - 1;
      const z = gz - 1;
      const ring = x < 0 || z < 0 || x >= w || z >= h;
      pos[k] = x < 0 ? 0 : x >= w ? w : x + 0.5;
      pos[k + 2] = z < 0 ? 0 : z >= h ? h : z + 0.5;
      if (ring) {
        pos[k + 1] = SKIRT_Y;
        const ox = x < 0 ? -1 : x >= w ? 1 : 0;
        const oz = z < 0 ? -1 : z >= h ? 1 : 0;
        const l = 1 / Math.hypot(ox, oz, 0.3);
        nor[k] = ox * l;
        nor[k + 1] = 0.3 * l;
        nor[k + 2] = oz * l;
        continue;
      }
      const i = z * w + x;
      pos[k + 1] = y[i];
      const xl = y[x > 0 ? i - 1 : i];
      const xr = y[x < w - 1 ? i + 1 : i];
      const zu = y[z > 0 ? i - w : i];
      const zd = y[z < h - 1 ? i + w : i];
      const nx = xl - xr;
      const nz = zu - zd;
      const l = 1 / Math.hypot(nx, 2, nz);
      nor[k] = nx * l;
      nor[k + 1] = 2 * l;
      nor[k + 2] = nz * l;
    }
  }
  const idx = new Uint32Array((W - 1) * (H - 1) * 6);
  let q = 0;
  for (let z = 0; z < H - 1; z++) {
    for (let x = 0; x < W - 1; x++) {
      const a = z * W + x;
      const b = a + W;
      idx[q++] = a;
      idx[q++] = b;
      idx[q++] = a + 1;
      idx[q++] = a + 1;
      idx[q++] = b;
      idx[q++] = b + 1;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(w / 2, 0, h / 2), Math.hypot(w, h) / 2 + 20);
  return g;
}

export const isLandTerrain = (t: number): boolean => t >= Terrain.Plains;

/** Déformation absolue depuis le relief initial, y compris si plusieurs impacts se recouvrent. */
export function applyScars(map: GameMap, scars: Uint8Array, field: HeightField, geo: THREE.BufferGeometry, textures: TerrainTextures) {
  const pos = geo.getAttribute('position');
  const normal = geo.getAttribute('normal');
  const info = textures.info.image.data as Uint8Array;
  const height = textures.height.image.data as Uint16Array;
  const { w, h, y } = field;
  let flooded = false;
  for (let i = 0; i < scars.length; i++) {
    const land = isLandTerrain(map.terrain[i]);
    const alpha = land ? 255 - scars[i] : 255;
    if (!scars[i] || (info[4 * i + 3] === alpha && info[4 * i + 2] === map.terrain[i] * 42)) continue;
    if (!land) {
      flooded = true;
      info[4 * i] = 255;
      info[4 * i + 1] = 0;
      info[4 * i + 2] = map.terrain[i] * 42;
    }
    const t = scars[i] / 255;
    const rim = Math.exp(-(((t - 0.36) / 0.115) ** 2));
    const base = tileY(map.elev[i]);
    y[i] = !land ? base : Math.max(0.055, base * (1 - Math.min(1, t * 1.18)) + rim * (0.78 + 0.38 * ihash(i % w, Math.floor(i / w))));
    pos.setY((Math.floor(i / w) + 1) * (w + 2) + (i % w) + 1, y[i]);
    height[i] = THREE.DataUtils.toHalfFloat(y[i]);
    info[4 * i + 3] = alpha;
  }
  if (flooded) {
    (textures.base.image.data as Uint8Array).set(albedoColors(map));
    textures.base.needsUpdate = true;
  }
  for (let i = 0; i < scars.length; i++) {
    const x = i % w, z = Math.floor(i / w);
    if (!(scars[i] || scars[i - 1] || scars[i + 1] || scars[i - w] || scars[i + w])) continue;
    const nx = y[x ? i - 1 : i] - y[x + 1 < w ? i + 1 : i];
    const nz = y[z ? i - w : i] - y[z + 1 < h ? i + w : i];
    const len = Math.hypot(nx, 2, nz);
    normal.setXYZ((z + 1) * (w + 2) + x + 1, nx / len, 2 / len, nz / len);
  }
  pos.needsUpdate = normal.needsUpdate = textures.height.needsUpdate = textures.info.needsUpdate = true;
}
