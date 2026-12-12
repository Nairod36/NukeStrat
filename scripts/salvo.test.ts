import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game/game';
import { NUKES, SILO_COOLDOWN, TPS, Terrain } from '../src/game/constants';
import { advance, execute, fingerprint, validCommand } from '../src/net/protocol';
import { buildActions } from '../src/ui/snapshot';

function setup(pid = 1) {
  const g = new Game({
    width: 320, height: 200, seed: 42, mapType: 'mixed', difficulty: 'normal', playerName: 'A', bots: 0,
    seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }],
  }, pid);
  g.startPlay();
  const p = g.players[1]!;
  p.credits = p.metal = p.uranium = 100000;
  assert.ok(g.build(1, 'silo', p.spawnTile).ok);
  assert.equal(g.canLaunch(1, 'tactical', 0).ok, false);
  for (let i = 0; i < 16 * TPS; i++) g.update();
  return g;
}

test('trois tirs immédiats et recharge progressive sans perdre le temps acquis', () => {
  const g = setup();
  const p = g.human;
  const target = p.spawnTile > g.N / 2 ? 0 : g.N - 1;
  assert.ok(execute(g, 1, { kind: 'launch', type: 'tactical', tile: target }).ok);
  for (let i = 0; i < 17; i++) g.update();
  assert.ok(g.launchNuke(1, 'strategic', target, 2).ok);
  assert.equal(g.missiles.length, 3);
  assert.equal(p.nukesLaunched, 3);
  assert.deepEqual(g.siloStatus(1), { ready: 0, capacity: 3, reload: SILO_COOLDOWN - 17 });
  assert.equal(buildActions(g).nuke.tactical.disabled, true);
  assert.equal(g.launchNuke(1, 'tactical', target).ok, false);
  for (let i = 17; i < SILO_COOLDOWN; i++) g.update();
  assert.equal(g.siloStatus(1).ready, 1);
  assert.ok(g.canLaunch(1, 'tactical', target).ok);
  assert.equal(g.canLaunch(1, 'tactical', target, 2).ok, false);
  for (let i = 0; i < SILO_COOLDOWN * 2 + 1; i++) g.update();
  assert.deepEqual(g.siloStatus(1), { ready: 3, capacity: 3, reload: 0 });
});

test('salve indivisible, même prix affiché et débité, commandes invalides refusées', () => {
  const g = setup();
  const p = g.human;
  const cmd = { kind: 'launch', type: 'strategic', tile: 5, count: 3 } as const;
  const price = buildActions(g, 3).nuke.strategic;
  assert.deepEqual([price.credits, price.metal, price.uranium], [42000, 150, 300]);
  for (const count of [0, -1, 1.5, 4, Infinity, NaN, '3', null]) {
    assert.equal(validCommand({ ...cmd, count }, g), false);
    assert.equal(g.launchNuke(1, cmd.type, cmd.tile, count as number).ok, false);
  }
  p.uranium = 299;
  const before = fingerprint(g);
  assert.equal(execute(g, 1, cmd).ok, false);
  assert.equal(fingerprint(g), before);
  p.uranium = price.uranium;
  p.metal = price.metal;
  p.credits = price.credits;
  assert.ok(validCommand(cmd, g) && execute(g, 1, cmd).ok);
  assert.deepEqual([p.credits, p.metal, p.uranium], [0, 0, 0]);
  assert.equal(new Set(g.missiles.map((m) => m.id)).size, 3);
  assert.equal(new Set(g.missiles.map((m) => m.tried)).size, 3);
});

test('salve commune à deux silos, cohérente pour les deux clients', () => {
  const a = setup(), b = setup(2);
  for (const g of [a, b]) {
    const t = g.owner.findIndex((_, i) => g.canBuild(1, 'silo', i).ok);
    assert.ok(g.build(1, 'silo', t).ok);
    g.structures[1].progress = 1;
    assert.ok(g.launchNuke(1, 'tactical', 0, 2).ok);
  }
  const cmd = { kind: 'launch', type: 'tactical', tile: 0, count: 3 } as const;
  for (const g of [a, b]) {
    advance(g, { kind: 'frame', tick: g.tick + 1, orders: [{ pid: 1, cmd }], left: [] });
    assert.equal(g.siloStatus(1).ready, 1);
    assert.equal(new Set(g.missiles.slice(2).map((m) => m.sx + m.sy * g.w)).size, 2);
  }
  assert.equal(fingerprint(a), fingerprint(b));
  assert.deepEqual(a.missiles, b.missiles);
});

for (const [type, r] of [['tactical', 13], ['strategic', 28]] as const) {
  test(type + ' · dégâts au-delà de l’ancien rayon, limite exacte et effet visuel concordant', () => {
    const g = setup();
    assert.equal(NUKES[type].radius, r);
    const x = 160, y = 100, t = y * g.w + x;
    for (const d of [r - 1, r, r + 1]) g.map.terrain[t + d] = Terrain.Plains;
    g.missiles.push({ id: 93, type, owner: 2, sx: x, sy: y, tx: x, ty: y, dist: 0, traveled: 0, tried: new Set() });
    g.update();
    assert.ok(g.scars[t + r - 1] > 0);
    assert.ok(g.rad[t + r] > 0);
    assert.equal(g.rad[t + r + 1], 0);
    assert.ok(g.events.some((e) => e.kind === 'explosion' && e.r === r));
  });
}

test('le stock restant et le délai suivent le silo lors de sa capture', () => {
  const g = setup();
  const s = g.structures[0];
  assert.ok(g.launchNuke(1, 'tactical', 0, 2).ok);
  g.update();
  g.setOwner(s.tile, 2);
  assert.equal(g.hasSilo(1), false);
  assert.equal(g.canLaunch(1, 'tactical', 0).ok, false);
  assert.deepEqual(g.siloStatus(2), { ready: 1, capacity: 3, reload: SILO_COOLDOWN - 1 });
  g.setOwner(s.tile, 0);
  assert.equal(g.siloStatus(2).capacity, 0);
});
