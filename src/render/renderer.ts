import { CRUISER } from '../game/navy';
import { SeaRoutes } from './routes';
import { Debris } from './debris';
import { Landmarks } from './landmarks';
import * as THREE from 'three';
import { batteryRange, SHELTER_RADIUS, Terrain, samHeight, samRadius } from '../game/constants';
import type { NukeType } from '../game/constants';
import type { Game } from '../game/game';
import type { Insets, Preview, RendererApi, SceneCtx } from './api';
import { DEFAULT_PITCH, MAX_ZOOM, OrbitCamera } from './camera';
import { EntityLayer } from './entities';
import { NameLabels } from './labels';
import { MAX_ZONES, SKY_FRAG, SKY_VERT, TERRAIN_FRAG, TERRAIN_VERT, WATER_FRAG, WATER_VERT, makeSharedUniforms } from './shaders';
import { applyScars, HeightField, SUN_DIR, buildGeometry, buildTextures } from './terrain';
import type { TerrainTextures } from './terrain';
import { TerritoryTexture } from './territory';
import { Trees } from './trees';
import { treeSlots } from '../game/forestry';

export type { Preview } from './api';
export { fmt } from './labels';

/**
 * Moteur de rendu 3D (Three.js). Repère : X = x de tuile, Z = y de tuile, Y vers le haut, 1 unité = 1 tuile,
 * surface de l'eau à Y = 0. Relief : voir `tileY` dans terrain.ts.
 */
export class Renderer implements RendererApi {
  preview: Preview = { kind: 'none' };
  selectedCruiser: number | null = null;
  seaPreview: number[] | null = null;
  private routes: SeaRoutes;
  markerBoxes: RendererApi['markerBoxes'] = [];
  hoverTile = -1;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private ceiling = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({
    transparent: true, opacity: .63, depthWrite: false, fog: false, toneMapped: false,
  }));
  private rig: OrbitCamera;
  private field: HeightField;
  private terrainGeo: THREE.BufferGeometry;
  private landmarks: Landmarks;
  private debris: Debris;
  private groundShadow: THREE.Mesh;
  private scarVersion = 0;
  private textures: TerrainTextures;
  private territory: TerritoryTexture;
  private trees: Trees;
  private labels: NameLabels;
  private entities: EntityLayer;
  private uni = makeSharedUniforms(1, 1);
  private fog = new THREE.Fog(0xa3c4e0, 1000, 3000);
  private sun = new THREE.DirectionalLight(0xfff0d8, 2.7);
  private hemi = new THREE.HemisphereLight(0xbcd6ff, 0x6a5e4c, 1.5);
  private disposables: { dispose(): void }[] = [];
  private sky: THREE.Mesh;
  private water: THREE.Mesh;
  private time = 0;
  private lastNow = performance.now() / 1000;
  private appliedInsets = '';
  private fitZoom = 1;
  // Seule la vue globale suit les changements de taille. Une vue manuelle garde son zoom.
  private globalView = false;
  private maxDim: number;
  private dpr = 1;
  private ctx: SceneCtx;
  private entityErrors = new Set<string>();
  private fogSrgb = new THREE.Color();
  /** Structures dont on a déjà dégagé les arbres, et horloge du dernier balayage. */
  private clearedStructs = new Set<number>();
  /** Arbres abattus déjà répercutés sur les instances, par tuile. */
  private shownFelled = new Map<number, number>();
  private fellVersion = -1;
  private structScan = 0;
  private structLen = -1;

  constructor(public canvas: HTMLCanvasElement, public game: Game) {
    const { w, h } = game;
    this.maxDim = Math.max(w, h);
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.setClearColor(0x9fc3df, 1);
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 220, far: 390 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = 0.045;
    this.sun.shadow.bias = -0.00015;
    this.scene.fog = this.fog;
    const bounce = new THREE.DirectionalLight(0xffe6c1, 1.15);
    bounce.position.set(0.65, 0.45, 0.82);
    this.scene.add(this.sun, this.sun.target, this.hemi, bounce);

    this.field = new HeightField(w, h, game.map);
    this.rig = new OrbitCamera(w, h, (x, z) => this.field.at(x, z));
    this.rig.fitBox = landBox(game);
    this.textures = buildTextures(game.map, this.field);
    const aniso = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    this.textures.base.anisotropy = aniso;
    this.territory = new TerritoryTexture(game);
    this.uni.uSize.value.set(w, h);
    this.uni.uSun.value.copy(SUN_DIR);

    const terrainMat = new THREE.ShaderMaterial({
      uniforms: { ...this.uni, uBase: { value: this.textures.base }, uInfo: { value: this.textures.info }, uTerr: { value: this.territory.tex }, uPal: { value: this.territory.palette } },
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
    });
    const geo = this.terrainGeo = buildGeometry(game.map, this.field);
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.frustumCulled = false;
    this.scene.add(terrain);
    const shadow = new THREE.ShadowMaterial({ opacity: 0.34, color: 0x101c28, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
    this.groundShadow = new THREE.Mesh(geo, shadow);
    this.groundShadow.receiveShadow = true;
    this.groundShadow.renderOrder = -11;
    this.scene.add(this.groundShadow);
    this.disposables.push(shadow);

    const wg = new THREE.PlaneGeometry(1, 1);
    wg.rotateX(-Math.PI / 2);
    const waterMat = new THREE.ShaderMaterial({
      uniforms: { ...this.uni, uHeight: { value: this.textures.height } },
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.water = new THREE.Mesh(wg, waterMat);
    this.water.scale.set(20000, 1, 20000);
    this.water.position.set(w / 2, 0, h / 2);
    this.water.renderOrder = -10;
    this.water.frustumCulled = false;
    this.scene.add(this.water);

    const sg = new THREE.SphereGeometry(1, 24, 12);
    const skyMat = new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, depthTest: false });
    this.sky = new THREE.Mesh(sg, skyMat);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    this.trees = new Trees(game.map, this.field);
    this.scene.add(this.trees.group);
    this.labels = new NameLabels(game, (x, z) => this.field.at(x, z));
    this.scene.add(this.labels.group);
    // Contour supérieur et quatre montants. Un seul volume détaillé à la fois.
    const outline: THREE.Vector3[] = [];
    const vertex = (i: number, y: number) => new THREE.Vector3(Math.cos(i * Math.PI / 48), y, Math.sin(i * Math.PI / 48));
    for (let i = 0; i < 96; i++) {
      outline.push(vertex(i, 1), vertex(i + 1, 1));
      if (i % 24 === 0) outline.push(vertex(i, 0), vertex(i, 1));
    }
    this.ceiling.geometry.setFromPoints(outline);
    this.scene.add(this.ceiling);
    this.disposables.push(this.ceiling.geometry, this.ceiling.material);

    this.disposables.push(geo, terrainMat, wg, waterMat, sg, skyMat, this.textures.base, this.textures.info, this.textures.height, this.territory, this.trees, this.labels);

    const self = this;
    this.ctx = {
      game,
      scene: this.scene,
      camera: this.rig.camera,
      heightAt: (x, y) => this.field.at(x, y),
      get zoom() {
        return self.rig.zoom;
      },
      get time() {
        return self.time;
      },
      sunDir: this.uni.uSun.value,
    };
    this.routes = new SeaRoutes(this.ctx);
    this.disposables.push(this.routes);
    this.entities = new EntityLayer(this.ctx);
    this.landmarks = new Landmarks(this.ctx);
    this.debris = new Debris(this.ctx);
    for (const tile of game.relays) this.trees.clear(tile % w + 0.5, Math.floor(tile / w) + 0.5, 1.5);
    this.disposables.push(this.landmarks, this.debris, this.sun.shadow);

    this.resize(canvas.clientWidth || 1280, canvas.clientHeight || 720, window.devicePixelRatio || 1);
    this.fit();
  }

  /** Pixels CSS par tuile au point visé. */
  get zoom(): number {
    return this.rig.zoom;
  }

  /** Lacet de la caméra (0 : nord en haut). */
  get yaw(): number {
    return this.rig.yaw;
  }

  resize(width: number, height: number, dpr: number): void {
    const z = this.rig.zoom;
    this.dpr = Math.min(2, dpr);
    this.rig.width = Math.max(1, width);
    this.rig.height = Math.max(1, height);
    this.gl.setPixelRatio(this.dpr);
    this.gl.setSize(width, height, false);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.rig.zoom = z;
    this.refreshLimits();
    if (this.globalView) this.applyFit();
    else this.rig.update();
  }

  /** Marges de l'interface : relues avant tout calcul de caméra. */
  private syncInsets(): void {
    const m = this.insets;
    const key = `${m.top}|${m.right}|${m.bottom}|${m.left}`;
    if (key === this.appliedInsets) return;
    this.appliedInsets = key;
    this.rig.insets = { top: m.top, right: m.right, bottom: m.bottom, left: m.left };
    this.refreshLimits();
    if (this.globalView) this.applyFit();
    else this.rig.update();
  }

  private refreshLimits(): void {
    this.fitZoom = this.rig.fitState(true).zoom;
    this.rig.minZoom = Math.min(this.fitZoom * 0.6, MAX_ZOOM);
  }

  // ───────────── caméra ─────────────
  fit(): void {
    this.syncInsets();
    this.globalView = true;
    this.applyFit();
  }

  private applyFit(): void {
    const s = this.rig.fitState();
    this.rig.target.set(s.x, 0, s.z);
    this.rig.zoom = s.zoom;
    this.rig.update();
  }

  focus(tile: number, zoom?: number): void {
    this.syncInsets();
    this.globalView = false;
    const g = this.game;
    this.rig.target.set((tile % g.w) + 0.5, 0, ((tile / g.w) | 0) + 0.5);
    if (zoom) this.rig.zoom = Math.min(MAX_ZOOM, Math.max(this.rig.minZoom, Math.max(this.rig.zoom, zoom)));
    this.rig.update();
  }

  pan(dx: number, dy: number): void {
    this.syncInsets();
    this.globalView = false;
    this.rig.pan(dx, dy);
  }

  zoomAt(sx: number, sy: number, factor: number): void {
    this.syncInsets();
    this.globalView = false;
    this.rig.zoomAt(sx, sy, factor);
  }

  zoomBy(factor: number): void {
    this.syncInsets();
    this.globalView = false;
    this.rig.zoomAt(this.rig.centerX, this.rig.centerY, factor);
  }

  rotate(dYaw: number, dPitch: number): void {
    this.syncInsets();
    this.globalView = false;
    this.rig.rotate(dYaw, dPitch);
  }

  resetOrientation(): void {
    this.syncInsets();
    this.rig.yaw = 0;
    this.rig.pitch = DEFAULT_PITCH;
    if (this.globalView) this.applyFit();
    else this.rig.update();
  }

  viewport() {
    const r = this.rig;
    const { left, top, right, bottom } = r.insets;
    const x = r.width - right, y = r.height - bottom;
    return [[left, top], [x, top], [x, y], [left, y]].map(([u, v]) => {
      const p = r.groundAt(u, v, r.target.y) ?? r.target;
      return { x: p.x, z: p.z };
    });
  }

  tileToScreen(tile: number): { x: number; y: number } | null {
    if (tile < 0 || tile >= this.game.N) return null;
    const x = tile % this.game.w + 0.5;
    const z = Math.floor(tile / this.game.w) + 0.5;
    const p = new THREE.Vector3(x, Math.max(0, this.field.at(x, z)), z).project(this.rig.camera);
    if (Math.abs(p.z) > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
    return { x: (1 + p.x) * this.rig.width / 2, y: (1 - p.y) * this.rig.height / 2 };
  }

  screenToTile(sx: number, sy: number, buildings = false): number {
    this.syncInsets();
    if (buildings) {
      const tile = this.entities.pickBuilding(this.rig.rayAt(sx, sy));
      if (tile >= 0) return tile;
    }
    const p = this.rig.pick(sx, sy);
    if (!p) return -1;
    const { w, h } = this.game;
    const x = Math.floor(p.x);
    const z = Math.floor(p.z);
    if (x < 0 || z < 0 || x >= w || z >= h) return -1;
    return z * w + x;
  }

  // ───────────── événements relayés ─────────────
  resync(): void {
    this.territory.invalidate();
    this.scarVersion = -1;
    this.structLen = -1;
    this.clearedStructs.clear();
    this.fellVersion = -1;
    this.seaPreview = null;
  }

  clearImpactTrees(x: number, y: number, radius: number): void {
    this.trees.clear(x + 0.5, y + 0.5, radius);
  }
  addEffect(kind: 'explosion' | 'intercept', x: number, y: number, r: number, nuke?: NukeType, missile?: number): void {
    this.entities.addEffect(kind, x, y, r, nuke, missile);
    if (kind === 'explosion' && nuke && r > 0) {
      this.debris.scatter(x + 0.5, y + 0.5, r);
      this.uni.uImpact.value.set(x + 0.5, y + 0.5, r, 0);
      this.clearImpactTrees(x, y, r);
    }
  }
  addShot(x1: number, y1: number, x2: number, y2: number, sunk: boolean): void {
    this.entities.addShot(x1, y1, x2, y2, sunk);
  }
  addFloat(x: number, y: number, text: string, color?: string): void {
    this.entities.addFloat(x, y, text, color);
  }

  // ───────────── dessin ─────────────
  private updateZones(): void {
    const g = this.game;
    const z = this.uni.uZone.value;
    const me = g.human.id;
    const hx = this.hoverTile >= 0 ? this.hoverTile % g.w : -99;
    const hy = this.hoverTile >= 0 ? (this.hoverTile / g.w) | 0 : -99;
    const near = Math.max(1, 14 / Math.max(this.rig.zoom, 0.1));
    const aiming = this.preview.kind === 'nuke' || this.preview.kind === 'build' && this.preview.type === 'amd';
    this.ceiling.visible = false;
    const showCeiling = (x: number, y: number, level: number, friendly: boolean) => {
      this.ceiling.visible = true;
      this.ceiling.position.set(x + .5, Math.max(0, this.field.at(x + .5, y + .5)) + .6, y + .5);
      this.ceiling.scale.set(samRadius(level), samHeight(level), samRadius(level));
      this.ceiling.material.color.setHex(friendly ? 0x84f6ff : 0xffb073);
    };
    if (this.preview.kind === 'build' && this.preview.type === 'amd' && this.hoverTile >= 0)
      showCeiling(hx, hy, 1, true);
    const zones = [];
    for (const s of g.structures) {
      if (!s.alive || s.progress < 1) continue;
      const distance = (s.x - hx) ** 2 + (s.y - hy) ** 2;
      const hover = distance < near * near || this.hoverTile === s.tile;
      if (s.type === 'amd' && (aiming || hover || g.missiles.some((m) =>
        m.response?.x === s.x && m.response.y === s.y || (m.tx - s.x) ** 2 + (m.ty - s.y) ** 2 <= samRadius(s.level) ** 2))) {
        const friendly = s.owner === me || g.areAllied(s.owner, me);
        if (hover && !this.ceiling.visible) showCeiling(s.x, s.y, s.level, friendly);
        zones.push({ s, distance, radius: samRadius(s.level), code: !s.siloStock ? 5 : friendly ? 3 : 4 });
      } else if (s.type === 'battery' && hover) zones.push({ s, distance, radius: batteryRange(s.level), code: 2 });
      else if (s.type === 'shelter' && (hover || this.preview.kind === 'build' && this.preview.type === 'shelter' && s.owner === me))
        zones.push({ s, distance, radius: SHELTER_RADIUS, code: 1 });
    }
    for (const ship of g.cruisers) {
      const s = g.boatPos(ship);
      const distance = (s.x - hx) ** 2 + (s.y - hy) ** 2;
      if (distance < near * near || ship.id === this.selectedCruiser) {
        zones.push({ s, distance, radius: CRUISER.radius, code: ship.owner === me || g.areAllied(ship.owner, me) ? 3 : 4 });
      }
    }
    if (zones.length > MAX_ZONES) zones.sort((a, b) => a.distance - b.distance);
    const n = Math.min(zones.length, MAX_ZONES);
    for (let i = 0; i < n; i++) {
      const { s, radius, code } = zones[i];
      z[i].set(s.x + 0.5, s.y + 0.5, radius, code);
    }
    this.uni.uZoneN.value = n;
  }

  /** Reporte la coupe et la repousse sur les arbres : seules les tuiles dont le compte a changé sont touchées. */
  private syncFelled(): void {
    const g = this.game;
    if (this.fellVersion === g.fellVersion) return;
    this.fellVersion = g.fellVersion;
    for (const [i, shown] of this.shownFelled) {
      if (g.felled[i] === shown) continue;
      this.trees.setStanding(i, treeSlots(i) - g.felled[i]);
      if (g.felled[i]) this.shownFelled.set(i, g.felled[i]);
      else this.shownFelled.delete(i);
    }
    for (const i of g.felledTiles) {
      if (this.shownFelled.has(i)) continue;
      this.trees.setStanding(i, treeSlots(i) - g.felled[i]);
      this.shownFelled.set(i, g.felled[i]);
    }
  }

  /** Dégage les arbres autour des structures nouvelles : balayage toutes les 0.4 s ou quand la liste change de taille. */
  private clearForStructures(now: number): void {
    const list = this.game.structures;
    if (list.length === this.structLen && now - this.structScan < 0.4) return;
    this.structLen = list.length;
    this.structScan = now;
    for (const s of list) {
      if (!s.alive || this.clearedStructs.has(s.id)) continue;
      this.clearedStructs.add(s.id);
      this.trees.clear(s.x + 0.5, s.y + 0.5, 2.15);
    }
  }

  draw(interp: number): void {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - this.lastNow));
    this.lastNow = now;
    this.time = now;
    this.syncInsets();
    const rig = this.rig;
    rig.update();
    const g = this.game;
    const u = this.uni;
    const cam = rig.camera;

    if (this.scarVersion !== g.scarVersion) {
      applyScars(g.map, g.scars, this.field, this.terrainGeo, this.textures);
      this.scarVersion = g.scarVersion;
    }
    u.uImpact.value.w += dt;
    this.debris.update(dt);
    this.groundShadow.visible = this.sun.castShadow = rig.zoom >= 13;
    this.landmarks.update();
    u.uTime.value = now;
    u.uZoom.value = rig.zoom;
    const storm = g.storm;
    if (storm) u.uStorm.value.set(storm.x + .5, storm.y + .5, storm.radius);
    else u.uStorm.value.set(0, 0, 0);
    const near = rig.dist * 1.15 + 0.35 * this.maxDim;
    const far = near + this.maxDim + rig.dist * 0.8;
    this.fog.near = near;
    this.fog.far = far;
    u.uFogNear.value = near;
    u.uFogFar.value = far;
    // La couleur de brume des shaders est en sRGB d'affichage.
    const sc = this.fogSrgb.copy(this.fog.color).convertLinearToSRGB();
    u.uFogColor.value.set(sc.r, sc.g, sc.b);

    u.uHover.value.set(this.hoverTile >= 0 ? this.hoverTile % g.w : -1, this.hoverTile >= 0 ? (this.hoverTile / g.w) | 0 : -1);
    const pv = this.preview;
    if (pv.kind === 'none' || pv.tile < 0) u.uPrev.value.set(0, 0, 0, 0);
    else {
      u.uPrev.value.set((pv.tile % g.w) + 0.5, ((pv.tile / g.w) | 0) + 0.5, pv.radius, pv.kind === 'build' ? 1 : pv.type === 'strategic' ? 3 : 2);
      u.uPrevOk.value = pv.ok ? 1 : 0;
    }
    this.updateZones();
    this.routes.update(this.seaPreview);

    // Soleil et ciel suivent le point visé.
    const t = rig.target;
    this.sun.position.set(t.x + SUN_DIR.x * 300, t.y + SUN_DIR.y * 300, t.z + SUN_DIR.z * 300);
    this.sun.target.position.copy(t);
    this.sky.position.copy(cam.position);
    this.sky.scale.setScalar(cam.far * 0.8);

    this.territory.update(this.gl);
    // Une erreur dans le calque d'entités ne doit pas noircir la carte : on la signale une fois par message
    // (console et `window.__errs`, lu par les captures) et on réessaie à l'image suivante.
    try {
      this.entities.update(interp, dt, pv);
    } catch (e) {
      const msg = `EntityLayer.update : ${e instanceof Error ? e.message : String(e)}`;
      if (!this.entityErrors.has(msg)) {
        this.entityErrors.add(msg);
        console.error(msg, e);
        window.__errs?.push(msg);
      }
    }
    this.clearForStructures(now);
    this.syncFelled();
    this.trees.update(rig.zoom, t.x, t.z, rig.dist);
    this.labels.update(rig.zoom, rig.height, cam, (id) => this.territory.isAlly(id),
      this.preview.kind !== 'none' ? this.preview.tile : this.hoverTile, this.markerBoxes);
    this.gl.render(this.scene, cam);
  }

  dispose(): void {
    try {
      this.entities.dispose();
    } catch (e) {
      console.error(e);
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}

/** Rectangle des terres émergées (tuiles), marge de 2 tuiles, borné à la carte. */
function landBox(game: Game): { x0: number; z0: number; x1: number; z1: number } {
  const { w, h } = game;
  const t = game.map.terrain;
  let x0 = w;
  let x1 = -1;
  let z0 = h;
  let z1 = -1;
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      if (t[z * w + x] < Terrain.Plains) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
  }
  if (x1 < 0) return { x0: 0, z0: 0, x1: w, z1: h };
  return { x0: Math.max(0, x0 - 2), z0: Math.max(0, z0 - 2), x1: Math.min(w, x1 + 3), z1: Math.min(h, z1 + 3) };
}
