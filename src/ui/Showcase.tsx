import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BUILDINGS, BUILDING_TYPES } from '../game/constants';
import { BuildingArt } from './BuildingArt';
import { BENEFIT, maxLevel } from '../game/upgrades';
import { animatePart, buildStructureModels, GB } from '../render/models';

const levels = ['I', 'II', 'III', 'IV', 'V', 'VI'];

/** Socle du diorama, couronne graduée et petite ceinture de conifères. */
function plinth() {
  const b = new GB();
  b.cyl(0, -0.5, 0, 2.37, 2.14, 0.26, 0x142933, 80);
  b.cyl(0, -0.24, 0, 2.402, 2.402, 0.054, 0xffae51, 80);
  b.cyl(0, -0.2, 0, 2.32, 2.39, 0.18, 0x354752, 80);
  b.cyl(0, -0.02, 0, 2.26, 2.29, 0.09, 0x55666a, 80);
  b.cyl(0, 0.07, 0, 1.86, 1.9, 0.052, 0x35424d, 72);
  for (let i = 0; i < 120; i++) {
    const a = i * Math.PI / 60;
    const c = Math.cos(a), s = Math.sin(a);
    b.box(c * 2.16, 0.07, s * 2.16, i % 5 ? 0.055 : 0.16, 0.01, 0.021, i % 5 ? 0x9ca9a6 : 0xffc674, [0, -a, 0]);
    if (i % 3 === 0) b.box(c * 1.75, 0.125, s * 1.75, 0.024, 0.008, 0.126, 0xdad7c3, [0, -a, 0]);
    if (i % 4 === 0 && s < 0.42) {
      const h = 0.29 + 0.34 * Math.sin(i * 5.3) ** 2;
      for (let j = 0; j < 3; j++) b.cyl(1.97 * c, 0.12 + h * j * 0.21, 1.97 * s, 0, h * (0.32 - j * 0.045), h * 0.58, [0x17493d, 0x287562, 0x6ba586][j], 7);
    }
  }
  return b.build();
}

/** Le quai du port s’avance au-dessus de l’eau, y compris dans la galerie. */
function harborWater() {
  const b = new GB();
  b.hull([[-1.28, 0.4], [1.28, 0.4], [1.28, 1.28], [0.94, 1.7], [0.5, 1.86],
    [0, 1.93], [-0.5, 1.86], [-0.94, 1.7], [-1.28, 1.28]], 0.126, 0.17, 0x16749a);
  for (let i = 0; i < 10; i++) {
    b.box(Math.sin(i * 5) * 0.3, 0.17, 0.74 + i * 0.114, 0.16 + (i % 3) * 0.061,
      0.014, 0.033, i % 3 ? 0x37b8bd : 0xabeedc);
  }
  return b.build();
}

export function Showcase({ color }: { color: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [index, select] = useState(0);
  const [selectedLevel, setLevel] = useState(3);
  const type = BUILDING_TYPES[index];
  const level = Math.min(maxLevel(type), selectedLevel);
  const options = useRef({ type, level, color });
  useEffect(() => { options.current = { type, level, color }; }, [type, level, color]);
  useEffect(() => {
    const el = canvas.current!;
    const gl = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: true });
    gl.setPixelRatio(Math.min(2, devicePixelRatio));
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFShadowMap;
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 60);
    const sun = new THREE.DirectionalLight(0xffe9cf, 2.78);
    sun.position.set(-4, 6, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: .1, far: 16 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.009;
    sun.shadow.bias = -0.00018;
    const edge = new THREE.DirectionalLight(0x82e9ff, 2.1);
    edge.position.set(2, 1.5, -5);
    scene.add(sun, edge, new THREE.HemisphereLight(0xe4f6ff, 0x9195af, 1.65));
    const surface = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.12, roughness: 0.62 });
    const team = surface.clone();
    const stage = new THREE.Mesh(plinth(), surface);
    stage.receiveShadow = true;
    scene.add(stage);
    const water = new THREE.Mesh(harborWater(), surface);
    water.receiveShadow = true;
    stage.add(water);
    const models = buildStructureModels(false);
    const pieces = BUILDING_TYPES.flatMap((key) => models[key].parts.map((part) => {
      const mesh = new THREE.Mesh(part.geo, part.team ? team : surface);
      mesh.castShadow = mesh.receiveShadow = true;
      stage.add(mesh);
      return { mesh, key, part, scale: 0 };
    }));
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let angle = -0.56, drag = false, prev = 0;
    el.onpointerdown = (e) => { drag = true; prev = e.clientX; el.setPointerCapture(e.pointerId); };
    el.onpointermove = (e) => {
      if (drag) angle += (e.clientX - prev) * 0.013;
      prev = e.clientX;
    };
    el.onlostpointercapture = () => { drag = false; };
    let needsSize = true;
    const observer = new ResizeObserver(() => { needsSize = true; });
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const half = Math.max(2.84, 2.58 * h / w);
      Object.assign(camera, { left: -half * w / h, right: half * w / h, top: half, bottom: -half });
      camera.updateProjectionMatrix();
      gl.setSize(w, h, false);
      needsSize = false;
    };
    observer.observe(el);
    const offset = new THREE.Vector3();
    let last = 0;
    gl.setAnimationLoop((now) => {
      if (now - last < 30 || document.hidden) return;
      if (needsSize) resize();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!drag && !reduced) angle += dt * 0.09;
      stage.rotation.y = angle;
      const o = options.current;
      team.color.setStyle(o.color);
      water.visible = o.type === 'port';
      const skyline = o.type === 'city' && o.level >= 3;
      const center = skyline ? 1.29 : 0.64;
      const zoom = skyline ? 0.89 : 1;
      if (camera.zoom !== zoom) {
        camera.zoom = zoom;
        camera.updateProjectionMatrix();
      }
      camera.position.set(0, 5 + center, 8);
      camera.lookAt(0, center, 0);
      for (const piece of pieces) {
        const { mesh, part, key } = piece;
        mesh.visible = key === o.type && (part.tier ?? 1) <= o.level;
        if (!mesh.visible) { piece.scale = 0; continue; }
        piece.scale = reduced ? 1 : Math.min(1, piece.scale + dt * 2.6);
        mesh.scale.y = THREE.MathUtils.smoothstep(piece.scale, 0, 1);
        animatePart(part.name, reduced ? 0 : now / 1000, 0, mesh.rotation, offset.set(0, 0, 0));
        mesh.position.set(...part.pivot).add(offset);
        mesh.position.y = mesh.position.y * mesh.scale.y + 0.11;
      }
      gl.render(scene, camera);
    });
    return () => {
      observer.disconnect();
      el.onpointerdown = el.onpointermove = el.onlostpointercapture = null;
      gl.setAnimationLoop(null);
      for (const p of pieces) p.mesh.geometry.dispose();
      water.geometry.dispose();
      stage.geometry.dispose();
      surface.dispose();
      team.dispose();
      sun.shadow.dispose();
      gl.dispose();
      gl.forceContextLoss();
    };
  }, []);
  const cycle = (n: number) => select((i) => (i + n + BUILDING_TYPES.length) % BUILDING_TYPES.length);
  return <div className="catalog">
    <aside className="card">
      <div className="card-head"><h2>Bâtiments</h2></div>
      <div className="model-list">
        {BUILDING_TYPES.map((t, i) => <button key={t} aria-pressed={i === index} onClick={() => select(i)}>
          <BuildingArt type={t}/>{BUILDINGS[t].name}
        </button>)}
      </div>
    </aside>
    <section className="showcase card">
      <div className="studio"><span>Glissez pour faire pivoter</span><span>0{index + 1} / 09</span></div>
      <canvas ref={canvas} aria-label="Maquette 3D du bâtiment, glissez pour la faire pivoter" />
      <div className="model-controls">
        <button aria-label="Bâtiment précédent" onClick={() => cycle(-1)}>‹</button>
        <div>
          <h2>{BUILDINGS[type].name}</h2>
          <div className="tiers"><span>Niveau</span>{levels.slice(0, maxLevel(type)).map((text, i) => <button key={text} aria-pressed={i + 1 === level} onClick={() => setLevel(i + 1)} aria-label={'Niveau ' + text}>{text}</button>)}</div>
          <p>{level === 1 ? BUILDINGS[type].desc : BENEFIT[type] + ' par palier'}</p>
        </div>
        <button aria-label="Bâtiment suivant" onClick={() => cycle(1)}>›</button>
      </div>
    </section>
  </div>;
}
