import { Res, Terrain } from '../game/constants';
import type { GameMap } from '../game/map';

/** Couleur 0xAABBGGRR prête pour un Uint32Array posé sur un ImageData. */
export const pack = (r: number, g: number, b: number): number =>
  (255 << 24) | (clamp255(b) << 16) | (clamp255(g) << 8) | clamp255(r);

const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

type RGB = [number, number, number];

const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Couleur de fond hors carte (même teinte que les abysses). */
export const OCEAN_BG = '#0c2238';

const ABYSS: RGB = [12, 34, 58];
const DEEP: RGB = [20, 58, 92];
const SHALLOW: RGB = [38, 104, 140];
const LAGOON: RGB = [78, 158, 176];
const SAND: RGB = [222, 206, 150];
const SNOW: RGB = [236, 240, 244];

/** Dégradé bas → haut pour chaque terrain émergé. */
const LAND: Record<number, [RGB, RGB]> = {
  [Terrain.Plains]: [[122, 168, 86], [150, 178, 96]],
  [Terrain.Forest]: [[58, 122, 66], [44, 98, 58]],
  [Terrain.Hills]: [[150, 146, 92], [136, 118, 84]],
  [Terrain.Mountains]: [[124, 114, 104], [164, 160, 158]],
  [Terrain.Desert]: [[216, 192, 128], [200, 164, 104]],
};

/** Petit bruit déterministe par tuile (grain), dans [-1, 1]. */
function grain(i: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return ((h & 0xffff) / 0x7fff) - 1;
}

/**
 * Couleurs de base de la surface : profondeur de l'eau, plages, relief ombré
 * (éclairage nord-ouest tiré de l'altitude), neige, gisements.
 */
export function surfaceColors(map: GameMap): Uint32Array {
  const { w, h, terrain, shade, elev, coast, surfRes } = map;
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const t = terrain[i];
      const e = elev[i];
      let c: RGB;
      if (t < Terrain.Plains) {
        const d = Math.min(1, -e);
        // Hauts-fonds près des côtes, abysses au large.
        if (d < 0.18) c = mix(SHALLOW, DEEP, d / 0.18);
        else c = mix(DEEP, ABYSS, Math.min(1, (d - 0.18) / 0.5));
        if (coast[i] === 2) c = mix(c, LAGOON, 0.62);
        else if (t === Terrain.Water) c = mix(c, LAGOON, 0.16 * (1 - Math.min(1, d / 0.12)));
        const s = 0.97 + (shade[i] - 0.9) * 0.25 + grain(i) * 0.012;
        out[i] = pack(c[0] * s, c[1] * s, c[2] * s);
        continue;
      }
      const [lo, hi] = LAND[t] ?? LAND[Terrain.Plains];
      const hr = t === Terrain.Mountains ? Math.min(1, (e - 0.7) / 0.3) : t === Terrain.Hills ? Math.min(1, Math.max(0, (e - 0.5) / 0.2)) : Math.min(1, e / 0.5);
      c = mix(lo, hi, hr);
      if (t === Terrain.Mountains && e > 0.86) c = mix(c, SNOW, Math.min(1, (e - 0.86) / 0.08));
      if (coast[i] === 1 && t !== Terrain.Mountains) c = mix(c, SAND, 0.6);

      // Ombrage du relief : pente vers le sud-est = face éclairée.
      const xe = x < w - 1 ? i + 1 : i;
      const xw = x > 0 ? i - 1 : i;
      const yn = y > 0 ? i - w : i;
      const ys = y < h - 1 ? i + w : i;
      const ee = Math.max(0, elev[xe]);
      const ew = Math.max(0, elev[xw]);
      const en = Math.max(0, elev[yn]);
      const es = Math.max(0, elev[ys]);
      const slope = (ee - ew + (es - en)) * 5.5;
      const rug = t === Terrain.Mountains ? 1.5 : t === Terrain.Hills ? 1.15 : 0.8;
      let s = shade[i] * (1 + Math.max(-0.3, Math.min(0.3, slope * rug)));
      s += grain(i) * (t === Terrain.Forest ? 0.05 : 0.025);
      let r = c[0] * s;
      let g = c[1] * s;
      let b = c[2] * s;
      if (surfRes[i] === Res.Metal) {
        r = r * 0.4 + 196 * 0.6;
        g = g * 0.4 + 206 * 0.6;
        b = b * 0.4 + 222 * 0.6;
      } else if (surfRes[i] === Res.Oil) {
        r = r * 0.3 + 28 * 0.7;
        g = g * 0.3 + 24 * 0.7;
        b = b * 0.3 + 34 * 0.7;
      } else if (surfRes[i] === Res.Uranium) {
        r = r * 0.35 + 132 * 0.65;
        g = g * 0.35 + 250 * 0.65;
        b = b * 0.35 + 70 * 0.65;
      }
      out[i] = pack(r, g, b);
    }
  }
  return out;
}

// ───────────────────────── moteur 3D : textures de base ─────────────────────────

/** Fonds marins : sable clair près de la côte, vase sombre au large. */
const SEABED_SHALLOW: RGB = [190, 178, 134];
const SEABED_DEEP: RGB = [24, 52, 74];

/**
 * Couleur d'albédo par tuile pour le moteur 3D (RGBA8, w×h) : biome et petite variation, sans ombrage du relief
 * (l'éclairage est fait dans le shader). Sous l'eau : couleur du fond marin.
 */
export function albedoColors(map: GameMap): Uint8Array {
  const { w, h, terrain, shade, elev } = map;
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const t = terrain[i];
    const e = elev[i];
    let c: RGB;
    if (t < Terrain.Plains) {
      c = mix(SEABED_SHALLOW, SEABED_DEEP, Math.min(1, -e * 6));
    } else {
      const [lo, hi] = LAND[t] ?? LAND[Terrain.Plains];
      const hr = t === Terrain.Mountains ? Math.min(1, (e - 0.7) / 0.3) : t === Terrain.Hills ? Math.min(1, Math.max(0, (e - 0.5) / 0.2)) : Math.min(1, e / 0.5);
      c = mix(lo, hi, hr);
    }
    const s = 0.96 + (shade[i] - 0.9) * 0.5 + grain(i) * 0.02;
    out[i * 4] = clamp255(c[0] * s);
    out[i * 4 + 1] = clamp255(c[1] * s);
    out[i * 4 + 2] = clamp255(c[2] * s);
    out[i * 4 + 3] = 255;
  }
  return out;
}
