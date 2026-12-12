import * as THREE from 'three';
import type { SceneCtx } from './api';

function route(color: number) {
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false,
    uniforms: { tint: { value: new THREE.Color(color) }, phase: { value: 0 }, zoom: { value: 1 } },
    vertexShader: `
      attribute float lineDistance;
      varying float distanceAlong;
      void main() {
        distanceAlong = lineDistance;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      varying float distanceAlong;
      uniform float phase, zoom;
      uniform vec3 tint;
      void main() {
        float dash = fract(distanceAlong * zoom / 14. - phase);
        gl_FragColor = vec4(tint, mix(0.25, 1., step(dash, .58)));
        #include <colorspace_fragment>
      }`,
  });
  const line = new THREE.Line(new THREE.BufferGeometry(), mat);
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 36),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthTest: false, depthWrite: false }));
  marker.rotation.x = -Math.PI / 2;
  marker.renderOrder = line.renderOrder = 16;
  const hull = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 36, 1, 0.1, Math.PI * 1.9), marker.material);
  hull.rotation.x = -Math.PI / 2;
  hull.renderOrder = 16;
  return { line, marker, hull, path: [] as number[] };
}

/** Géométries conservées tant que la destination ne change pas. */
export class SeaRoutes {
  private routes = new Map<number, ReturnType<typeof route>>();
  constructor(private ctx: SceneCtx) {}

  update(preview: number[] | null) {
    const { game, zoom, time } = this.ctx;
    for (const { line, marker, hull } of this.routes.values()) line.visible = marker.visible = hull.visible = false;
    for (const b of game.boats) {
      if (b.owner === game.human.id) this.show(b.id, b.path, b.pos, b.returning ? 0x79ffb9 : 0x88eaff);
    }
    if (preview) this.show(-1, preview, 0, 0xffdf8b);
    for (const [id, { line, marker }] of this.routes) {
      if (!line.visible && id !== -1) { this.remove(id); continue; }
      line.material.uniforms.phase.value = time * 0.9;
      line.material.uniforms.zoom.value = zoom;
      marker.scale.setScalar(Math.max(0.7, (8 + 1.5 * Math.sin(time * 4)) / zoom));
    }
  }

  private show(id: number, path: number[], pos: number, color: number) {
    const { scene, game } = this.ctx;
    let r = this.routes.get(id);
    if (!r) {
      this.routes.set(id, r = route(color));
      scene.add(r.line, r.marker, r.hull);
    }
    const { line, marker, hull } = r;
    if (r.path !== path) {
      r.path = path;
      const points = path.map((t) => new THREE.Vector3(t % game.w + 0.5, 0.2, Math.floor(t / game.w) + 0.5));
      line.geometry.dispose();
      line.geometry = new THREE.BufferGeometry().setFromPoints(points);
      line.computeLineDistances();
      line.material.uniforms.tint.value.setHex(color);
      marker.material.color.setHex(color);
      marker.position.copy(points[points.length - 1]);
    }
    line.geometry.setDrawRange(Math.floor(pos), path.length - Math.floor(pos));
    line.visible = marker.visible = true;
    if (id !== -1) {
      hull.visible = true;
      const p = game.boatPos({ path, pos });
      hull.position.set(p.x + 0.5, 0.2, p.y + 0.5);
      hull.scale.setScalar(Math.max(0.93, 8.5 / this.ctx.zoom));
    }
  }

  private remove(id: number) {
    const { line, marker, hull } = this.routes.get(id)!;
    this.ctx.scene.remove(hull);
    hull.geometry.dispose();
    for (const obj of [line, marker]) {
      this.ctx.scene.remove(obj);
      obj.geometry.dispose();
      obj.material.dispose();
    }
    this.routes.delete(id);
  }

  dispose() {
    for (const id of this.routes.keys()) this.remove(id);
  }
}
