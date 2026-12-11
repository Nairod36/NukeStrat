import { RNG } from './rng';
import { Res, Terrain } from './constants';

export interface GameMap {
  w: number;
  h: number;
  terrain: Uint8Array;
  /** Variation de teinte par tuile (texture). */
  shade: Float32Array;
  /** Gisements de surface. */
  surfRes: Uint8Array;
  /** Filons profonds (visibles en vue souterraine). */
  deepRes: Uint8Array;
  /** 1 si la tuile appartient au plus grand continent. */
  mainland: Uint8Array;
  landTiles: number;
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

export function generateMap(w: number, h: number, seed: number): GameMap {
  const rng = new RNG(seed);
  const elevN = makeNoise(rng);
  const moistN = makeNoise(rng);
  const metalN = makeNoise(rng);
  const uraN = makeNoise(rng);
  const deepN = makeNoise(rng);
  const deepUN = makeNoise(rng);
  const shadeN = makeNoise(rng);

  const N = w * h;
  const elev = new Float32Array(N);
  const minDim = Math.min(w, h);

  // Quelques « blobs » continentaux pour façonner les terres.
  const blobs: { x: number; y: number; r: number }[] = [];
  const nb = 3 + rng.int(3);
  for (let i = 0; i < nb; i++) {
    blobs.push({
      x: rng.range(0.2, 0.8) * w,
      y: rng.range(0.2, 0.8) * h,
      r: rng.range(0.28, 0.45) * minDim,
    });
  }

  const scale = 1 / 70;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = elevN.fbm(x * scale, y * scale, 6);
      let b = 0;
      for (const bl of blobs) {
        const dx = x - bl.x;
        const dy = y - bl.y;
        const d = Math.sqrt(dx * dx + dy * dy) / bl.r;
        b = Math.max(b, 1 - d);
      }
      const nx = (x / w) * 2 - 1;
      const ny = (y / h) * 2 - 1;
      const edge = Math.pow(Math.max(Math.abs(nx), Math.abs(ny)), 4);
      elev[y * w + x] = e * 0.75 + Math.max(0, b) * 0.55 - edge * 0.6;
    }
  }

  const sea = quantile(elev, 0.44);
  const deep = quantile(elev, 0.3);
  let maxE = -Infinity;
  for (let i = 0; i < N; i++) if (elev[i] > maxE) maxE = elev[i];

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

  // Composantes connexes : on repère le plus grand continent.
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
  const mainland = new Uint8Array(N);
  let landTiles = 0;
  for (let i = 0; i < N; i++) {
    if (terrain[i] >= Terrain.Plains) {
      landTiles++;
      if (comp[i] === best) mainland[i] = 1;
    }
  }

  // Ressources : seuils par quantiles sur les terres.
  const landIdx: number[] = [];
  for (let i = 0; i < N; i++) if (terrain[i] >= Terrain.Plains) landIdx.push(i);
  const mVals = new Float32Array(landIdx.length);
  const uVals = new Float32Array(landIdx.length);
  const dmVals = new Float32Array(landIdx.length);
  const duVals = new Float32Array(landIdx.length);
  landIdx.forEach((i, k) => {
    const x = i % w;
    const y = (i / w) | 0;
    const t = terrain[i];
    const rugged = t === Terrain.Hills || t === Terrain.Mountains;
    mVals[k] = metalN.fbm(x / 9, y / 9, 3) + (rugged ? 0.08 : 0);
    uVals[k] = uraN.fbm(x / 8, y / 8, 3) + (t === Terrain.Desert || t === Terrain.Mountains ? 0.07 : 0);
    dmVals[k] = deepN.fbm(x / 14, y / 14, 3);
    duVals[k] = deepUN.fbm(x / 12, y / 12, 3);
  });
  const mT = quantile(mVals, 0.955);
  const uT = quantile(uVals, 0.985);
  const dmT = quantile(dmVals, 0.92);
  const duT = quantile(duVals, 0.96);
  const surfRes = new Uint8Array(N);
  const deepRes = new Uint8Array(N);
  landIdx.forEach((i, k) => {
    if (uVals[k] > uT) surfRes[i] = Res.Uranium;
    else if (mVals[k] > mT) surfRes[i] = Res.Metal;
    if (duVals[k] > duT) deepRes[i] = Res.Uranium;
    else if (dmVals[k] > dmT) deepRes[i] = Res.Metal;
  });

  return { w, h, terrain, shade, surfRes, deepRes, mainland, landTiles };
}
