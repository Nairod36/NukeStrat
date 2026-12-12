import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Game } from '../src/game/game';
import { ARCS, Res, Terrain } from '../src/game/constants';
import type { NukeType } from '../src/game/constants';
import { execute, fingerprint, validCommand } from '../src/net/protocol';
import { buildTop } from '../src/ui/snapshot';
import { flightCurve } from '../src/render/trails';
import { applyScars, buildGeometry, buildTextures, HeightField } from '../src/render/terrain';
import { landRegions } from '../src/game/map';

function game(local = 1) {
  const g = new Game({
    width: 320, height: 200, seed: 42, mapType: 'mixed', difficulty: 'normal', playerName: 'A', bots: 0,
    seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }],
  }, local);
  g.startPlay();
  return g;
}

function impact(g: Game, t: number, type: NukeType = 'tactical') {
  const tx = t % g.w, ty = Math.floor(t / g.w);
  g.missiles.push({ id: 937, type, owner: 2, sx: tx, sy: ty, tx, ty, dist: 0, traveled: 0 });
  g.update();
}

test('la courbe garde les extrémités, sépare la salve et change de hauteur', () => {
  const ctx = { zoom: 8, heightAt: () => 1 };
  const peaks = ARCS.map(arc => {
    const path = flightCurve(ctx, 10, 70, 110, 70, arc, 1);
    assert.deepEqual(path(0, new Vector3()).toArray(), [10, 1.6, 70]);
    assert.deepEqual(path(1, new Vector3()).toArray(), [110, 1.6, 70]);
    const p = path(0.5, new Vector3());
    assert.ok(p.z > 70);
    return p.y;
  });
  assert.ok(peaks[1] > peaks[0] && peaks[0] > peaks[2]);
});

test('la salve utilise les silos annoncés et seul le pays visé reçoit une alerte', () => {
  const a = game(1), b = game(2);
  for (const g of [a, b]) {
    const p = g.players[1]!, tile = g.players[2]!.spawnTile;
    p.credits = p.metal = p.uranium = 100000;
    for (let i = 0; i < 2; i++) {
      const t = p.tileList.find(t => g.canBuild(1, 'silo', t).ok)!;
      assert.ok(g.build(1, 'silo', t).ok);
      const s = g.structures[i];
      s.progress = 1;
      s.siloStock = 2;
    }
    const before = fingerprint(g);
    const sources = g.salvoSources(1, tile, 3).map(s => s.tile);
    assert.equal(new Set(sources).size, 2);
    assert.equal(fingerprint(g), before);
    const cmd = { kind: 'launch', type: 'strategic', arc: 'haute', tile, count: 3 } as const;
    for (const arc of ['unknown', -1, null, [], {}, true]) assert.ok(!validCommand({ ...cmd, arc }, g));
    assert.ok(validCommand(cmd, g) && execute(g, 1, cmd).ok);
    assert.deepEqual(g.missiles.map(m => m.sx + m.sy * g.w), sources);
    assert.ok(g.missiles.every(m => m.arc === 'haute' && m.target === 2));
    assert.equal(g.events.filter(e => e.kind === 'launch' && e.target === 2).length, 1);
    g.setOwner(tile, 0);
  }
  assert.equal(fingerprint(a), fingerprint(b));
  assert.equal(buildTop(a).threat, null);
  const incoming = buildTop(b);
  assert.equal(incoming.onMe, 3);
  assert.equal(incoming.threat?.type, 'strategic');
  assert.ok(incoming.threat!.seconds > 0);
  for (let i = 0; i < 200 && a.missiles.length; i++) { a.update(); b.update(); }
  assert.equal(buildTop(b).threat, null);
  assert.equal(fingerprint(a), fingerprint(b));
});

function offensive() {
  const g = game();
  // Terrain uniforme et réserve éloignée pour isoler les pertes de l'offensive.
  g.map.terrain.fill(Terrain.Plains);
  const p = g.human;
  const remote = p.spawnTile < g.N / 2 ? g.N - 1 : 0;
  g.setOwner(remote, 1);
  p.troops = 9000;
  assert.ok(g.attack(1, 0, 1, p.spawnTile + 60).ok);
  return g;
}

test('les pertes au front dépendent de sa position réelle, sans remboursement au rappel', () => {
  const control = offensive();
  control.update();
  const { front, troops } = control.attacks[0];
  const a = offensive();
  impact(a, front!);
  assert.ok(Math.abs(a.attacks[0].troops - troops * 0.1) < 1e-6);
  assert.ok(a.events.some(e => e.kind === 'frontLoss' && e.attacker === 1 && e.lost === Math.round(troops * 0.9)));
  const total = a.totalTroops(1);
  assert.ok(a.retreat(1, a.attacks[0].id).ok);
  assert.equal(a.human.troops, total);
  const h = offensive();
  impact(h, front!, 'strategic');
  assert.equal(h.attacks.length, 0);
  assert.equal(h.deployedTroops(1), 0);
  const remote = offensive();
  impact(remote, remote.attacks[0].focus!);
  assert.equal(remote.deployedTroops(1), troops);
  const edge = offensive();
  impact(edge, front! + 11);
  assert.ok(edge.deployedTroops(1) > troops * 0.5 && edge.deployedTroops(1) < troops);
});

test('une brèche relie deux mers et sépare un isthme, avec terrain et navigation concordants', () => {
  const g = game();
  const { map, w } = g;
  const center = 100 * w + 160;
  map.terrain.fill(Terrain.Water);
  map.elev.fill(-0.2);
  for (let y = 0; y < g.h; y++) for (let x = 158; x <= 162; x++) {
    map.terrain[y * w + x] = Terrain.Plains;
    map.elev[y * w + x] = 0.04;
  }
  g.relays.splice(0, 3, center - 60 * w, center + 40 * w, center + 80 * w);
  const left = center - 50, right = center + 50;
  map.terrain[left] = map.terrain[right] = Terrain.Plains;
  map.elev[left] = map.elev[right] = 0.1;
  Object.assign(map, landRegions(w, g.h, map.terrain));
  const before = map.landTiles;
  assert.equal(map.landmass[center + 15 * w], map.landmass[center - 15 * w]);
  g.setOwner(left, 1); g.setOwner(right, 2);
  map.surfRes[center] = Res.Oil;
  g.setOwner(center, 1);
  const field = new HeightField(w, g.h, map);
  const geo = buildGeometry(map, field), tex = buildTextures(map, field);
  assert.ok(field.y[center] > 0);
  impact(g, center);
  assert.ok(map.landTiles < before);
  assert.equal(map.terrain[center], Terrain.Water);
  assert.equal(map.surfRes[center], Res.None);
  assert.equal(g.rad[center], 0);
  assert.equal(g.owner[center], 0);
  assert.equal(map.spawnable[center], 0);
  assert.equal(map.landmass[center], -1);
  assert.notEqual(map.landmass[center + 15 * w], map.landmass[center - 15 * w]);
  assert.equal(g.seaId[left + 1], g.seaId[right - 1]);
  assert.ok(g.seaId[center] >= 0);
  assert.ok(g.coastLand.every(t => map.coast[t] === 1 && g.isLand(t)));
  const crossing = g.canSendBoat(1, right).path;
  assert.ok(crossing && crossing.length > 90 && crossing.every(t => !g.isLand(t)));
  assert.ok(crossing.some(t => t % w === 160));
  assert.ok(g.relays.every(t => g.isLand(t)));
  applyScars(map, g.scars, field, geo, tex);
  assert.ok(field.y[center] < 0);
  const info = tex.info.image.data as Uint8Array;
  assert.equal(info[4 * center + 1], 0);
  assert.equal(info[4 * center + 2], Terrain.Water * 42);
  assert.equal(info[4 * center + 3], 255);
  geo.dispose(); tex.info.dispose(); tex.base.dispose(); tex.height.dispose();
});

test('le cratère intérieur reste sec et les relais ne disparaissent pas sous la mer', () => {
  const g = game(), t = 100 * g.w + 160;
  g.map.terrain.fill(Terrain.Plains);
  g.map.elev.fill(0.02);
  impact(g, t);
  assert.equal(g.scars[t], 255);
  assert.ok(g.isLand(t));
  g.map.terrain[t - 1] = Terrain.Water;
  g.relays[0] = t;
  impact(g, t, 'strategic');
  assert.ok(g.isLand(t));
  assert.ok(!g.isLand(t + 1));
  assert.equal(g.map.coast[t], 1);
});

test('une flotte déjà en mer ne conquiert pas une plage qui a été submergée', () => {
  const g = game();
  const start = g.coastLand.find(t => !g.owner[t])!;
  g.setOwner(start, 1);
  const target = g.coastLand.find(t => !g.owner[t] && (g.canSendBoat(1, t).path?.length ?? 0) > 40)!;
  assert.ok(g.sendBoat(1, target, 0.5).ok);
  const boat = g.boats[0], beach = boat.target;
  assert.ok(!g.relays.includes(beach));
  g.map.elev[beach] = 0.01;
  impact(g, beach);
  assert.ok(!g.isLand(beach));
  assert.equal(g.boats.length, 1);
  boat.pos = boat.path.length - 1.1;
  const before = g.human.troops;
  g.update();
  assert.equal(g.owner[beach], 0);
  assert.equal(g.boats.length, 0);
  assert.equal(g.attacks.length, 0);
  assert.ok(g.human.troops >= before + boat.troops);
});
