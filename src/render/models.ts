/**
 * Maquettes Blender des bâtiments et modèles procéduraux des unités mobiles.
 * Chaque modèle est une liste de pièces ; une pièce est une géométrie fusionnée aux couleurs de sommets.
 * Les pièces « team » sont teintées par la couleur de la nation (couleur d'instance).
 * Repère local : 1 unité = 1 tuile, Y vers le haut, +Z = avant (vers la mer pour le port, vers la proue pour les navires).
 */
import * as THREE from 'three';
import { BUILDING_TYPES } from '../game/constants';
import type { BuildingType, NukeType } from '../game/constants';
import buildings from './assets/buildings.json' with { type: 'json' };

export interface PartDef {
  tier?: number;
  name: string;
  geo: THREE.BufferGeometry;
  /** Teintée par la couleur de la nation. */
  team: boolean;
  /** Point d'articulation dans le repère du modèle (les pièces animées tournent autour). */
  pivot: [number, number, number];
}

export interface ModelDef {
  parts: PartDef[];
  /** Taille de référence (tuiles) : sert à l'échelle de lisibilité. */
  size: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _v = new THREE.Vector3();
const _nm = new THREE.Matrix3();
const _c = new THREE.Color();

type Rot = [number, number, number];

/** Constructeur de géométries fusionnées (positions, normales, couleurs de sommets). */
export class GB {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];

  add(g: THREE.BufferGeometry, px: number, py: number, pz: number, color: number, rot?: Rot, scale?: [number, number, number]): this {
    _e.set(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0, 'YXZ');
    _q.setFromEuler(_e);
    if (scale) _s.set(scale[0], scale[1], scale[2]);
    else _s.set(1, 1, 1);
    _m.compose(_p.set(px, py, pz), _q, _s);
    _nm.getNormalMatrix(_m);
    const ng = g.index ? g.toNonIndexed() : g;
    const pa = ng.getAttribute('position');
    const na = ng.getAttribute('normal');
    _c.setHex(color);
    for (let i = 0; i < pa.count; i++) {
      _v.fromBufferAttribute(pa, i).applyMatrix4(_m);
      // Léger assombrissement vers le bas : fausse occlusion ambiante.
      const k = 0.8 + 0.2 * Math.min(1, Math.max(0, (_v.y + 0.2) / 1.6));
      this.pos.push(_v.x, _v.y, _v.z);
      _v.fromBufferAttribute(na, i).applyMatrix3(_nm).normalize();
      this.nor.push(_v.x, _v.y, _v.z);
      this.col.push(_c.r * k, _c.g * k, _c.b * k);
    }
    if (ng !== g) ng.dispose();
    g.dispose();
    return this;
  }

  /** Boîte posée sur y0 (centre en x, z). */
  box(cx: number, y0: number, cz: number, w: number, h: number, d: number, color: number, rot?: Rot): this {
    return this.add(new THREE.BoxGeometry(w, h, d), cx, y0 + h / 2, cz, color, rot);
  }

  /** Cylindre (ou cône tronqué) posé sur y0. */
  cyl(cx: number, y0: number, cz: number, rt: number, rb: number, h: number, color: number, seg = 10, rot?: Rot): this {
    return this.add(new THREE.CylinderGeometry(rt, rb, h, seg), cx, y0 + h / 2, cz, color, rot);
  }

  /** Cylindre dont l'axe est Z (centré). */
  cylZ(cx: number, cy: number, cz: number, r: number, len: number, color: number, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(r, r, len, seg), cx, cy, cz, color, [Math.PI / 2, 0, 0]);
  }

  /** Cylindre dont l'axe est X (centré). */
  cylX(cx: number, cy: number, cz: number, r: number, len: number, color: number, seg = 10): this {
    return this.add(new THREE.CylinderGeometry(r, r, len, seg), cx, cy, cz, color, [0, 0, Math.PI / 2]);
  }

  sphere(cx: number, cy: number, cz: number, r: number, color: number, sx = 1, sy = 1, sz = 1, seg = 8): this {
    return this.add(new THREE.SphereGeometry(r, seg, Math.max(3, seg >> 1)), cx, cy, cz, color, undefined, [sx, sy, sz]);
  }

  /** Coque : contour (x, z) extrudé de y0 à y1. */
  hull(outline: [number, number][], y0: number, y1: number, color: number): this {
    const sh = new THREE.Shape();
    outline.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: y1 - y0, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    return this.add(g, 0, y0, 0, color);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const part = (name: string, gb: GB, team = false, pivot: [number, number, number] = [0, 0, 0]): PartDef => ({ name, geo: gb.build(), team, pivot });

const DARK = 0x3a3f45;
const STEEL = 0x6c747c;
const YELLOW = 0xffc83a;

// Export de art/NukeStrat.blend. Les positions locales sont en millièmes de case,
// suivies d’une couleur sRGB avec les ombres de contact précalculées dans Blender.
function unpackPart(data: typeof buildings.city.parts[number], terrain: boolean): PartDef {
  const { name, pivot, vertices, indices } = data;
  const pos = new Float32Array(vertices.length / 4 * 3);
  const col = new Float32Array(pos.length);
  for (let i = 0, j = 0; i < vertices.length; i += 4, j += 3) {
    pos[j] = vertices[i] / 1000;
    const h = vertices[i + 1] / 1000;
    pos[j + 1] = terrain && name === 'body' && h < 0 ? -1.6 : h;
    pos[j + 2] = vertices[i + 2] / 1000;
    _c.setHex(vertices[i + 3]).toArray(col, j);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(new THREE.Uint16BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return {
    name, geo, team: name === 'team' || name === 'turretTeam',
    tier: name.startsWith('level') ? Number(name.slice(5)) : undefined,
    pivot: [pivot[0], pivot[1], pivot[2]],
  };
}

export function buildStructureModels(terrain = true): Record<BuildingType, ModelDef> {
  const models = {} as Record<BuildingType, ModelDef>;
  for (const type of BUILDING_TYPES) {
    const data = buildings[type];
    models[type] = { size: data.size, parts: data.parts.map((p) => unpackPart(p, terrain)) };
  }
  return models;
}

/** Animation commune des pièces civiles. Décale les cycles de chaque bâtiment. */
export function animatePart(name: string, time: number, phase: number, rot: THREE.Euler, offset: THREE.Vector3) {
  const stroke = Math.sin(time * 1.7 + phase) * 0.32;
  switch (name) {
    case 'cart': offset.x = 0.53 * Math.sin(time * 1.2 + phase); break;
    case 'wheel': rot.z = time * 1.4 + phase; break;
    case 'beam': rot.x = stroke; break;
    case 'rod': offset.y = -0.935 * Math.sin(stroke); break;
    case 'crane': case 'hook':
      rot.y = 0.14 + Math.sin(time * 0.45 + phase) * 0.55;
      if (name === 'hook') rot.x = Math.sin(time * 1.35 + phase) * 0.055;
      break;
    case 'radar': rot.y = Math.sin(time * 0.62 + phase) * 0.83; break;
  }
}

/** Échafaudage de chantier (empreinte 2 × 2, hauteur 1,7). */
export function buildScaffold(): THREE.BufferGeometry {
  const b = new GB();
  const h = 1.7;
  const o = 1.0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * o, 0.05, sz * o, 0.07, h, 0.07, YELLOW);
  for (const y of [0.45, 0.95, 1.45]) {
    for (const s of [-1, 1]) {
      b.box(0, y, s * o, 2 * o, 0.05, 0.05, 0xd8b030);
      b.box(s * o, y, 0, 0.05, 0.05, 2 * o, 0xd8b030);
    }
  }
  const dl = Math.hypot(2 * o, 1.0);
  const da = Math.atan2(1.0, 2 * o);
  b.add(new THREE.BoxGeometry(dl, 0.04, 0.04), 0, 0.7, o, 0x2a2e33, [0, 0, da]);
  b.add(new THREE.BoxGeometry(dl, 0.04, 0.04), 0, 1.2, -o, 0x2a2e33, [0, 0, -da]);
  b.add(new THREE.BoxGeometry(0.04, 0.04, dl), o, 0.7, 0, 0x2a2e33, [-da, 0, 0]);
  b.add(new THREE.BoxGeometry(0.04, 0.04, dl), -o, 1.2, 0, 0x2a2e33, [da, 0, 0]);
  b.box(0, 0.5, 0, 1.9, 0.04, 1.9, 0x8a6a40);
  return b.build();
}

// ───────────────────────── navires ─────────────────────────

/** Péniche de débarquement (≈ 1,7 tuile). */
export function buildBoat(): ModelDef {
  const b = new GB(), t = new GB();
  b.hull([[-0.3, -0.8], [0.3, -0.8], [0.34, 0.3], [0.18, 0.78], [0, 0.95], [-0.18, 0.78], [-0.34, 0.3]], -0.14, 0.12, 0x56606a);
  t.hull([[-0.26, -0.74], [0.26, -0.74], [0.29, 0.28], [0.15, 0.7], [0, 0.84], [-0.15, 0.7], [-0.29, 0.28]], 0.12, 0.17, 0xffffff);
  b.box(0, 0.12, 0.95, 0.3, 0.03, 0.18, 0x4b5057, [-0.25, 0, 0]);
  b.box(0, 0.17, -0.55, 0.42, 0.34, 0.34, 0xd7dbde);
  b.box(0, 0.51, -0.55, 0.5, 0.04, 0.4, DARK);
  b.cyl(0.1, 0.55, -0.55, 0.02, 0.02, 0.25, 0xdddddd, 4);
  b.box(0, -0.14, 0, 0.7, 0.05, 1.5, 0x8c2f27);
  t.box(0, 0.55, -0.55, 0.49, 0.045, 0.38, 0xffffff);
  t.box(-0.09, 0.71, -0.55, 0.38, 0.19, 0.045, 0xffffff);
  for (const sign of [-1, 1]) b.box(sign * 0.088, 0.17, 0.48, 0.23, 0.021, 0.068, 0xffffff, [0, sign * 0.77, 0]);
  for (let i = 0; i < 8; i++) {
    const x = ((i % 4) - 1.5) * 0.12;
    const z = -0.05 + Math.floor(i / 4) * 0.16;
    b.box(x, 0.17, z + 0.05, 0.07, 0.1, 0.07, 0x25394b);
  }
  return { parts: [part('body', b), part('team', t, true)], size: 1.8 };
}

/** Silhouette basse avec double chevron et pavillon aux couleurs de la nation. */
export function buildCruiser(): ModelDef {
  const b = new GB(), t = new GB();
  const hull: [number, number][] = [[-0.32,-1.44],[0.32,-1.44],[0.44,-0.6],[0.39,0.65],[0.2,1.26],[0,1.63],[-0.2,1.26],[-0.39,0.65],[-0.44,-0.6]];
  b.hull(hull, -0.15, 0.19, 0x253444);
  t.hull(hull, 0.19, 0.26, 0xffffff);
  b.box(0,0.26,-0.15,0.6,0.25,1.25,0x849dae);
  b.box(0,0.5,0.06,0.53,0.29,0.5,0xe4e9e9);
  b.box(0,0.69,0.06,0.55,0.12,0.54,0x202935);
  t.box(0,0.81,0.06,0.5,0.075,0.53,0xffffff);
  b.cyl(0,0.85,0,0.03,0.04,0.53,0xf6e6c6,6);
  t.box(0.18,1.16,0,0.4,0.23,0.05,0xffffff);
  for (const z of [-1.03,0.72]) b.cyl(0,0.26,z,0.16,0.23,0.16,0xd4e1f3,8);
  for (const sign of [-1,1]) b.box(sign * 0.09,0.275,1.12,0.26,0.03,0.075,0xfffcdf,[0,sign*0.78,0]);
  return { parts: [part('body', b), part('team', t, true)], size: 3.1 };
}

/** Porte-conteneurs (≈ 2,7 tuiles). */
export function buildCargo(): ModelDef {
  const b = new GB(), t = new GB();
  const out: [number, number][] = [[-0.32, -1.3], [0.32, -1.3], [0.38, 0.6], [0.3, 1.0], [0.0, 1.4], [-0.3, 1.0], [-0.38, 0.6]];
  b.hull(out, -0.22, 0.0, 0x8d2f2a);
  t.hull(out.map(([x, z]) => [x * 0.98, z * 0.99] as [number, number]), 0.0, 0.24, 0xffffff);
  b.box(0, 0.24, 0.0, 0.7, 0.03, 2.2, 0x7b6b52);
  b.box(0, 0.24, 1.12, 0.36, 0.1, 0.4, 0x4a5058);
  t.box(0, 0.34, 1.12, 0.35, 0.02, 0.4, 0xffffff);
  // Passerelle à l'arrière.
  b.box(0, 0.24, -1.0, 0.62, 0.5, 0.36, 0xeceff1);
  b.box(0, 0.74, -1.0, 0.68, 0.14, 0.4, 0xeceff1);
  b.box(0, 0.79, -0.82, 0.62, 0.07, 0.04, 0x2a4a68);
  b.cyl(0, 0.88, -1.0, 0.02, 0.02, 0.3, 0xdddddd, 4);
  // Conteneurs.
  const cc = [0x617487, 0xf3e7d0, 0x95a6b0, 0x2b4057];
  let k = 0;
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 3; c++) {
      const z = -0.55 + r * 0.31;
      const n = 1 + ((r * 3 + c * 5) % 3 === 0 ? 1 : 0) + (r > 1 && r < 5 ? 1 : 0);
      for (let l = 0; l < n; l++) {
        const flag = l === n - 1 && (c !== 1 || r % 2 === 0);
        (flag ? t : b).box((c - 1) * 0.215, 0.27 + l * 0.15, z, 0.2, 0.14, 0.28, flag ? 0xffffff : cc[k++ % cc.length]);
      }
    }
  }
  t.cyl(0, 0.88, -1.0, 0.1, 0.12, 0.2, 0xffffff, 8);
  t.box(0.325, 0.02, -0.2, 0.025, 0.14, 2.0, 0xffffff);
  t.box(-0.325, 0.02, -0.2, 0.025, 0.14, 2.0, 0xffffff);
  t.box(0, 0.74 + 0.14, -1.0, 0.7, 0.03, 0.42, 0xffffff);
  return { parts: [part('body', b), part('team', t, true)], size: 2.8 };
}

// ───────────────────────── missiles ─────────────────────────

// Silhouettes de jeu sur +Z. Un fuseau ivoire et ambre, une capsule sombre à deux
// anneaux violets et un éclat cristallin pour la défense.
export function buildMissile(type: NukeType | 'response'): ModelDef {
  const b = new GB(), team = new GB();
  const heavy = type === 'strategic', guard = type === 'response';
  const size = guard ? 1.26 : heavy ? 2.4 : 1.8;
  const r = guard ? 0.107 : heavy ? 0.239 : 0.157;
  const accent = guard ? 0x28efff : heavy ? 0xd057ff : 0xff8125;
  const dark = 0x162336, white = 0xfff9ea;
  const section = (start: number, end: number, a: number, c: number, color: number, mesh = b) =>
    mesh.add(new THREE.CylinderGeometry(r * c, r * a, size * (end - start), 10),
      0, 0, size * (start + end - 1) / 2, color, [Math.PI / 2, 0, 0]);
  section(0, 0.08, 0.76, 1.03, dark);
  section(0.08, 0.15, 1.03, 1.1, accent);
  section(0.15, 0.54, 1.1, 1, heavy ? dark : white);
  section(0.54, 0.65, 1.02, 1.02, 0xffffff, team);
  section(0.65, 0.72, 1.02, 1, guard ? white : dark);
  section(0.72, 0.86, 1, heavy ? 0.92 : 0.53, accent);
  section(0.86, 1, heavy ? 0.92 : 0.53, 0.04, guard || heavy ? white : dark);
  if (heavy) {
    for (const z of [0.26, 0.39]) {
      section(z, z + 0.065, 1.18, 1.18, white);
      section(z + 0.015, z + 0.05, 1.21, 1.21, accent);
    }
  }
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2 + Math.PI / 4;
    b.add(new THREE.OctahedronGeometry(1), Math.cos(a) * r * 1.32, Math.sin(a) * r * 1.32, -size * 0.31,
      guard ? 0x54faff : heavy ? 0x9775ff : dark, [0, 0, a], [r * (guard ? 1.58 : 0.96), r * 0.26, size * 0.19]);
  }
  return { parts: [part('body', b), part('team', team, true)], size };
}

/** Grue de chantier. Le fût est fixe et la flèche pivote indépendamment du câble de levage. */
export function siteCrane() {
  const mast = new GB();
  for (const x of [-0.08, 0.08]) for (const z of [-0.08, 0.08]) mast.box(x, 0, z, 0.035, 3.48, 0.035, YELLOW);
  for (let i = 0; i < 13; i++) {
    mast.box(0, i * 0.265, 0, 0.21, 0.03, 0.21, STEEL);
    mast.box(0, i * 0.265, 0.08, 0.027, 0.31, 0.027, YELLOW, [0, 0, i % 2 ? 0.55 : -0.55]);
  }
  const arm = new GB();
  arm.box(0, 0, 0.64, 0.145, 0.1, 2.8, YELLOW);
  arm.box(0, -0.16, -0.62, 0.24, 0.22, 0.32, DARK);
  arm.box(0, 0.11, 0, 0.21, 0.23, 0.24, 0x34678a);
  arm.box(0, 0.34, 0, 0.23, 0.025, 0.26, YELLOW);
  const hoist = new GB();
  hoist.cyl(0, -1, 0, 0.014, 0.014, 1, DARK, 5);
  hoist.box(0, -1.05, 0, 0.13, 0.07, 0.12, YELLOW);
  return [mast.build(), arm.build(), hoist.build()];
}
