import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Game } from '../src/game/game';
import { arcHeight, TPS } from '../src/game/constants';
import { flightCurve, FlightTrails } from '../src/render/trails';
import { buildRes } from '../src/ui/snapshot';
import { lesson } from '../src/ui/tutorial';

function practice() {
  const g = new Game({ width: 320, height: 200, seed: 42, mapType: 'mixed', campaign: true,
    difficulty: 'easy', bots: 3, playerName: 'École', colorIndex: 0 });
  g.startPlay();
  g.human.credits += 1800;
  g.human.metal += 60;
  return g;
}

test('le parcours du tutoriel suit une expansion, une construction et un vrai changement de niveau', () => {
  const g = practice();
  const start = g.human.tiles;
  const sites = () => buildRes(g).strategy.sites;
  const step = (visited = false) => lesson(false, g.human.tiles - start, sites(), visited);
  assert.equal(lesson(true, 0, [], false), 1);
  assert.equal(step(), 2);
  assert.ok(g.attack(1, 0, .4).ok);
  for (let i = 0; i < 20; i++) g.update();
  assert.equal(step(), 3);
  const tile = g.human.tileList.find(t => g.canBuild(1, 'city', t).ok)!;
  assert.ok(g.build(1, 'city', tile).ok);
  assert.equal(step(), 4);
  for (let i = 0; i < 9 * TPS; i++) g.update();
  assert.ok(sites()[0].canUpgrade);
  assert.ok(g.upgrade(1, sites()[0].id).ok);
  assert.equal(step(), 4);
  for (let i = 0; i < 7 * TPS; i++) g.update();
  assert.equal(step(), 5);
  assert.equal(step(true), 6);
});

test('la gestion inclut les bâtiments non urbains, exclut ceux des adversaires et suit leur capture', () => {
  const g = practice();
  const t = g.human.tileList.find(i => g.canBuild(1, 'bastion', i).ok)!;
  assert.ok(g.build(1, 'bastion', t).ok);
  const site = buildRes(g).strategy.sites[0];
  assert.equal(site.type, 'bastion');
  assert.equal(site.canUpgrade, false);
  assert.equal(site.income, 0);
  for (let i = 0; i < TPS * 20; i++) g.update();
  assert.ok(g.upgrade(1, site.id).ok);
  g.setOwner(t, 2);
  assert.ok(!buildRes(g).strategy.sites.some(s => s.id === site.id));
  assert.equal(g.canUpgrade(1, site.id).ok, false);
});

test('le sillage couvre la courbe depuis le départ et libère son tampon en fin de scène', () => {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(200, 300, 100);
  const path = flightCurve({ heightAt: () => 0, zoom: 4 }, 0, 0, 400, 0, 'haute');
  const trail = new FlightTrails(scene);
  trail.begin(1);
  trail.add(camera, .5, 0xff932d, path);
  trail.end();
  const mesh = scene.children[0] as THREE.Mesh;
  const positions = mesh.geometry.getAttribute('position');
  const count = mesh.geometry.drawRange.count;
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < count; i++) {
    min = Math.min(min, positions.getX(i));
    max = Math.max(max, positions.getX(i));
    assert.ok(Number.isFinite(positions.getY(i)));
  }
  assert.ok(min < 1 && max > 399);
  assert.equal(path(.5, new THREE.Vector3()).y, .6 + arcHeight(400, 'haute', .5));
  trail.begin(0);
  trail.end();
  assert.equal(mesh.visible, false);
  trail.dispose();
  assert.equal(scene.children.length, 0);
});
