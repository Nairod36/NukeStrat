import * as THREE from 'three';
import type { SceneCtx } from './api';

const LIMIT = 320;
interface Chunk {
  x: number; y: number; z: number;
  dx: number; dy: number; dz: number;
  size: number; spin: number; age: number;
}

/** Gravats instanciés. Les fragments rebondissent sur le nouveau relief puis retombent en poussière. */
export class Debris {
  private parts: Chunk[] = [];
  private mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1), new THREE.MeshStandardMaterial({
    roughness: 0.96, flatShading: true,
  }), LIMIT);
  private obj = new THREE.Object3D();

  constructor(private ctx: SceneCtx) {
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    const palette = [0x4e3e39, 0x867364, 0x352f30, 0xbcb2a2].map((c) => new THREE.Color(c));
    for (let i = 0; i < LIMIT; i++) this.mesh.setColorAt(i, palette[i % palette.length]);
    ctx.scene.add(this.mesh);
  }

  scatter(x: number, z: number, radius: number) {
    const y = Math.max(0, this.ctx.heightAt(x, z));
    for (let i = 0; i < 80; i++) {
      const a = i * 2.4, speed = radius * (0.25 + 0.66 * Math.random());
      const dx = Math.cos(a) * speed, dz = Math.sin(a) * speed;
      if (this.parts.length >= LIMIT) this.parts.shift();
      this.parts.push({ x: x + dx * 0.3, y: y + 0.25, z: z + dz * 0.3, dx, dy: 3 + Math.random() * 8, dz,
        size: radius * (0.009 + 0.019 * Math.random()), spin: Math.random() * 12 - 6, age: 0 });
    }
  }

  update(dt: number) {
    const { mesh, obj, parts } = this;
    if (!parts.length) return;
    let n = 0;
    for (const p of parts) {
      p.age += dt;
      if (p.age >= 8) continue;
      p.x += p.dx * dt;
      p.z += p.dz * dt;
      p.dy -= 14 * dt;
      p.y += p.dy * dt;
      const floor = this.ctx.heightAt(p.x, p.z) + 0.5 * p.size;
      if (p.y < floor) {
        p.y = floor;
        p.dy = Math.max(0, -p.dy * 0.23);
        p.dx *= 0.62; p.dz *= 0.62; p.spin *= 0.68;
      }
      obj.position.set(p.x, p.y, p.z);
      obj.rotation.set(p.age * p.spin, p.spin, p.age * 0.6 * p.spin);
      const size = p.size * Math.min(1, (8 - p.age) / 2);
      obj.scale.set(size, size * 0.56, size * 1.4);
      obj.updateMatrix();
      mesh.setMatrixAt(n, obj.matrix);
      parts[n++] = p;
    }
    parts.length = mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.ctx.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
