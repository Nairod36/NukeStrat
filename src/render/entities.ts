import { CRUISER } from '../game/navy';
import * as THREE from 'three';
import { FlightTrails, flightCurve } from './trails';
import { maxLevel } from '../game/upgrades';
import { samReload, batteryRange, BOAT_SPEED, BUILDING_TYPES, CARGO_SPEED, NUKES, SILO_COOLDOWN, SILO_HATCH_TICKS, TPS, Terrain } from '../game/constants';
import type { BuildingType, NukeType } from '../game/constants';
import type { Structure } from '../game/game';
import type { EntityLayerApi, Preview, SceneCtx } from './api';
import { Effects } from './effects';
import { siteCrane, animatePart, buildBoat, buildCruiser, buildCargo, buildMissile, buildScaffold, buildStructureModels } from './models';
import type { ModelDef, PartDef } from './models';

// ───────────────────────── outils ─────────────────────────

const _m = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _bu = new THREE.Matrix4();
const _l = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _d = new THREE.Vector3();
const _sph = new THREE.Sphere();
const _fr = new THREE.Frustum();
const _pm = new THREE.Matrix4();
const _right = new THREE.Vector3();

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const wrapPi = (a: number): number => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a < -Math.PI) a += TAU;
  return a;
};

/** Lot d'instances d'une pièce : grandit à la demande. */
class Batch {
  mesh: THREE.InstancedMesh;
  n = 0;
  private cap: number;

  constructor(private geo: THREE.BufferGeometry, private mat: THREE.Material, private team: boolean, private parent: THREE.Group, cap = 64, shadow = true) {
    this.cap = cap;
    this.mesh = this.make(cap);
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = shadow;
    parent.add(this.mesh);
  }

  private make(cap: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(this.geo, this.mat, cap);
    m.frustumCulled = false;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (this.team) {
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    }
    return m;
  }

  begin(): void {
    this.n = 0;
  }

  push(m: THREE.Matrix4, c?: THREE.Color): void {
    if (this.n >= this.cap) this.grow();
    const mesh = this.mesh;
    mesh.setMatrixAt(this.n, m);
    if (c && mesh.instanceColor) mesh.setColorAt(this.n, c);
    this.n++;
  }

  private grow(): void {
    const old = this.mesh;
    const cap = this.cap * 2;
    const m = this.make(cap);
    (m.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor && m.instanceColor) (m.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
    m.castShadow = old.castShadow;
    m.receiveShadow = old.receiveShadow;
    this.parent.remove(old);
    old.dispose();
    this.mesh = m;
    this.cap = cap;
    this.parent.add(m);
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.parent.remove(this.mesh);
    this.mesh.dispose();
  }
}

interface SState {
  y: number;
  yaw: number;
  aim: number;
  sea: number;
  open: number;
  recoilT: number;
  phase: number;
  seen: number;
  smokeAcc: number;
}

interface VState {
  cruiser: boolean;
  id: number;
  owner: number;
  x: number;
  z: number;
  yaw: number;
  pos: number;
  len: number;
  fresh: boolean;
  seen: number;
  wakeAcc: number;
  smokeAcc: number;
  hit: boolean;
  cargo: boolean;
  sc: number;
  t0: number;
}

interface MState {
  id: number;
  owner: number;
  type: NukeType;
  x: number;
  y: number;
  z: number;
  seen: number;
  dead: number;
  path?: ReturnType<typeof flightCurve>;
  fraction?: number;
  trailAcc: number;
  px: number;
  py: number;
  pz: number;
  born: boolean;
}

interface PartBatch {
  def: PartDef;
  batch: Batch;
}

// Même compensation de distance pour les bâtiments et les unités mobiles.
// Leurs proportions restent stables de la vue du monde au gros plan.
export function modelScale(zoom: number): number {
  return clamp(8 / Math.max(0.05, zoom), 1, 3.8);
}
const VSTRETCH = 1.09;
const paint = { tactical: 0xff932d, strategic: 0xe152ff, response: 0x13dfff };
const lengths = { tactical: 1.23, strategic: 1.62, response: 0.94 };
const SINK_TIME = 4;

/** Bâtiments, navires, cargos, missiles et effets en 3D. */
export class EntityLayer implements EntityLayerApi {
  private group = new THREE.Group();
  private mat: THREE.MeshStandardMaterial;
  private fx: Effects;
  private models: Record<BuildingType, ModelDef>;
  private heights = {} as Record<BuildingType, number[]>;
  private sparts: Record<BuildingType, PartBatch[]>;
  private crane: Batch[];
  private craneGeo = siteCrane();
  private scaffold: Batch;
  private scaffoldGeo: THREE.BufferGeometry;
  private boatDef: ModelDef;
  private cruiserDef = buildCruiser();
  private cruiserB: Batch[];
  private cruisers = new Map<number, VState>();
  private cargoDef: ModelDef;
  private boatB: Batch[];
  private cargoB: Batch[];
  private missDef: Record<NukeType | 'response', ModelDef>;
  private missB: Record<NukeType | 'response', Batch[]>;
  private siloMiss: Batch[];
  private gaugeGeo = new THREE.PlaneGeometry(1, 1);
  private gaugeMat = new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  private gaugeBg: Batch;
  private gaugeFg: Batch;
  private colors: THREE.Color[] = [];
  private yellow = new THREE.Color(0xffd166);
  private orange = new THREE.Color(0xff7a4a);
  private dark = new THREE.Color(0x0b0e12);
  private scarVersion = 0;
  private sstate = new Map<number, SState>();
  private boats = new Map<number, VState>();
  private cargos = new Map<number, VState>();
  private sinking: (VState & { u: number })[] = [];
  private missiles = new Map<number, MState>();
  private trails: FlightTrails;
  private guides: FlightTrails;
  private wakes: FlightTrails;
  private launchFlashes = new Set<number>();
  private mark = 0;
  private tgx: number[] = [];
  private tgz: number[] = [];
  private tgo: number[] = [];
  private allMats: THREE.Material[] = [];

  constructor(public ctx: SceneCtx) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.82, metalness: 0.08 });
    this.allMats.push(this.mat, this.gaugeMat);
    ctx.scene.add(this.group);
    this.fx = new Effects(ctx);
    this.trails = new FlightTrails(ctx.scene);
    this.guides = new FlightTrails(ctx.scene, 'guide');
    this.wakes = new FlightTrails(ctx.scene, 'wake');
    this.models = buildStructureModels();
    this.sparts = {} as Record<BuildingType, PartBatch[]>;
    for (const t of BUILDING_TYPES) {
      const parts = this.models[t].parts;
      this.sparts[t] = parts.map((def) => ({ def, batch: new Batch(def.geo, this.mat, def.team, this.group, 32) }));
      // Le volume cliquable suit la hauteur du modèle Blender à chaque niveau.
      for (const p of parts) p.geo.computeBoundingBox();
      this.heights[t] = Array.from({ length: maxLevel(t) }, (_, index) => Math.max(...parts
        .filter((p) => (p.tier ?? 1) <= index + 1)
        .map((p) => p.pivot[1] + p.geo.boundingBox!.max.y)));
    }
    this.crane = this.craneGeo.map((geo) => new Batch(geo, this.mat, false, this.group, 16));
    this.scaffoldGeo = buildScaffold();
    this.scaffold = new Batch(this.scaffoldGeo, this.mat, false, this.group, 16);
    this.boatDef = buildBoat();
    this.cruiserB = this.cruiserDef.parts.map(p => new Batch(p.geo, this.mat, p.team, this.group, 16));
    this.cargoDef = buildCargo();
    this.boatB = this.boatDef.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 16));
    this.cargoB = this.cargoDef.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 32));
    this.missDef = { tactical: buildMissile('tactical'), strategic: buildMissile('strategic'), response: buildMissile('response') };
    this.missB = {
      tactical: this.missDef.tactical.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 8)),
      response: this.missDef.response.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 8)),
      strategic: this.missDef.strategic.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 8)),
    };
    this.siloMiss = this.missDef.strategic.parts.map((p) => new Batch(p.geo, this.mat, p.team, this.group, 8));
    this.gaugeBg = new Batch(this.gaugeGeo, this.gaugeMat, true, this.group, 16, false);
    this.gaugeFg = new Batch(this.gaugeGeo, this.gaugeMat, true, this.group, 16, false);
    this.gaugeBg.mesh.renderOrder = 30;
    this.gaugeFg.mesh.renderOrder = 31;
    // Les lots de particules des effets servent aussi aux fumées et traînées.
    this.group.add(this.fx.group);
  }

  // ───────────────────────── API ─────────────────────────

  addEffect(kind: 'explosion' | 'intercept', x: number, y: number, r: number, nuke?: NukeType, missile?: number): void {
    const st = missile === undefined ? undefined : this.missiles.get(missile);
    if (kind === 'explosion') {
      // Même à faible fréquence d’images, le ruban se termine au point d’impact.
      if (st) st.fraction = 1;
      this.fx.explosion(x, y, r, nuke);
      return;
    }
    this.fx.intercept(st ? st.x - 0.5 : x, st ? st.z - 0.5 : y,
      st?.y ?? Math.max(0, this.ctx.heightAt(x + 0.5, y + 0.5)) + 6);
  }

  addShot(x1: number, y1: number, x2: number, y2: number, sunk: boolean): void {
    const g = this.ctx.game;
    const ax = x1 + 0.5;
    const az = y1 + 0.5;
    let bx = x2 + 0.5;
    let bz = y2 + 0.5;
    const d = Math.hypot(bx - ax, bz - az);
    const T = Math.max(0.35, d / 34);
    // Vise devant la cible en mouvement.
    let near: VState | null = null;
    let nd = 2.5;
    for (const map of [this.cargos, this.boats, this.cruisers]) {
      for (const v of map.values()) {
        const dd = Math.hypot(v.x - bx, v.z - bz);
        if (dd < nd) {
          nd = dd;
          near = v;
        }
      }
    }
    if (near) {
      const sp = near.pos >= near.len - 1 ? 0 : near.cruiser ? CRUISER.speed : near.cargo ? CARGO_SPEED : BOAT_SPEED;
      bx = near.x + Math.sin(near.yaw) * sp * T;
      bz = near.z + Math.cos(near.yaw) * sp * T;
    }
    // La batterie qui tire : recul et visée.
    const sid = g.surfStruct[Math.floor(y1) * g.w + Math.floor(x1)];
    const st = sid >= 0 ? this.sstate.get(sid) : undefined;
    let muz = 1;
    if (st) {
      st.recoilT = this.ctx.time;
      st.aim = Math.atan2(bx - ax, bz - az);
      muz = 1.3 * this.structScale('battery');
    }
    this.fx.shot(x1, y1, x2, y2, sunk, bx, bz, muz, 0.9 * this.structScale('battery'));
  }

  addFloat(x: number, y: number, text: string, color?: string): void {
    this.fx.floatText(x, y, text, color);
  }

  // ───────────────────────── mise à jour ─────────────────────────

  update(interp: number, dt: number, preview: Preview): void {
    const ctx = this.ctx;
    const time = ctx.time;
    dt = clamp(dt, 0, 0.25);
    this.mark++;
    interp = clamp(interp, 0, 1);

    const cam = ctx.camera;
    cam.updateMatrixWorld();
    _pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _fr.setFromProjectionMatrix(_pm);
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion);

    this.fx.update(dt);

    if (this.scarVersion !== ctx.game.scarVersion) {
      this.sstate.clear();
      this.scarVersion = ctx.game.scarVersion;
    }
    this.updateStructures(time, dt);
    this.updateVessels(interp, dt, time);
    this.updateAim(preview);
    this.updateMissiles(interp, dt, time);

    this.fx.finish();
  }

  private color(owner: number): THREE.Color {
    let c = this.colors[owner];
    if (!c) {
      const p = this.ctx.game.players[owner];
      c = new THREE.Color();
      if (p) c.setRGB(p.color[0] / 255, p.color[1] / 255, p.color[2] / 255, THREE.SRGBColorSpace);
      else c.setRGB(0.6, 0.6, 0.6);
      this.colors[owner] = c;
    }
    return c;
  }

  /** Altitude d'ancrage : sous l'empreinte, plutôt vers le bas (le socle descend sous le terrain). */
  private groundY(cx: number, cz: number): number {
    let mn = Infinity;
    let sum = 0;
    let n = 0;
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const h = Math.max(0, this.ctx.heightAt(cx + i * 0.9, cz + j * 0.9));
        mn = Math.min(mn, h);
        sum += h;
        n++;
      }
    return Math.max(0.05, 0.5 * (mn + sum / n));
  }

  /** Boîtes locales des pièces visibles, avec la même échelle que le modèle à l’écran. */
  private pickBoxes: { tile: number; box: THREE.Box3 }[] = [];
  private visibleBuildings = 0;

  pickBuilding(ray: THREE.Ray): number {
    let best = Infinity, tile = -1;
    for (let i = 0; i < this.visibleBuildings; i++) {
      const b = this.pickBoxes[i];
      if (!ray.intersectBox(b.box, _p)) continue;
      const d = _p.distanceToSquared(ray.origin);
      if (d < best) { best = d; tile = b.tile; }
    }
    return tile;
  }

  private structScale(type: BuildingType): number {
    // Une maquette lointaine doit laisser voir la côte et la couleur de la case.
    const z = this.ctx.zoom;
    const size = Math.min(modelScale(z), 1.55 + .26 * z);
    return size * (type === 'city' ? 1.08 : 1);
  }

  // ───────────────────────── structures ─────────────────────────

  private updateStructures(time: number, dt: number): void {
    const ctx = this.ctx;
    const game = ctx.game;
    const w = game.w;
    const zoom = Math.max(0.05, ctx.zoom);
    for (const t of BUILDING_TYPES) for (const pb of this.sparts[t]) pb.batch.begin();
    for (const b of this.crane) b.begin();
    this.scaffold.begin();
    this.gaugeBg.begin();
    this.gaugeFg.begin();
    for (const b of this.siloMiss) b.begin();

    this.visibleBuildings = 0;
    const scales: Record<string, number> = {};
    for (const t of BUILDING_TYPES) scales[t] = this.structScale(t);

    // Cibles possibles des batteries (navires et cargos déjà synchronisés au tick précédent).
    for (const s of game.structures) {
      if (!s.alive) continue;
      const type = s.type;
      let st = this.sstate.get(s.id);
      if (!st) {
        const cx0 = s.x + 0.5;
        const cz0 = s.y + 0.5;
        st = {
          y: this.groundY(cx0, cz0),
          yaw: 0,
          aim: 0,
          sea: 0,
          open: 0,
          recoilT: -10,
          phase: (s.id * 2.399) % TAU,
          seen: 0,
          smokeAcc: 0,
        };
        if (type === 'city' || type === 'mine' || type === 'bastion' || type === 'amd' || type === 'shelter' || type === 'oilwell') st.yaw = (s.id % 4) * (Math.PI / 2);
        if (type === 'port' && s.dock >= 0) st.yaw = Math.atan2((s.dock % w) - s.x, ((s.dock / w) | 0) - s.y);
        if (type === 'battery' || type === 'port') st.sea = this.seaAngle(s);
        if (type === 'battery') st.aim = st.sea;
        this.sstate.set(s.id, st);
      }
      st.seen = this.mark;
      const cx = s.x + 0.5;
      const cz = s.y + 0.5;
      const sc = scales[type];
      _sph.center.set(cx, st.y + 1, cz);
      _sph.radius = 3.2 * sc + 2;
      if (!_fr.intersectsSphere(_sph)) continue;

      const building = s.progress < 1;
      const sy = building ? 0.12 + 0.88 * THREE.MathUtils.smoothstep(s.progress, 0, 0.95) : 1;
      _q.setFromAxisAngle(_p.set(0, 1, 0), st.yaw);
      _b.compose(_p.set(cx, st.y, cz), _q, _s.set(sc, sc * sy * VSTRETCH, sc));
      _bu.compose(_p.set(cx, st.y, cz), _q, _s.set(sc, sc, sc));
      const col = this.color(s.owner);
      const parts = this.sparts[type];
      const pick = this.pickBoxes[this.visibleBuildings++] ??= { tile: -1, box: new THREE.Box3() };
      pick.tile = s.tile;
      const radius = sc * this.models[type].size * 0.48;
      const high = sc * sy * VSTRETCH * this.heights[type][s.level - 1];
      pick.box.min.set(cx - radius, st.y, cz - radius);
      pick.box.max.set(cx + radius, st.y + high, cz + radius);

      // Silo : ouverture de la trappe.
      let siloState = 0; // 0 fermé, 1 prêt, 2 tir récent
      if (type === 'silo' && !building) {
        const fired = s.lastLaunch !== null && game.tick - s.lastLaunch < SILO_HATCH_TICKS;
        siloState = fired ? 2 : s.siloStock > 0 ? 1 : 0;
        const target = siloState === 0 ? 0 : 1;
        st.open += clamp(target - st.open, -dt * 1.2, dt * 1.2);
      }
      // Batterie : visée sur la cible la plus proche, sinon le large.
      let recoil = 0;
      if (type === 'battery' && !building) {
        let ta = st.sea;
        let bd = batteryRange(s.level) ** 2;
        for (let i = 0; i < this.tgx.length; i++) {
          const d = (this.tgx[i] - cx) ** 2 + (this.tgz[i] - cz) ** 2;
          if (d < bd && this.tgo[i] !== s.owner && !game.areAllied(this.tgo[i], s.owner)) {
            bd = d;
            ta = Math.atan2(this.tgx[i] - cx, this.tgz[i] - cz);
          }
        }
        st.aim += wrapPi(ta - st.aim) * (1 - Math.exp(-dt * 3));
        recoil = 0.32 * Math.exp(-(time - st.recoilT) * 7) * (time - st.recoilT < 1.5 ? 1 : 0);
      }

      for (let i = 0; i < parts.length; i++) {
        const pb = parts[i];
        const def = pb.def;
        const n = def.name;
        const px = def.pivot[0];
        const py = def.pivot[1];
        const pz = def.pivot[2];
        if (def.tier) {
          if (def.tier <= s.level) pb.batch.push(_b);
          else if (def.tier === s.level + 1 && s.upgrade !== null) {
            // Le nouveau module se monte depuis le socle, le niveau acquis continue de tourner.
            const k = THREE.MathUtils.smoothstep(s.upgrade, 0.08, 0.97);
            if (k > 0) {
              _l.makeScale(1, k, 1);
              _m.multiplyMatrices(_b, _l);
              pb.batch.push(_m);
            }
          }
          continue;
        }
        if (n === 'body' || n === 'team') {
          pb.batch.push(_b, def.team ? col : undefined);
          continue;
        }
        let rx = 0;
        let ry = 0;
        let rz = 0;
        let ox = 0;
        let oy = 0;
        let oz = 0;
        if (!building) {
          animatePart(n, time, st.phase, _e.set(0, 0, 0), _d.set(0, 0, 0));
          rx = _e.x; ry = _e.y; rz = _e.z;
          ox = _d.x; oy = _d.y; oz = _d.z;
          switch (n) {
            case 'turret':
            case 'turretTeam':
              ry = st.aim;
              break;
            case 'barrel':
              ry = st.aim;
              ox = -Math.sin(st.aim) * recoil;
              oz = -Math.cos(st.aim) * recoil;
              break;
            case 'radar':
              ry = Math.sin(time * 0.62 + st.phase) * 0.83;
              oy = s.siloStock < 1 ? -0.12 : 0;
              break;
            case 'hatchL':
              rz = st.open * 1.45;
              break;
            case 'hatchR':
              rz = -st.open * 1.45;
              break;
          }
        } else if (n === 'turret' || n === 'turretTeam' || n === 'barrel') ry = st.aim;
        _e.set(rx, ry, rz, 'YXZ');
        _q2.setFromEuler(_e);
        _l.compose(_p.set(px + ox, (py + oy) * VSTRETCH * sy, pz + oz), _q2, _s.set(1, VSTRETCH * sy, 1));
        _m.multiplyMatrices(_bu, _l);
        pb.batch.push(_m, def.team ? col : undefined);
      }

      // Chantier : échafaudage et jauge.
      if (building || s.upgrade !== null) {
        const progress = s.upgrade ?? s.progress;
        const ss = (this.models[type].size / 2.1) * sc;
        _q.setFromAxisAngle(_p.set(0, 1, 0), st.yaw);
        _m.compose(_p.set(cx, st.y, cz), _q, _s.set(ss, ss * (0.32 + progress * 1.4), ss));
        this.scaffold.push(_m);
        if (zoom >= 6) {
          const cycle = time * 1.65 + st.phase;
          const yaw = 0.7 + 0.84 * Math.sin(cycle * 0.48);
          const x = cx - 1.13 * ss, z = cz - 1.14 * ss;
          _m.makeScale(ss, ss * 1.18, ss).setPosition(x, st.y, z);
          this.crane[0].push(_m);
          _q.setFromAxisAngle(_p.set(0, 1, 0), yaw);
          _m.compose(_p.set(x, st.y + ss * 4.1, z), _q, _s.setScalar(ss));
          this.crane[1].push(_m);
          const length = (1 - 0.8 * progress) * (1.7 + 1.2 * Math.cos(cycle));
          _l.makeScale(1, length, 1).setPosition(0, 0, 1.45 + 0.3 * Math.sin(cycle));
          this.crane[2].push(_m.multiply(_l));
        }
        if (zoom >= 6 || s.owner === game.human.id) this.gauge(cx, st.y + 3.45 * sc, cz, progress, this.yellow);
        if (zoom > 8 && Math.random() < dt * 12) {
          const a = time * 2.8 + st.phase;
          const x = cx + Math.sin(a) * ss, z = cz + Math.cos(a) * ss;
          for (let k = 0; k < 4; k++) this.fx.fire.spawn(x, st.y + ss * (0.35 + progress * 2.2), z,
            Math.sin(k * 2), 0.7 + Math.random(), Math.cos(k * 2), 0.34, 0.08, 0.015, [1, 0.94, 0.65], [1, 0.38, 0.04], 1, 1);
        }
      } else if (type === 'silo') {
        this.updateSilo(s, st, siloState, cx, cz, sc, time, dt, zoom);
      } else if (type === 'amd' && s.cooldown > 0) {
        // Rechargement de la défense : petite jauge.
        this.gauge(cx, st.y + 2.3 * 1.5 * sc, cz, 1 - s.cooldown / samReload(s.level), this.yellow);
      }
    }

    for (const t of BUILDING_TYPES) for (const pb of this.sparts[t]) pb.batch.end();
    for (const b of this.crane) b.end();
    this.scaffold.end();
    this.gaugeBg.end();
    this.gaugeFg.end();
    for (const b of this.siloMiss) b.end();

    if (this.sstate.size > game.structures.length * 1.5 + 20) {
      for (const [id, st] of this.sstate) if (st.seen !== this.mark) this.sstate.delete(id);
    }
  }

  private updateSilo(s: Structure, st: SState, state: number, cx: number, cz: number, sc: number, time: number, dt: number, zoom: number): void {
    const gy = st.y;
    const mine = s.owner === this.ctx.game.human.id;
    if (state === 1) {
      // Une silhouette par tir encore disponible, espacées dans le puits.
      const rise = clamp(st.open, 0, 1);
      if (rise > 0.05) {
        _q.setFromAxisAngle(_p.set(1, 0, 0), -Math.PI / 2);
        const k = sc * 0.66;
        const yy = gy + (-1 + 2.14 * THREE.MathUtils.smoothstep(rise, 0, 1)) * sc;
        for (let i = 0; i < s.siloStock; i++) {
          const x = (i - (s.siloStock - 1) / 2) * 0.39 * sc;
          const back = s.siloStock === 3 && i === 1;
          const z = s.siloStock < 3 ? 0 : (back ? -0.3 : 0.18) * sc;
          _m.compose(_p.set(cx + x, yy + (back ? 0.23 * sc : 0), cz + z), _q, _s.setScalar(k));
          this.siloMiss[0].push(_m);
          this.siloMiss[1].push(_m, this.color(s.owner));
        }
      }
      // Halo de disponibilité.
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.6 + st.phase);
      const g = this.fx.fire;
      const hs = Math.max(2.6 * sc, 26 / zoom);
      if (mine) g.put(cx, gy + 0.4, cz, hs, 0.16, 0.85, 0.42, 0.4 + 0.2 * pulse);
      else g.put(cx, gy + 0.4, cz, hs, 0.95, 0.28, 0.14, 0.4 + 0.2 * pulse);
    } else if (state === 2) {
      // Tir : puits vide, fumée et lueur.
      st.smokeAcc += dt * 16;
      while (st.smokeAcc >= 1) {
        st.smokeAcc--;
        const a = Math.random() * TAU;
        const sp = 0.4 * sc;
        this.fx.smoke.spawn(cx + Math.cos(a) * 0.3 * sc, gy + 0.3 * sc, cz + Math.sin(a) * 0.3 * sc, Math.cos(a) * sp * 0.4, (1.4 + Math.random() * 1.6) * sc, Math.sin(a) * sp * 0.4, 1.6 + Math.random(), 0.45 * sc, 1.9 * sc, [0.8, 0.77, 0.74], [0.35, 0.34, 0.33], 0.6, 0.5);
      }
      this.fx.fire.put(cx, gy + 0.3 * sc, cz, 1.6 * sc, 1, 0.55, 0.18, 0.6);
    }
    if (s.cooldown > 0 && mine) {
      // Recharge du prochain tir, même si le silo peut encore tirer.
      const k = 1 - Math.min(1, s.cooldown / SILO_COOLDOWN);
      this.gauge(cx, gy + 2.3 * 1.5 * sc, cz, k, this.orange);
    }
  }

  private gauge(x: number, y: number, z: number, frac: number, color: THREE.Color): void {
    const cam = this.ctx.camera;
    const dist = _d.set(x, y, z).distanceTo(cam.position);
    const u = this.fx.upp(dist);
    const size = THREE.MathUtils.smoothstep(this.ctx.zoom, 2, 15);
    const W = (14 + size * 24) * u;
    const H = (2 + size * 2.5) * u;
    _m.compose(_p.set(x, y, z), cam.quaternion, _s.set(W + 2 * u, H + 2 * u, 1));
    this.gaugeBg.push(_m, this.dark);
    const f = Math.max(0.02, frac) * W;
    _p.set(x, y, z).addScaledVector(_right, -W / 2 + f / 2);
    _m.compose(_p, cam.quaternion, _s.set(f, H, 1));
    this.gaugeFg.push(_m, color);
  }

  /** Angle (autour de Y, depuis +Z) vers la mer la plus proche. */
  private seaAngle(s: Structure): number {
    const g = this.ctx.game;
    const ter = g.map.terrain;
    for (let r = 1; r <= 10; r++) {
      let best = -1;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * TAU;
        const x = Math.round(s.x + Math.sin(a) * r);
        const y = Math.round(s.y + Math.cos(a) * r);
        if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
        const t = ter[y * g.w + x];
        if (t === Terrain.Water || t === Terrain.DeepWater) {
          best = a;
          break;
        }
      }
      if (best >= 0) return best;
    }
    return 0;
  }

  // ───────────────────────── navires et cargos ─────────────────────────

  private updateVessels(interp: number, dt: number, time: number): void {
    const game = this.ctx.game;
    this.tgx.length = 0;
    this.tgz.length = 0;
    this.tgo.length = 0;
    for (const b of this.boatB) b.begin();
    for (const b of this.cargoB) b.begin();

    for (const b of this.cruiserB) b.begin();
    this.wakes.begin(game.boats.length + game.cruisers.length);
    this.syncVessels(this.cruisers, game.cruisers, false, interp, dt);
    this.syncVessels(this.boats, game.boats, false, interp, dt);
    this.wakes.end();
    this.syncVessels(this.cargos, game.cargos, true, interp, dt);

    const sinkNow = this.sinking;
    // Dessin.
    for (const v of this.cruisers.values()) if (v.seen === this.mark) this.drawVessel(v, time, 0, dt, v.hit);
    for (const v of this.boats.values()) if (v.seen === this.mark) this.drawVessel(v, time, 0, dt, v.hit);
    for (const v of this.cargos.values()) if (v.seen === this.mark) this.drawVessel(v, time, 0, dt, v.hit);
    for (let i = sinkNow.length - 1; i >= 0; i--) {
      const v = sinkNow[i];
      v.u += dt / SINK_TIME;
      if (v.u >= 1) {
        sinkNow.splice(i, 1);
        continue;
      }
      this.drawVessel(v, time, v.u, dt, true);
    }
    for (const b of this.boatB) b.end();
    for (const b of this.cruiserB) b.end();
    for (const b of this.cargoB) b.end();
  }

  private syncVessels(map: Map<number, VState>, list: { id: number; owner: number; path: number[]; pos: number; hitTick: number }[], cargo: boolean, interp: number, dt: number): void {
    const game = this.ctx.game;
    const w = game.w;
    const cruiser = map === this.cruisers;
    const speed = cruiser ? CRUISER.speed : cargo ? CARGO_SPEED : BOAT_SPEED;
    const mark = this.mark;
    for (const b of list) {
      const path = cruiser && b.path.length === 1 ? [b.path[0], b.path[0]] : b.path;
      if (path.length < 2) continue;
      let v = map.get(b.id);
      const idx = Math.min(b.path.length - 1, b.pos + interp * (speed / TPS));
      const k = Math.min(path.length - 2, Math.floor(idx));
      const f = idx - k;
      const a = path[k];
      const c = path[k + 1];
      const ax = (a % w) + 0.5;
      const az = ((a / w) | 0) + 0.5;
      const cx = (c % w) + 0.5;
      const cz = (((c / w) | 0)) + 0.5;
      const x = ax + (cx - ax) * f;
      const z = az + (cz - az) * f;
      if (!cargo && idx > 0.2 && idx < path.length - 1) {
        const scale = modelScale(this.ctx.zoom);
        const length = Math.min(idx, 9 + scale * 2);
        this.wakes.add(this.ctx.camera, 0.38 * scale, this.color(b.owner).getHex(), (t, out) => {
          const at = Math.max(0, idx - length * (1 - t));
          const n = Math.min(path.length - 2, Math.floor(at));
          const u = path[n], v = path[n + 1], blend = at - n;
          out.set(0.5 + u % w + (v % w - u % w) * blend, 0.08,
            0.5 + Math.floor(u / w) + (Math.floor(v / w) - Math.floor(u / w)) * blend);
        });
      }
      // Cap : vers quelques pas devant, pour adoucir les angles du chemin.
      const la = Math.min(path.length - 1, idx + 1.2);
      const lk = Math.min(path.length - 2, Math.floor(la));
      const lf = la - lk;
      const l0 = path[lk];
      const l1 = path[lk + 1];
      const lx = ((l0 % w) + 0.5) + (((l1 % w) - (l0 % w))) * lf;
      const lz = (((l0 / w) | 0) + 0.5) + ((((l1 / w) | 0) - ((l0 / w) | 0))) * lf;
      let dx = lx - x;
      let dz = lz - z;
      if (dx * dx + dz * dz < 1e-4) {
        dx = cx - ax;
        dz = cz - az;
      }
      const ty = Math.atan2(dx, dz);
      if (!v) {
        v = { id: b.id, owner: b.owner, x, z, yaw: ty, pos: idx, len: b.path.length, fresh: true, seen: mark, wakeAcc: 0, smokeAcc: 0, hit: false, cargo, cruiser, sc: 1, t0: 0 };
        map.set(b.id, v);
      } else {
        v.yaw += wrapPi(ty - v.yaw) * (1 - Math.exp(-dt * 4.5));
        v.x = x;
        v.z = z;
        v.len = b.path.length;
        v.pos = idx;
        v.seen = mark;
      }
      v.hit = b.hitTick >= 0 && game.tick - b.hitTick < 120;
      this.tgx.push(x);
      this.tgz.push(z);
      this.tgo.push(b.owner);
    }
    // Disparus : coulés (sauf arrivée à destination).
    for (const [id, v] of map) {
      if (v.seen === mark) continue;
      map.delete(id);
      if (v.cruiser || v.pos < v.len - 1.5) this.sinking.push({ ...v, u: 0 });
    }
  }

  private drawVessel(v: VState, time: number, sink: number, dt: number, smoking: boolean): void {
    const ctx = this.ctx;
    const def = v.cruiser ? this.cruiserDef : v.cargo ? this.cargoDef : this.boatDef;
    const sc = modelScale(ctx.zoom) * (v.cargo ? 0.59 : 0.74);
    v.sc = sc;
    _sph.center.set(v.x, 0.5, v.z);
    _sph.radius = def.size * sc * 0.6 + 2;
    if (!_fr.intersectsSphere(_sph)) return;
    const ph = v.id * 1.7;
    let pitch = Math.sin(time * 1.1 + ph) * 0.025;
    let roll = Math.sin(time * 1.5 + ph * 1.3) * 0.045;
    let y = 0.02 + Math.sin(time * 1.9 + ph) * 0.03;
    if (sink > 0) {
      pitch += sink * 0.55;
      roll += sink * 0.4;
      y -= sink * sink * 2.4 * sc * 0.5 + sink * 0.3;
    }
    _e.set(pitch, v.yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    _m.compose(_p.set(v.x, y, v.z), _q, _s.set(sc, sc, sc));
    const batches = v.cruiser ? this.cruiserB : v.cargo ? this.cargoB : this.boatB;
    const col = this.color(v.owner);
    for (let i = 0; i < batches.length; i++) batches[i].push(_m, def.parts[i].team ? col : undefined);

    if (sink === 0 && dt > 0 && v.pos < v.len - 1) {
      // Sillage : mousse blanche derrière la coque.
      v.wakeAcc += dt * (v.cargo ? CARGO_SPEED : BOAT_SPEED);
      const sx = Math.sin(v.yaw);
      const sz = Math.cos(v.yaw);
      const half = def.size * 0.5 * sc;
      const step = 0.5 * Math.max(1, sc * 0.7);
      let n = 0;
      while (v.wakeAcc >= step && n++ < 4) {
        v.wakeAcc -= step;
        const side = (n & 1 ? 1 : -1) * 0.12 * sc;
        this.fx.foam.spawn(v.x - sx * half * 0.8 + sz * side, 0.09, v.z - sz * half * 0.8 - sx * side, sz * side * 1.5, 0, -sx * side * 1.5, 2.0, 0.45 * sc, 1.7 * sc, [1, 1, 1], [0.7, 0.85, 0.95], v.cargo ? 0.45 : 0.16, 0);
      }
      if (v.wakeAcc > 3 * step) v.wakeAcc = 0;
    }
    if (smoking) {
      v.smokeAcc += dt * (sink > 0 ? 26 : 14);
      let n = 0;
      while (v.smokeAcc >= 1 && n++ < 6) {
        v.smokeAcc--;
        const hh = (sink > 0 ? 0.3 : 0.7) * sc;
        this.fx.smoke.spawn(v.x + (Math.random() - 0.5) * 0.4 * sc, Math.max(0, y) + hh, v.z + (Math.random() - 0.5) * 0.4 * sc, 0.3, (1 + Math.random()) * sc * 0.7, 0.2, 2.2 + Math.random(), 0.55 * sc, 2.4 * sc, [0.14, 0.13, 0.13], [0.45, 0.43, 0.42], 0.85, 0.3);
      }
      if (sink > 0 && sink < 0.5 && Math.random() < dt * 10) this.fx.fire.spawn(v.x, hh2(y, sc), v.z, 0, 1, 0, 0.5, 0.8 * sc, 1.4 * sc, [1, 0.8, 0.4], [0.8, 0.2, 0.05], 0.8, 0.5);
    }
  }

  // ───────────────────────── missiles ─────────────────────────

  private updateAim(preview: Preview) {
    const ctx = this.ctx;
    const game = ctx.game;
    this.guides.begin(preview.kind === 'nuke' ? preview.count : 0);
    if (preview.kind !== 'nuke' || preview.tile < 0) return;
    const { tile, count, type, ok, arc } = preview;
    const sources = game.salvoSources(game.human.id, tile, count);
    const tx = tile % game.w + 0.5, tz = Math.floor(tile / game.w) + 0.5;
    for (const [i, source] of sources.entries()) {
      const curve = flightCurve(ctx, source.x + 0.5, source.y + 0.5, tx, tz, arc, i - (sources.length - 1) / 2);
      this.guides.add(ctx.camera, clamp(1.44 / ctx.zoom, 0.035, 2), ok ? paint[type] : 0xff6262, curve, ctx.time);
    }
    this.guides.end();
  }

  private updateMissiles(interp: number, dt: number, time: number): void {
    const ctx = this.ctx;
    const game = ctx.game;
    const mark = this.mark;
    for (const t of ['tactical', 'strategic', 'response'] as const) for (const b of this.missB[t]) b.begin();

    this.trails.begin(game.missiles.length * 2 + this.missiles.size);
    this.launchFlashes.clear();
    for (const m of game.missiles) {
      const def = NUKES[m.type];
      let st = this.missiles.get(m.id);
      const f = Math.min(1, (m.traveled + interp * (def.speed / TPS)) / Math.max(1, m.dist));
      if (!st) {
        st = { id: m.id, owner: m.owner, type: m.type, x: 0, y: 0, z: 0, seen: mark, dead: -1, trailAcc: 0, px: 0, py: 0, pz: 0, born: false };
        this.missiles.set(m.id, st);
      }
      st.seen = mark;
      st.dead = -1;
      const heavy = m.type === 'strategic';
      const sx = m.sx + 0.5;
      const sz = m.sy + 0.5;
      const ex = m.tx + 0.5;
      const ez = m.ty + 0.5;
      const gS = Math.max(0, ctx.heightAt(sx, sz));
      const path = flightCurve(ctx, sx, sz, ex, ez, m.arc, m.lane);
      path(f, _p);
      const x = _p.x;
      const y = _p.y;
      const z = _p.z;
      const f2 = f > 0.995 ? f - 0.005 : f + 0.005;
      path(f2, _s);
      _d.copy(_s).sub(_p);
      if (f > 0.995) _d.negate();
      if (_d.lengthSq() < 1e-8) _d.set(0, 1, 0);
      _d.normalize();
      st.x = x;
      st.y = y;
      st.z = z;

      const mdef = this.missDef[m.type];
      const sc = modelScale(ctx.zoom) * lengths[m.type] / mdef.size;
      _q.setFromUnitVectors(_z, _d);
      _m.compose(_p.set(x, y, z), _q, _s.set(sc, sc, sc));
      const col = this.color(m.owner);
      const bs = this.missB[m.type];
      for (let i = 0; i < bs.length; i++) bs[i].push(_m, mdef.parts[i].team ? col : undefined);

      // Courbe de lumière stable pendant la pause, fumée plus diffuse en arrière.
      st.path = path;
      st.fraction = f;
      const width = clamp((heavy ? 3.4 : 2.6) / ctx.zoom, heavy ? 0.22 : 0.15, 1.5);
      this.trails.add(ctx.camera, width, paint[m.type], (t, out) => path(f * t, out), m.id, 1, f);
      // Un éclat bref à mesure que le marqueur rejoint la cible.
      if (f > 0.72) {
        const flash = THREE.MathUtils.smoothstep(f, 0.72, 1);
        this.fx.fire.put(x, y, z, (1.2 + 3.2 * flash) * sc, 1, heavy ? 0.48 : 0.8, heavy ? 1 : 0.32, flash * 0.82);
      }
      if (m.response) {
        const r = m.response;
        const u = clamp((game.tick + interp - r.start) / Math.max(1, r.end - r.start), 0, 1);
        const ax = r.x + 0.5, az = r.y + 0.5;
        const ay = Math.max(0, ctx.heightAt(ax, az)) + 1.8;
        const curve = (v: number, out: THREE.Vector3) => out.set(
          ax + (x - ax) * v, ay + (y - ay) * v + Math.sin(Math.PI * v) * 4, az + (z - az) * v);
        this.trails.add(ctx.camera, clamp(2 / ctx.zoom, 0.12, 1.3), paint.response, (t, out) => curve(u * t, out));
        curve(u, _p);
        curve(u + 0.01, _s);
        _q.setFromUnitVectors(_z, _s.sub(_p).normalize());
        const scale = modelScale(ctx.zoom) * lengths.response / this.missDef.response.size;
        _m.compose(_p, _q, _s.setScalar(scale));
        const team = this.color(r.owner);
        for (let i = 0; i < this.missB.response.length; i++)
          this.missB.response[i].push(_m, this.missDef.response.parts[i].team ? team : undefined);
        this.fx.fire.put(_p.x, _p.y, _p.z, 2.3 * scale, 0.01, 0.65, 1, 0.79);
      }
      // Départ : souffle au pied du silo.
      if (!st.born) {
        st.born = true;
        const site = m.sy * game.w + m.sx;
        if (m.traveled <= def.speed / TPS + 1e-6 && !this.launchFlashes.has(site)) {
          this.launchFlashes.add(site);
          for (let i = 0; i < 22; i++) {
            const a = Math.random() * TAU;
            const sp = 1 + Math.random() * 3;
            this.fx.smoke.spawn(sx, gS + 0.4, sz, Math.cos(a) * sp, 0.5 + Math.random() * 1.5, Math.sin(a) * sp, 2 + Math.random() * 1.5, 0.9, 3.4, [0.85, 0.82, 0.78], [0.5, 0.5, 0.5], 0.7, 0.8);
          }
          this.fx.fire.spawn(sx, gS + 0.5, sz, 0, 3, 0, 0.7, 2.4, 3.6, [1, 0.9, 0.6], [0.9, 0.3, 0.08], 0.62, 1.5);
        }
        st.px = x; st.py = y; st.pz = z;
      }
      // Flamme et traînée de fumée.
      const tx = x - _d.x * mdef.size * 0.5 * sc;
      const ty = y - _d.y * mdef.size * 0.5 * sc;
      const tz = z - _d.z * mdef.size * 0.5 * sc;
      const fl = 1 + 0.25 * Math.sin(time * 40 + m.id);
      const intensity = 0.2 + 0.8 * THREE.MathUtils.smoothstep(f, 0, 0.09);
      this.fx.fire.put(tx, ty, tz, (heavy ? 2.55 : 1.82) * sc * fl, 1, heavy ? 0.13 : 0.56, heavy ? 1 : 0.08, 0.95 * intensity);
      this.fx.fire.put(tx - _d.x * 0.5 * sc, ty - _d.y * 0.5 * sc, tz - _d.z * 0.5 * sc, 0.9 * sc, 1, 0.95, 0.8, 0.9 * intensity);
      const dxp = tx - st.px;
      const dyp = ty - st.py;
      const dzp = tz - st.pz;
      const dist = Math.hypot(dxp, dyp, dzp);
      const spacing = 0.8 * Math.max(1, sc * 0.55);
      st.trailAcc += dist;
      if (dist > 0 && dist < 40) {
        let n = 0;
        const total = st.trailAcc;
        while (st.trailAcc >= spacing && n++ < 40) {
          st.trailAcc -= spacing;
          const k = 1 - (st.trailAcc + 0) / Math.max(total, 1e-6);
          const kk = clamp(k, 0, 1);
          this.fx.smoke.spawn(st.px + dxp * kk, st.py + dyp * kk, st.pz + dzp * kk, (Math.random() - 0.5) * 0.3, 0.15, (Math.random() - 0.5) * 0.3, heavy ? 2.7 : 1.9, 0.38 * sc, (heavy ? 1.9 : 1.35) * sc, heavy ? [1, 0.74, 0.99] : [1, 0.86, 0.64], [0.55, 0.55, 0.56], 0.41, 0.4);
        }
      } else st.trailAcc = 0;
      st.px = tx; st.py = ty; st.pz = tz;
    }
    // Disparus : conservés un instant (pour situer une interception).
    const now = this.ctx.time;
    for (const [id, st] of this.missiles) {
      if (st.seen === mark) continue;
      if (st.dead < 0) st.dead = now;
      const age = now - st.dead;
      if (age > 1.5 || age < 0) { this.missiles.delete(id); continue; }
      const path = st.path, f = st.fraction;
      if (path && f) {
        const width = clamp((st.type === 'strategic' ? 3.4 : 2.6) / ctx.zoom, .15, 1.5);
        this.trails.add(ctx.camera, width, paint[st.type], (t, out) => path(f * t, out), id, 1 - age / 1.5, f);
      }
    }
    this.trails.end();
    for (const t of ['tactical', 'strategic', 'response'] as const) for (const b of this.missB[t]) b.end();
  }


  // ───────────────────────── fin ─────────────────────────

  dispose(): void {
    for (const t of BUILDING_TYPES) for (const pb of this.sparts[t]) {
      pb.batch.dispose();
      pb.def.geo.dispose();
    }
    for (const b of this.crane) b.dispose();
    for (const geo of this.craneGeo) geo.dispose();
    this.scaffold.dispose();
    this.scaffoldGeo.dispose();
    for (const b of [...this.boatB, ...this.cruiserB, ...this.cargoB, ...this.missB.tactical, ...this.missB.strategic, ...this.missB.response, ...this.siloMiss]) b.dispose();
    for (const d of [this.boatDef, this.cruiserDef, this.cargoDef, this.missDef.tactical, this.missDef.strategic, this.missDef.response]) for (const p of d.parts) p.geo.dispose();
    this.gaugeBg.dispose();
    this.gaugeFg.dispose();
    this.gaugeGeo.dispose();
    for (const m of this.allMats) m.dispose();
    this.fx.dispose();
    this.trails.dispose();
    this.guides.dispose();
    this.wakes.dispose();
    this.ctx.scene.remove(this.group);
    this.sstate.clear();
    this.boats.clear();
    this.cargos.clear();
    this.missiles.clear();
    this.sinking.length = 0;
  }
}

function hh2(y: number, sc: number): number {
  return Math.max(0, y) + 0.5 * sc;
}
