import { RNG } from './rng';
import { Res, SPAWN_MIN_LANDMASS, Terrain } from './constants';
import type { MapType } from './constants';

export interface GameMap {
  w: number;
  h: number;
  terrain: Uint8Array;
  /** Variation de teinte par tuile (texture). */
  shade: Float32Array;
  /** Gisements par tuile (Res) : métal, uranium, pétrole. */
  surfRes: Uint8Array;
  /** Altitude normalisée : < 0 dans l'eau (−1 au plus profond), > 0 sur terre (1 au sommet). */
  elev: Float32Array;
  /** Identifiant de masse terrestre (≥ 0) par tuile, −1 dans l'eau. */
  landmass: Int32Array;
  /** Taille de chaque masse terrestre, indexée par identifiant. */
  landmassSize: number[];
  /** 1 = terre touchant l'eau, 2 = eau touchant la terre, 0 sinon. */
  coast: Uint8Array;
  /** 1 si l'on peut démarrer sur cette tuile (masse terrestre assez grande). */
  spawnable: Uint8Array;
  landTiles: number;
  type: MapType;
}

function makeNoise(rng: RNG) {
  const perm = new Uint8Array(512);
  const p: number[] = [];
  for (let i = 0; i < 256; i++) p.push(i);
  rng.shuffle(p);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const vals = new Float32Array(256);
  for (let i = 0; i < 256; i++) vals[i] = rng.next();
  const lattice = (ix: number, iy: number) => vals[perm[(ix & 255) + perm[iy & 255]]];
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = lattice(ix, iy);
    const b = lattice(ix + 1, iy);
    const c = lattice(ix, iy + 1);
    const d = lattice(ix + 1, iy + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x: number, y: number, oct: number) => {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < oct; o++) {
      sum += noise(x * freq + o * 17.3, y * freq - o * 9.1) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  };
  return { noise, fbm };
}

function quantile(values: Float32Array, q: number): number {
  const sorted = Float32Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

interface Shape {
  /** Fréquence du relief (1 / taille des formes en tuiles). */
  scale: number;
  noise: number;
  blob: number;
  /** Continents : part de la carte sous l'eau. Îles : seuil absolu d'altitude. */
  sea: number;
  deep: number;
}

const SHAPES: Record<MapType, Shape> = {
  continents: { scale: 1 / 70, noise: 0.68, blob: 0.55, sea: 0.49, deep: 0.35 },
  mixed: { scale: 1 / 34, noise: 0.78, blob: 0.59, sea: 0.3, deep: 0.16 },
  archipelago: { scale: 1 / 26, noise: 0.78, blob: 0.59, sea: 0.3, deep: 0.16 },
};

interface Blob {
  x: number;
  y: number;
  r: number;
  /** Hauteur du plateau (1 = île haute, montagneuse). */
  h: number;
}

export function generateMap(w: number, h: number, seed: number, type: MapType = 'continents'): GameMap {
  const rng = new RNG(seed);
  const elevN = makeNoise(rng);
  const moistN = makeNoise(rng);
  const metalN = makeNoise(rng);
  const uraN = makeNoise(rng);
  const shoreN = makeNoise(rng);
  const oilN = makeNoise(rng);
  const shadeN = makeNoise(rng);

  const N = w * h;
  const elev = new Float32Array(N);
  const minDim = Math.min(w, h);

  // Des « blobs » façonnent les terres : quelques grands pour des continents, beaucoup de petits pour des îles.
  const shape = SHAPES[type];
  const islands = type !== 'continents';
  const blobs: Blob[] = [];
  /** Pose des îles séparées par un bras de mer : tirage avec rejet si trop près d'un blob existant. */
  const scatter = (count: number, rMin: number, rMax: number) => {
    let placed = 0;
    for (let tries = 0; tries < count * 40 && placed < count; tries++) {
      // Les grandes îles d'abord, les petites comblent les trous.
      const r = (rMax - (rMax - rMin) * Math.min(1, tries / (count * 12))) * rng.range(0.85, 1) * minDim;
      const x = rng.range(r * 0.75, w - r * 0.75);
      const y = rng.range(r * 0.75, h - r * 0.75);
      let ok = true;
      for (const bl of blobs) {
        const dx = x - bl.x;
        const dy = y - bl.y;
        if (dx * dx + dy * dy < (r + bl.r) ** 2 * 0.98) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      blobs.push({ x, y, r, h: rng.range(0.78, 1) });
      placed++;
    }
  };
  if (type === 'continents') {
    const nb = 3 + rng.int(3);
    for (let i = 0; i < nb; i++) {
      blobs.push({ x: rng.range(0.2, 0.8) * w, y: rng.range(0.2, 0.8) * h, r: rng.range(0.28, 0.45) * minDim, h: 1 });
    }
  } else if (type === 'mixed') {
    // Un continent central fait de quelques blobs qui se chevauchent, puis des îles autour.
    const cx = rng.range(0.42, 0.58) * w;
    const cy = rng.range(0.42, 0.58) * h;
    const nb = 3 + rng.int(2);
    for (let i = 0; i < nb; i++) {
      blobs.push({
        x: cx + rng.range(-0.13, 0.13) * w,
        y: cy + rng.range(-0.13, 0.13) * h,
        r: rng.range(0.32, 0.44) * minDim,
        h: rng.range(0.85, 1),
      });
    }
    scatter(Math.round(N / 5200) + rng.int(4), 0.1, 0.2);
  } else {
    scatter(Math.round(N / 3900) + rng.int(4), 0.105, 0.205);
  }

  const scale = shape.scale;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = elevN.fbm(x * scale, y * scale, 6);
      // Déformer ensemble les deux rives des détroits pour former des criques sans recoller les îles.
      const u = x * 9 / minDim, v = y * 9 / minDim;
      const coastX = islands ? x + (shoreN.fbm(u, v, 3) - 0.5) * minDim * 0.105 : x;
      const coastY = islands ? y + (shoreN.fbm(u + 13, v - 19, 3) - 0.5) * minDim * 0.105 : y;
      let b = 0;
      for (const bl of blobs) {
        const dx = coastX - bl.x;
        const dy = coastY - bl.y;
        const d = 1 - Math.sqrt(dx * dx + dy * dy) / bl.r;
        if (d <= 0) continue;
        if (islands) {
          // Profil en plateau : le bruit dessine la côte et le relief intérieur.
          const t = Math.min(1, d * 1.63);
          b = Math.max(b, bl.h * t * t * (3 - 2 * t));
        } else {
          b = Math.max(b, d);
        }
      }
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      const edge = Math.pow(Math.max(Math.abs(nx), Math.abs(ny)), 4);
      elev[y * w + x] = (islands ? e - 0.5 : e) * shape.noise + b * shape.blob - edge * (islands ? 0.43 : 0.6);
    }
  }

  const sea = islands ? shape.sea : quantile(elev, shape.sea);
  const deep = islands ? shape.deep : quantile(elev, shape.deep);
  let maxE = -Infinity;
  let minE = Infinity;
  for (let i = 0; i < N; i++) {
    if (elev[i] > maxE) maxE = elev[i];
    if (elev[i] < minE) minE = elev[i];
  }

  const terrain = new Uint8Array(N);
  const shade = new Float32Array(N);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const e = elev[i];
      shade[i] = 0.88 + shadeN.fbm(x / 6, y / 6, 3) * 0.24;
      if (e < deep) {
        terrain[i] = Terrain.DeepWater;
        continue;
      }
      if (e < sea) {
        terrain[i] = Terrain.Water;
        continue;
      }
      const hr = (e - sea) / (maxE - sea);
      const m = moistN.fbm(x / 60, y / 60, 4);
      if (hr > 0.7) terrain[i] = Terrain.Mountains;
      else if (hr > 0.5) terrain[i] = Terrain.Hills;
      else if (m < 0.4) terrain[i] = Terrain.Desert;
      else if (m > 0.56) terrain[i] = Terrain.Forest;
      else terrain[i] = Terrain.Plains;
      shade[i] *= 0.92 + hr * 0.2;
    }
  }

  // Altitude normalisée pour le rendu. Le calcul des côtes reste réutilisable en partie.
  for (let i = 0; i < N; i++) {
    elev[i] = terrain[i] >= Terrain.Plains
      ? Math.max(0.001, (elev[i] - sea) / (maxE - sea))
      : Math.min(-0.001, (elev[i] - sea) / (sea - minE));
  }

  // Ressources : seuils par quantiles sur les terres.
  const landIdx: number[] = [];
  for (let i = 0; i < N; i++) if (terrain[i] >= Terrain.Plains) landIdx.push(i);
  const mVals = new Float32Array(landIdx.length);
  const uVals = new Float32Array(landIdx.length);
  const oVals = new Float32Array(landIdx.length);
  landIdx.forEach((i, k) => {
    const x = i % w;
    const y = (i / w) | 0;
    const t = terrain[i];
    const rugged = t === Terrain.Hills || t === Terrain.Mountains;
    mVals[k] = metalN.fbm(x / 9, y / 9, 3) + (rugged ? 0.08 : 0);
    uVals[k] = uraN.fbm(x / 8, y / 8, 3) + (t === Terrain.Desert || t === Terrain.Mountains ? 0.07 : 0);
    // Pétrole : bassins des déserts et des plaines, jamais en montagne.
    oVals[k] = oilN.fbm(x / 11, y / 11, 3) + (t === Terrain.Desert ? 0.1 : t === Terrain.Plains ? 0.03 : t === Terrain.Mountains ? -0.3 : 0);
  });
  const mT = quantile(mVals, 0.955);
  const uT = quantile(uVals, 0.985);
  const oT = quantile(oVals, 0.982);
  const surfRes = new Uint8Array(N);
  landIdx.forEach((i, k) => {
    if (uVals[k] > uT) surfRes[i] = Res.Uranium;
    else if (mVals[k] > mT) surfRes[i] = Res.Metal;
    else if (oVals[k] > oT) surfRes[i] = Res.Oil;
  });

  return { w, h, terrain, shade, surfRes, elev, ...landRegions(w, h, terrain), type };
}

export function landRegions(w: number, h: number, terrain: Uint8Array) {
  const N = w * h;
  // Composantes connexes : chaque masse terrestre reçoit un identifiant.
  const comp = new Int32Array(N).fill(-1);
  const sizes: number[] = [];
  const stack: number[] = [];
  for (let i = 0; i < N; i++) {
    if (terrain[i] < Terrain.Plains || comp[i] >= 0) continue;
    const id = sizes.length;
    let size = 0;
    comp[i] = id;
    stack.push(i);
    while (stack.length) {
      const t = stack.pop()!;
      size++;
      const tx = t % w;
      const ty = (t / w) | 0;
      const nbs = [tx > 0 ? t - 1 : -1, tx < w - 1 ? t + 1 : -1, ty > 0 ? t - w : -1, ty < h - 1 ? t + w : -1];
      for (const n of nbs) {
        if (n >= 0 && comp[n] < 0 && terrain[n] >= Terrain.Plains) {
          comp[n] = id;
          stack.push(n);
        }
      }
    }
    sizes.push(size);
  }
  let best = 0;
  for (let c = 1; c < sizes.length; c++) if (sizes[c] > sizes[best]) best = c;
  // On démarre sur toute masse assez grande (à défaut, sur la plus grande).
  const spawnable = new Uint8Array(N);
  const coast = new Uint8Array(N);
  let landTiles = 0;
  for (let i = 0; i < N; i++) {
    const land = terrain[i] >= Terrain.Plains;
    if (land) {
      landTiles++;
      if (comp[i] === best || sizes[comp[i]] >= SPAWN_MIN_LANDMASS) spawnable[i] = 1;
    }
    const x = i % w;
    const y = (i / w) | 0;
    const other = (n: number) => terrain[n] >= Terrain.Plains !== land;
    if ((x > 0 && other(i - 1)) || (x < w - 1 && other(i + 1)) || (y > 0 && other(i - w)) || (y < h - 1 && other(i + w))) {
      coast[i] = land ? 1 : 2;
    }
  }
  return { landmass: comp, landmassSize: sizes, coast, spawnable, landTiles };
}
