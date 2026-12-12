/**
 * Modèles 3D procéduraux (low-poly) des bâtiments, navires, cargos et missiles.
 * Chaque modèle est une liste de pièces ; une pièce est une géométrie fusionnée aux couleurs de sommets.
 * Les pièces « team » sont teintées par la couleur de la nation (couleur d'instance).
 * Repère local : 1 unité = 1 tuile, Y vers le haut, +Z = avant (vers la mer pour le port, vers la proue pour les navires).
 */
import * as THREE from 'three';
import type { BuildingType, NukeType } from '../game/constants';

export interface PartDef {
  tier?: 2 | 3;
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

// Palette de matières.
const CONC = 0xb9bcc0;
const CONC_D = 0x8a8f95;
const DARK = 0x3a3f45;
const STEEL = 0x6c747c;
const EARTH = 0x6e5a44;
const YELLOW = 0xffc83a;
const SAND = 0xc9b27c;
const STONE = 0x9a948a;

/** Mât + fanion aux couleurs de la nation (lisible de loin). */
function flag(b: GB, t: GB, x: number, z: number, y0: number, h: number, w = 0.6): void {
  b.cyl(x, y0, z, 0.025, 0.03, h, 0xdddddd, 4);
  t.box(x + w / 2, y0 + h - 0.32, z, w, 0.3, 0.03, 0xffffff);
}

// ───────────────────────── bâtiments ─────────────────────────

function city(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.3, 1.7, 2.3, 0x4a4e54);
  b.box(0, 0.1, 0, 2.2, 0.04, 2.2, 0x5a5f66);
  const t = new GB();
  const glass = 0x245572;
  const towers: [number, number, number, number, number, number][] = [
    [-0.62, -0.52, 0.6, 0.6, 1.4, 0xd7d2c6],
    [0.12, -0.62, 0.5, 0.5, 0.95, 0xc2c7cc],
    [0.7, -0.4, 0.46, 0.56, 0.65, 0xcab99c],
    [-0.68, 0.38, 0.5, 0.5, 0.8, 0xc6bfb2],
    [0.02, 0.18, 0.72, 0.7, 1.95, 0xe3e1da],
    [0.72, 0.55, 0.5, 0.5, 0.55, 0xb8bcc2],
    [-0.15, 0.85, 0.4, 0.34, 0.4, 0xcdc4b0],
  ];
  towers.forEach(([x, z, w, d, h, c], i) => {
    b.box(x, 0.1, z, w, h, d, c);
    // Façades vitrées, meneaux et terrasses techniques.
    for (const sign of [-1, 1]) {
      for (let j = -1; j <= 1; j++) {
        b.box(x + j * w * 0.32, 0.11, z + sign * (d / 2 + 0.014), 0.022, h, 0.02, 0xd3dedb);
        b.box(x + sign * (w / 2 + 0.014), 0.11, z + j * d * 0.32, 0.02, h, 0.022, 0xd3dedb);
      }
    }
    b.box(x, h + 0.14, z, w * 0.55, 0.10, d * 0.55, 0x445667);
    for (let y = 0.3; y < h - 0.1; y += 0.28) b.box(x, 0.1 + y, z, w + 0.025, 0.18, d + 0.025, glass);
    if (i === 0 || i === 4 || i === 2) t.box(x, 0.1 + h, z, w + 0.05, 0.07, d + 0.05, 0xffffff);
    else b.box(x, 0.1 + h, z, w + 0.04, 0.05, d + 0.04, DARK);
  });
  b.cyl(0.02, 2.05, 0.18, 0.015, 0.02, 0.55, 0xdddddd, 5);
  b.sphere(0.02, 2.62, 0.18, 0.04, 0xff4040, 1, 1, 1, 4);
  flag(b, t, 1.0, 1.0, 0.1, 2.6, 0.7);
  return { parts: [part('body', b), part('team', t, true)], size: 2.3 };
}

function mine(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.3, 1.7, 2.3, EARTH);
  b.box(0, 0.1, 0, 2.2, 0.04, 2.2, 0x574736);
  // Chevalement : deux A-frames.
  const lean = Math.atan2(0.5, 1.5);
  const L = Math.hypot(0.5, 1.5);
  for (const z of [-0.2, 0.2]) {
    for (const sx of [-1, 1]) b.add(new THREE.BoxGeometry(0.09, L, 0.09), -0.0 + sx * 0.25 - 0, 0.1 + 0.75, z, 0xd9a21c, [0, 0, sx * lean]);
    b.box(0, 1.55, z, 0.12, 0.1, 0.12, DARK);
  }
  // Barres transversales.
  for (const y of [0.5, 0.95]) b.box(0, y, 0, 0.9 - y * 0.5, 0.05, 0.4, 0xb98616);
  b.cylZ(0, 1.5, 0, 0.04, 0.5, STEEL, 6);
  // Hangar.
  b.box(-0.55, 0.1, -0.65, 1.0, 0.6, 0.8, 0xb7a68a);
  b.box(-0.55, 0.7, -0.65, 1.08, 0.06, 0.88, DARK);
  // Tas de minerai et chariot.
  b.add(new THREE.ConeGeometry(0.5, 0.55, 7), 0.65, 0.375, 0.5, 0x4b4742);
  for (let i = 0; i < 6; i++) b.sphere(0.65 + Math.cos(i * 1.7) * 0.22, 0.2 + (i % 3) * 0.1, 0.5 + Math.sin(i * 1.7) * 0.22, 0.06, i % 2 ? 0x7fb4d8 : 0xd6b36a, 1, 1, 1, 4);
  const cart = new GB();
  cart.box(0, 0, 0, 0.45, 0.2, 0.3, 0x7b7f84);
  cart.box(0, 0.2, 0, 0.4, 0.04, 0.26, 0x3a2f22);
  b.box(0, 0.11, 0.85, 1.6, 0.02, 0.05, 0x2d2d2d);
  b.box(0, 0.11, 0.6, 1.6, 0.02, 0.05, 0x2d2d2d);
  const t = new GB();
  t.box(-0.55, 0.76, -0.65, 1.1, 0.05, 0.9, 0xffffff);
  const w = new GB();
  w.cylZ(0, 0, 0, 0.3, 0.06, 0x2f343a, 12);
  for (let k = 0; k < 3; k++) w.add(new THREE.BoxGeometry(0.58, 0.04, 0.04), 0, 0, 0, 0xc9ced3, [0, 0, (k * Math.PI) / 3]);
  flag(b, t, 0.95, -0.95, 0.1, 1.5);
  return { parts: [part('body', b), part('team', t, true), part('cart', cart, false, [0, 0.14, 0.72]), part('wheel', w, false, [0, 1.5, 0.0])], size: 2.3 };
}

function oilwell(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.0, 1.7, 2.3, 0x4d4136);
  b.box(0, 0.1, 0, 1.9, 0.04, 2.2, 0x3a3128);
  b.box(0, 0.12, 0.0, 1.0, 0.14, 1.6, CONC);
  // Mare d'huile.
  b.add(new THREE.CylinderGeometry(0.42, 0.42, 0.01, 14), 0.5, 0.15, 0.9, 0x0d0d10, undefined, [1.2, 1, 0.8]);
  // Chevalet : deux jambes inclinées dans le plan YZ.
  const lean = Math.atan2(0.35, 0.8);
  const L = Math.hypot(0.35, 0.8);
  for (const sx of [-0.14, 0.14]) {
    b.add(new THREE.BoxGeometry(0.07, L, 0.07), sx, 0.26 + 0.4, 0.0 + 0.175, 0xd24b2a, [-lean, 0, 0]);
    b.add(new THREE.BoxGeometry(0.07, L, 0.07), sx, 0.26 + 0.4, 0.0 - 0.175, 0xd24b2a, [lean, 0, 0]);
  }
  b.box(0, 1.0, 0, 0.4, 0.06, 0.12, DARK);
  // Moteur et bielle.
  b.box(0, 0.26, -0.7, 0.4, 0.3, 0.45, 0x586069);
  b.cylX(0, 0.45, -0.45, 0.26, 0.06, DARK, 10);
  b.box(0, 0.26, -0.45, 0.04, 0.55, 0.06, STEEL, [0.0, 0, 0]);
  // Tête de puits.
  b.cyl(0, 0.26, 0.85, 0.05, 0.06, 0.3, STEEL, 6);
  const rod = new GB().cyl(0, -0.75, 0, 0.018, 0.018, 0.75, 0xe7f4ff, 6);
  // Cuve de stockage.
  b.cyl(0.62, 0.14, -0.6, 0.3, 0.3, 0.55, 0x6b6f75, 12);
  b.cyl(0.62, 0.69, -0.6, 0.05, 0.3, 0.1, 0x5a5e64, 12);
  const t = new GB();
  t.cyl(0.62, 0.4, -0.6, 0.315, 0.315, 0.14, 0xffffff, 12);
  t.box(0, 0.26, -0.7, 0.42, 0.06, 0.47, 0xffffff);
  // Balancier : pivot au sommet du chevalet.
  const m = new GB();
  m.box(0, -0.06, -0.05, 0.1, 0.12, 1.8, 0xe8e0c8);
  m.box(0, -0.24, -0.78, 0.16, 0.32, 0.3, 0x2a2e33);
  // Tête de cheval : arc de cylindre.
  m.add(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 10, 1, false, 0, Math.PI / 2), 0, -0.2, 0.86, 0xe8e0c8, [0, 0, Math.PI / 2], [1, 1, 1]);
  flag(b, t, -0.85, 0.9, 0.1, 1.5);
  t.box(0.0, 0.1, 1.05, 1.9, 0.05, 0.12, 0xffffff);
  return { parts: [part('body', b), part('team', t, true), part('rod', rod, false, [0, 1.07, 0.85]), part('beam', m, false, [0, 1.07, 0])], size: 2.2 };
}

function port(): ModelDef {
  const b = new GB();
  // Quai en saillie vers la mer (+Z), fond sous l'eau.
  b.box(0, -1.5, 0.4, 2.2, 1.65, 3.2, 0x7d7f80);
  b.box(0, 0.12, 0.4, 2.1, 0.06, 3.1, CONC);
  b.box(0, 0.14, 0.4, 0.04, 0.02, 3.0, 0xe6e0b0);
  // Bollards et défenses.
  for (const z of [0.5, 1.1, 1.7]) {
    b.cyl(-1.0, 0.18, z, 0.05, 0.05, 0.1, DARK, 6);
    b.cyl(1.0, 0.18, z, 0.05, 0.05, 0.1, DARK, 6);
  }
  // Entrepôt.
  b.box(0.0, 0.18, -0.85, 1.4, 0.6, 0.7, 0xd8d6cf);
  b.box(0.0, 0.18, -0.49, 0.5, 0.35, 0.03, 0x54585e);
  // Conteneurs empilés.
  const cc = [0xc0392b, 0x2c6fb5, 0xe08a1e, 0x2e8b57, 0xc0392b, 0x8e8e93, 0x2c6fb5];
  let k = 0;
  for (const [x, z, n] of [[0.55, 0.1, 2], [0.55, 0.62, 3], [0.55, 1.14, 1], [0.0, 0.62, 2]] as [number, number, number][])
    for (let l = 0; l < n; l++) b.box(x, 0.18 + l * 0.17, z, 0.42, 0.16, 0.46, cc[k++ % cc.length]);
  // Pied de grue.
  b.box(-0.65, 0.18, 1.0, 0.34, 0.08, 0.34, 0x3d4247);
  b.box(-0.65, 0.26, 1.0, 0.1, 0.9, 0.1, 0xe9e9e9);
  b.box(-0.65, 0.24, 1.0, 0.28, 0.04, 0.28, YELLOW);
  const t = new GB();
  t.box(0.0, 0.78, -0.85, 1.5, 0.07, 0.8, 0xffffff);
  t.box(-0.35, 0.18, 0.1, 0.42, 0.16, 0.46, 0xffffff);
  const c = new GB();
  // Flèche, contrepoids et câble (pivot en haut du pied de grue).
  c.box(0, 0, 0.55, 0.1, 0.1, 1.5, YELLOW);
  c.box(0, 0.02, -0.4, 0.2, 0.2, 0.3, 0x3d4247);
  c.box(0, 0.12, 0, 0.14, 0.2, 0.14, YELLOW);
  const hook = new GB();
  hook.cyl(0, -0.48, 1.2, 0.012, 0.012, 0.48, DARK, 5);
  hook.box(0, -0.54, 1.2, 0.14, 0.07, 0.12, YELLOW);
  flag(b, t, 0.9, -0.95, 0.18, 1.8);
  return { parts: [part('body', b), part('team', t, true), part('hook', hook, false, [-0.65, 1.16, 1.0]), part('crane', c, false, [-0.65, 1.16, 1.0])], size: 2.4 };
}

function bastion(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.5, 1.7, 2.5, 0x5a5a52);
  const W = 2.2;
  const wt = 0.22;
  const wh = 0.55;
  b.box(0, 0.1, -W / 2 + wt / 2, W, wh, wt, STONE);
  b.box(0, 0.1, W / 2 - wt / 2, W, wh, wt, STONE);
  b.box(-W / 2 + wt / 2, 0.1, 0, wt, wh, W - 2 * wt, STONE);
  b.box(W / 2 - wt / 2, 0.1, 0, wt, wh, W - 2 * wt, STONE);
  // Créneaux.
  for (let i = -3; i <= 3; i += 1) {
    const x = i * 0.3;
    b.box(x, 0.1 + wh, -W / 2 + 0.05, 0.16, 0.1, 0.1, STONE);
    b.box(x, 0.1 + wh, W / 2 - 0.05, 0.16, 0.1, 0.1, STONE);
    b.box(-W / 2 + 0.05, 0.1 + wh, x, 0.1, 0.1, 0.16, STONE);
    b.box(W / 2 - 0.05, 0.1 + wh, x, 0.1, 0.1, 0.16, STONE);
  }
  // Porte.
  b.box(0, 0.1, W / 2 - 0.04, 0.42, 0.42, 0.1, 0x4a3524);
  // Tours d'angle.
  const t = new GB();
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * (W / 2);
      const z = sz * (W / 2);
      b.cyl(x, 0.1, z, 0.3, 0.34, 1.0, 0xa59f94, 8);
      b.cyl(x, 1.1, z, 0.38, 0.3, 0.12, 0x8d877d, 8);
      t.add(new THREE.ConeGeometry(0.36, 0.5, 8), x, 1.41, z, 0xffffff);
    }
  // Donjon et bannière.
  b.box(0, 0.1, 0, 0.9, 1.15, 0.9, 0xaaa398);
  b.box(0, 1.25, 0, 1.0, 0.1, 1.0, 0x8d877d);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.box(sx * 0.42, 1.35, sz * 0.42, 0.14, 0.12, 0.14, 0x8d877d);
  b.box(0, 0.45, 0.46, 0.18, 0.28, 0.04, 0x2e2418);
  b.cyl(0, 1.35, 0, 0.02, 0.02, 0.8, 0xdddddd, 4);
  t.box(0.2, 1.95, 0, 0.4, 0.22, 0.03, 0xffffff);
  return { parts: [part('body', b), part('team', t, true)], size: 2.5 };
}

function battery(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.0, 1.7, 2.0, 0x62635b);
  b.box(0, 0.1, 0, 1.7, 0.3, 1.7, CONC_D);
  b.cyl(0, 0.4, 0, 0.62, 0.7, 0.1, CONC, 12);
  // Sacs de sable.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.box(Math.cos(a) * 0.95, 0.1, Math.sin(a) * 0.95, 0.24, 0.14, 0.24, SAND, [0, -a, 0]);
  }
  // Soute de munitions.
  b.box(-0.6, 0.4, -0.6, 0.45, 0.2, 0.4, DARK);
  b.box(0.6, 0.4, -0.6, 0.3, 0.14, 0.3, 0x4d5b3a);
  
  const fl = new GB();
  flag(b, fl, -0.85, 0.85, 0.1, 1.6);
  const tu = new GB();
  tu.box(0, 0, 0, 0.8, 0.32, 0.9, 0x7a8269);
  tu.add(new THREE.BoxGeometry(0.7, 0.14, 0.5), 0, 0.2, 0.02, 0x6c7460, [0.18, 0, 0]);
  tu.box(0.0, 0.12, -0.5, 0.5, 0.2, 0.2, 0x6c7460);
  const t = new GB();
  t.box(0, 0.31, -0.1, 0.74, 0.04, 0.28, 0xffffff);
  const ba = new GB();
  ba.cylZ(0, 0.06, 0.6, 0.075, 1.2, 0x2f3338, 8);
  ba.cylZ(0, 0.06, 1.25, 0.1, 0.16, 0x23262a, 8);
  ba.box(0, 0.0, 0.0, 0.2, 0.2, 0.3, 0x4a4f55);
  // Le canon est un peu relevé : on le met dans un parent incliné via la géométrie.
  const tilt = new THREE.BufferGeometry();
  const bg = ba.build();
  bg.rotateX(-0.2);
  tilt.copy(bg);
  bg.dispose();
  return {
    parts: [
      part('body', b),
      part('team', fl, true),
      { name: 'turret', geo: tu.build(), team: false, pivot: [0, 0.5, 0] },
      { name: 'turretTeam', geo: t.build(), team: true, pivot: [0, 0.5, 0] },
      { name: 'barrel', geo: tilt, team: false, pivot: [0, 0.62, 0.0] },
    ],
    size: 2.0,
  };
}

function amd(): ModelDef {
  const b = new GB();
  b.box(0, -1.6, 0, 2.3, 1.7, 2.3, 0x4d5055);
  b.cyl(0, 0.1, 0, 1.0, 1.05, 0.12, 0x6b7077, 12);
  // Bloc de commandement.
  b.box(-0.3, 0.22, -0.15, 0.8, 0.55, 0.8, 0xdfe2e5);
  b.box(-0.3, 0.77, -0.15, 0.86, 0.05, 0.86, DARK);
  b.box(-0.3, 0.38, 0.26, 0.4, 0.2, 0.03, 0x4f7fa0);
  // Mât du radar.
  b.cyl(-0.3, 0.82, -0.15, 0.04, 0.07, 0.35, 0xc9ced3, 6);
  // Lanceur : trois tubes inclinés sur un affût.
  b.box(0.65, 0.22, 0.2, 0.6, 0.16, 0.9, 0x555b62);
  for (const dx of [-0.2, 0, 0.2]) {
    b.add(new THREE.BoxGeometry(0.17, 0.17, 0.95), 0.65 + dx, 0.72, 0.15, 0xd4d8dc, [-0.9, 0, 0]);
    b.add(new THREE.ConeGeometry(0.08, 0.2, 6), 0.65 + dx, 1.05, 0.52, 0xd0432f, [Math.PI / 2 - 0.9, 0, 0]);
  }
  const t = new GB();
  t.box(0.65, 0.3, 0.2, 0.62, 0.05, 0.92, 0xffffff);
  t.box(-0.3, 0.5, 0.265, 0.82, 0.07, 0.04, 0xffffff);
  const r = new GB();
  // Parabole : calotte sphérique tournée vers +Z, sur son support.
  r.add(new THREE.SphereGeometry(0.5, 14, 6, 0, Math.PI * 2, 0, 0.9), 0, 0.3, 0.0, 0xe9edf0, [Math.PI / 2 - 0.35, 0, 0], [1, 1, 0.6]);
  r.cyl(0, -0.1, 0, 0.05, 0.08, 0.3, 0x8d949b, 6);
  r.cylZ(0, 0.28, 0.35, 0.02, 0.5, DARK, 4);
  r.sphere(0, 0.28, 0.6, 0.05, 0xff5a3a, 1, 1, 1, 4);
  flag(b, t, 0.95, -0.95, 0.1, 1.6);
  return { parts: [part('body', b), part('team', t, true), part('radar', r, false, [-0.3, 1.25, -0.15])], size: 2.3 };
}

function shelter(): ModelDef {
  const b = new GB();
  b.add(new THREE.CylinderGeometry(1.15, 1.2, 1.8, 16), 0, -0.75, 0, 0x5d6b45);
  b.add(new THREE.CylinderGeometry(1.0, 1.1, 0.12, 16), 0, 0.2, 0, 0x6a5a44);
  b.add(new THREE.SphereGeometry(1.0, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.14, 0, 0xa7aaa5, undefined, [1, 0.62, 1]);
  // Nervures.
  for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.94, 0.025, 4, 18, Math.PI), 0, 0.14, 0, 0x8c908c, [0, (i * Math.PI) / 4, 0], [1, 0.66, 1]);
  // Entrée blindée.
  b.box(0, 0.16, 0.92, 0.6, 0.45, 0.4, CONC_D);
  b.box(0, 0.16, 1.13, 0.36, 0.32, 0.04, 0x2a2e33);
  // Évents.
  b.cyl(-0.4, 0.7, -0.25, 0.07, 0.07, 0.2, STEEL, 6);
  b.cyl(0.35, 0.68, -0.35, 0.07, 0.07, 0.2, STEEL, 6);
  const t = new GB();
  t.add(new THREE.TorusGeometry(0.58, 0.05, 5, 24), 0, 0.82, 0, 0xffffff, [Math.PI / 2, 0, 0]);
  t.box(0, 0.56, 0.92, 0.66, 0.05, 0.44, 0xffffff);
  flag(b, t, 0.75, 0.75, 0.1, 1.7);
  return { parts: [part('body', b), part('team', t, true)], size: 2.3 };
}

function silo(): ModelDef {
  const b = new GB();
  const S = 2.4;
  b.box(0, -1.6, 0, S, 1.8, S, 0x7d8085);
  b.box(0, 0.1, 0, S, 0.1, S, 0xaaaeb2);
  // Boulons aux coins.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.cyl(sx * 0.98, 0.2, sz * 0.98, 0.05, 0.05, 0.04, DARK, 6);
  // Margelle rayée jaune et noir.
  const R = 0.78;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.box(Math.cos(a) * R, 0.2, Math.sin(a) * R, 0.3, 0.1, 0.16, i % 2 ? 0x15181c : YELLOW, [0, -a + Math.PI / 2, 0]);
  }
  // Puits.
  b.cyl(0, 0.0, 0, 0.7, 0.7, 0.21, 0x0b0d10, 16);
  b.cyl(0, -0.3, 0, 0.55, 0.55, 0.2, 0xff6a2a, 10);
  const t = new GB();
  for (const sx of [-1, 1]) {
    t.box(sx * (S / 2 - 0.05), 0.2, 0, 0.1, 0.03, S - 0.1, 0xffffff);
    t.box(0, 0.2, sx * (S / 2 - 0.05), S - 0.3, 0.03, 0.1, 0xffffff);
  }
  flag(b, t, 1.1, -1.1, 0.2, 2.0, 0.7);
  t.box(0, 0.1, 0, S, 0.04, 0.1, 0xffffff);
  const hatch = (sign: number): GB => {
    const h = new GB();
    // Demi-disque dont le bord plat est au centre ; pivot sur l'extrémité extérieure.
    const g = new THREE.CylinderGeometry(0.72, 0.72, 0.07, 14, 1, false, sign > 0 ? 0 : Math.PI, Math.PI);
    h.add(g, -sign * 0.72, 0, 0, 0x777d84, [0, 0, 0]);
    h.box(-sign * 0.72 + sign * 0.36, 0.04, 0, 0.5, 0.025, 0.04, 0x30353a);
    return h;
  };
  return {
    parts: [
      part('body', b),
      part('team', t, true),
      part('hatchL', hatch(-1), false, [-0.72, 0.26, 0]),
      part('hatchR', hatch(1), false, [0.72, 0.26, 0]),
    ],
    size: 2.4,
  };
}

// Les extensions ont leurs propres géométries. Chaque étage est partagé par toutes les
// instances de ce type, dans le diorama du menu comme dans la partie.
function extension(type: BuildingType, tier: 2 | 3): PartDef {
  const b = new GB();
  const last = tier === 3;
  const steel = 0x344961, light = 0xbcfaff, trim = last ? 0xf6b651 : 0x45cabb;
  const x = last ? 0.87 : -0.87;
  switch (type) {
    case 'city': {
      const [cx, z, base, steps] = last ? [0.02, 0.18, 2.12, 8] : [-0.62, -0.52, 1.57, 6];
      for (let i = 0; i < steps; i++) {
        const w = (last ? 0.69 : 0.56) - 0.019 * i;
        const y = base + i * 0.16;
        b.box(cx, y, z, w, 0.16, w, i % 2 ? 0x275873 : 0x35718d);
        b.box(cx, y, z, w + 0.034, 0.034, w + 0.034, i === steps - 1 ? trim : 0xbedaeb);
        for (const side of [-1, 1]) b.box(cx + side * w * 0.38, y, z, 0.026, 0.16, w + 0.02, light);
      }
      const top = base + steps * 0.16;
      b.cyl(cx, top, z, 0.14, 0.24, 0.19, steel, 8);
      b.cyl(cx, top + 0.19, z, 0.012, 0.046, 0.55, 0xe6edf2, 6);
      b.sphere(cx, top + 0.75, z, 0.037, 0xff6742);
      b.box(-0.31, last ? 1.83 : 1.18, -0.19, 0.82, 0.14, 0.15, steel, [0, -0.82, 0]);
      b.box(-0.31, last ? 1.93 : 1.28, -0.19, 0.82, 0.025, 0.17, trim, [0, -0.82, 0]);
      break;
    }
    case 'mine':
      if (!last) {
        b.box(-0.54, 0.82, -0.65, 0.95, 0.49, 0.76, 0x9baab3);
        b.box(-0.54, 1.06, -0.65, 0.96, 0.16, 0.77, steel);
        b.box(-0.54, 1.31, -0.65, 1, 0.07, 0.81, trim);
      } else {
        for (const z of [-0.85, -0.36]) {
          b.cyl(0.65, 0.14, z, 0.215, 0.26, 1.8, steel, 12);
          for (let i = 0; i < 4; i++) b.cyl(0.65, 0.5 + i * 0.46, z, 0.26, 0.26, 0.075, trim, 12);
          b.cyl(0.65, 1.94, z, 0.05, 0.23, 0.24, CONC, 12);
        }
      }
      break;
    case 'oilwell':
      for (const z of last ? [0, 0.42] : [-0.64, -0.12]) {
        const h = last ? 1.86 : 1.15;
        b.cyl(x * 0.8, 0.14, z, 0.19, 0.19, h, 0x93a3b2, 12);
        b.sphere(x * 0.8, h + 0.14, z, 0.19, CONC, 1, 0.6, 1);
        for (let i = 1; i < 4; i++) b.cyl(x * 0.8, h * i / 4, z, 0.205, 0.205, 0.08, trim, 12);
        b.cylX(x * 0.55, 0.34, z, 0.045, 0.49, steel);
      }
      break;
    case 'port':
      if (!last) {
        for (const post of [-1, 1]) b.box(post * 0.92, 0.18, -0.36, 0.12, 1.4, 0.16, steel);
        b.box(0, 1.56, -0.36, 2, 0.16, 0.23, trim);
        b.box(0.32, 1.31, -0.36, 0.36, 0.26, 0.32, YELLOW);
      } else {
        b.cyl(0.74, 0.17, 1.58, 0.15, 0.26, 1.55, 0xeff4f1, 12);
        for (const y of [0.64, 1.18, 1.71]) b.cyl(0.74, y, 1.58, 0.234, 0.24, 0.13, 0xd04d34, 12);
        b.cyl(0.74, 1.84, 1.58, 0.14, 0.14, 0.24, 0xffedb6);
        b.cyl(0.74, 2.08, 1.58, 0.02, 0.26, 0.19, steel);
      }
      break;
    case 'bastion':
      for (const z of [-0.55, 0.55]) {
        b.box(x * 0.74, 0.1, z, 0.38, 1.54, 0.38, STONE);
        b.box(x * 0.74, 1.5, z, 0.42, 0.12, 0.42, steel);
        b.cyl(x * 0.74, 1.64, z, 0.01, 0.34, last ? 0.9 : 0.54, trim, 4);
      }
      break;
    case 'shelter':
      b.cyl(0, last ? 1.08 : 0.87, 0, last ? 0.46 : 0.66, last ? 0.62 : 0.74, 0.23, steel, 16);
      b.cyl(0, last ? 1.28 : 1.05, 0, last ? 0.5 : 0.67, last ? 0.5 : 0.67, 0.07, trim, 16);
      if (last) b.sphere(0, 1.34, 0, 0.46, light, 1, 0.7, 1, 16);
      break;
    case 'battery': case 'amd': case 'silo': {
      // Annexes de quartier, avec galerie vitrée, toiture et balisage.
      const z = type === 'amd' ? 0.9 : -0.91;
      const h = (last ? 1.12 : 0.72) + (type === 'amd' ? 0.4 : 0);
      b.box(x, 0.08, z, 0.46, h, 0.44, steel);
      for (let y = 0.31; y < h; y += 0.24) b.box(x, y, z, 0.47, 0.09, 0.45, light);
      b.box(x, h + 0.08, z, 0.54, 0.09, 0.5, trim);
      if (type === 'silo') b.cyl(x, h + 0.17, z, 0.13, 0.19, 0.42, STEEL);
      if (type === 'amd') b.sphere(x, h + 0.17, z, 0.24, CONC);
      break;
    }
  }
  return { ...part('extension', b), tier };
}

export function buildStructureModels(): Record<BuildingType, ModelDef> {
  const models = { city: city(), mine: mine(), oilwell: oilwell(), port: port(), bastion: bastion(), battery: battery(), amd: amd(), shelter: shelter(), silo: silo() };
  for (const type of Object.keys(models) as BuildingType[]) {
    models[type].parts.push(extension(type, 2), extension(type, 3));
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
    case 'rod': offset.y = -0.85 * Math.sin(stroke); break;
    case 'crane': case 'hook':
      rot.y = Math.sin(time * 0.45 + phase) * 0.9;
      if (name === 'hook') rot.x = Math.sin(time * 1.35 + phase) * 0.055;
      break;
    case 'radar': rot.y = time * 2.2 + phase; break;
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
  const b = new GB();
  b.hull([[-0.3, -0.8], [0.3, -0.8], [0.34, 0.3], [0.18, 0.78], [0, 0.95], [-0.18, 0.78], [-0.34, 0.3]], -0.14, 0.12, 0x56606a);
  b.hull([[-0.26, -0.74], [0.26, -0.74], [0.29, 0.28], [0.15, 0.7], [0, 0.84], [-0.15, 0.7], [-0.29, 0.28]], 0.12, 0.17, 0x8a8f83);
  b.box(0, 0.12, 0.95, 0.3, 0.03, 0.18, 0x4b5057, [-0.25, 0, 0]);
  b.box(0, 0.17, -0.55, 0.42, 0.34, 0.34, 0xd7dbde);
  b.box(0, 0.51, -0.55, 0.5, 0.04, 0.4, DARK);
  b.cyl(0.1, 0.55, -0.55, 0.02, 0.02, 0.25, 0xdddddd, 4);
  b.box(0, -0.14, 0, 0.7, 0.05, 1.5, 0x8c2f27);
  const t = new GB();
  t.box(0, 0.5, -0.55, 0.44, 0.045, 0.34, 0xffffff);
  for (let i = 0; i < 8; i++) {
    const x = ((i % 4) - 1.5) * 0.12;
    const z = -0.05 + Math.floor(i / 4) * 0.16;
    t.box(x, 0.17, z + 0.05, 0.07, 0.1, 0.07, 0xffffff);
  }
  return { parts: [part('body', b), part('team', t, true)], size: 1.8 };
}

/** Porte-conteneurs (≈ 2,7 tuiles). */
export function buildCargo(): ModelDef {
  const b = new GB();
  const out: [number, number][] = [[-0.32, -1.3], [0.32, -1.3], [0.38, 0.6], [0.3, 1.0], [0.0, 1.4], [-0.3, 1.0], [-0.38, 0.6]];
  b.hull(out, -0.22, 0.0, 0x8d2f2a);
  b.hull(out.map(([x, z]) => [x * 0.98, z * 0.99] as [number, number]), 0.0, 0.24, 0x2f3a46);
  b.box(0, 0.24, 0.0, 0.7, 0.03, 2.2, 0x7b6b52);
  b.box(0, 0.24, 1.12, 0.36, 0.1, 0.4, 0x4a5058);
  // Passerelle à l'arrière.
  b.box(0, 0.24, -1.0, 0.62, 0.5, 0.36, 0xeceff1);
  b.box(0, 0.74, -1.0, 0.68, 0.14, 0.4, 0xeceff1);
  b.box(0, 0.79, -0.82, 0.62, 0.07, 0.04, 0x2a4a68);
  b.cyl(0, 0.88, -1.0, 0.02, 0.02, 0.3, 0xdddddd, 4);
  // Conteneurs.
  const cc = [0xc0392b, 0x2c6fb5, 0xe08a1e, 0x2e8b57, 0x8e8e93, 0xd9c34a, 0x6a4c93, 0xe8e8e8];
  let k = 0;
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 3; c++) {
      const z = -0.55 + r * 0.31;
      const n = 1 + ((r * 3 + c * 5) % 3 === 0 ? 1 : 0) + (r > 1 && r < 5 ? 1 : 0);
      for (let l = 0; l < n; l++) b.box((c - 1) * 0.215, 0.27 + l * 0.15, z, 0.2, 0.14, 0.28, cc[k++ % cc.length]);
    }
  }
  const t = new GB();
  t.cyl(0, 0.88, -1.0, 0.1, 0.12, 0.2, 0xffffff, 8);
  t.box(0.325, 0.02, -0.2, 0.025, 0.14, 2.0, 0xffffff);
  t.box(-0.325, 0.02, -0.2, 0.025, 0.14, 2.0, 0xffffff);
  t.box(0, 0.74 + 0.14, -1.0, 0.7, 0.03, 0.42, 0xffffff);
  return { parts: [part('body', b), part('team', t, true)], size: 2.8 };
}

// ───────────────────────── missiles ─────────────────────────

/** Missile le long de +Z, centré. Longueur 1,5 (tactique) ou 2,4 (stratégique). */
export function buildMissile(type: NukeType): ModelDef {
  const L = type === 'tactical' ? 1.5 : 2.4;
  const r = type === 'tactical' ? 0.1 : 0.15;
  const b = new GB();
  const bodyL = L * 0.72;
  b.add(new THREE.CylinderGeometry(r, r * 1.05, bodyL, 10), 0, 0, -L / 2 + bodyL / 2, 0xe4e7ea, [Math.PI / 2, 0, 0]);
  b.add(new THREE.ConeGeometry(r, L * 0.3, 10), 0, 0, -L / 2 + bodyL + L * 0.15 - 0.02, type === 'tactical' ? 0x3d4249 : 0xc7342b, [Math.PI / 2, 0, 0]);
  b.add(new THREE.CylinderGeometry(r * 0.7, r * 0.85, 0.12, 8), 0, 0, -L / 2 - 0.04, 0x2a2e33, [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    b.add(new THREE.BoxGeometry(0.03, r * 2.2, L * 0.2), Math.cos(a) * r * 1.5, Math.sin(a) * r * 1.5, -L / 2 + L * 0.1, 0x2f343a, [0, 0, a - Math.PI / 2]);
  }
  const t = new GB();
  t.add(new THREE.CylinderGeometry(r * 1.06, r * 1.06, L * 0.1, 10), 0, 0, -L / 2 + bodyL * 0.78, 0xffffff, [Math.PI / 2, 0, 0]);
  return { parts: [part('body', b), part('team', t, true)], size: L };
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
