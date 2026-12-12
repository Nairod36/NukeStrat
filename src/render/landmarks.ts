import * as THREE from 'three';
import type { SceneCtx } from './api';

/** Balises lisibles à l'échelle de la carte, ancrées au relief en vue rapprochée. */
export class Landmarks {
  private core = new THREE.OctahedronGeometry(0.64);
  private hoop = new THREE.TorusGeometry(1, 0.06, 6, 40);
  private base = new THREE.CylinderGeometry(0.64, 0.98, 0.6, 8);
  private metal = new THREE.MeshStandardMaterial({ color: 0x294453, metalness: 0.35, roughness: 0.46 });
  private markers;

  constructor(private ctx: SceneCtx) {
    this.markers = ctx.game.relays.map((tile) => {
      const group = new THREE.Group();
      const glow = new THREE.MeshBasicMaterial();
      const crystal = new THREE.Mesh(this.core, glow);
      const ring = new THREE.Mesh(this.hoop, glow);
      const base = new THREE.Mesh(this.base, this.metal);
      base.castShadow = true;
      group.add(base, crystal, ring);
      ctx.scene.add(group);
      return { tile, group, glow, crystal, ring };
    });
  }

  update() {
    const { game, zoom, time, heightAt } = this.ctx;
    for (const [i, m] of this.markers.entries()) {
      const x = m.tile % game.w + 0.5;
      const z = Math.floor(m.tile / game.w) + 0.5;
      const owner = game.player(game.owner[m.tile]);
      const phase = time * 1.65 + i;
      m.glow.color.setStyle(owner?.cssColor ?? '#ffe197');
      m.group.position.set(x, heightAt(x, z) + 0.15, z);
      m.group.scale.setScalar(THREE.MathUtils.clamp(10 / zoom, 1, 9));
      m.crystal.position.y = 1.55 + Math.sin(phase) * 0.14;
      m.crystal.rotation.y = phase * 0.55;
      m.crystal.scale.y = 1.45;
      m.ring.position.y = m.crystal.position.y;
      m.ring.rotation.set(1.05, 0.25, phase, 'ZXY');
    }
  }

  dispose() {
    for (const m of this.markers) {
      this.ctx.scene.remove(m.group);
      m.glow.dispose();
    }
    for (const r of [this.core, this.hoop, this.base, this.metal]) r.dispose();
  }
}
