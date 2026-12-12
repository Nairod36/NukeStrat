import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game/game';
import { BUILDING_TYPES, TPS } from '../src/game/constants';
import { HOLD_TICKS } from '../src/game/strategy';
import { upgradeCost } from '../src/game/upgrades';
import { advance, fingerprint, validCommand } from '../src/net/protocol';
import type { Frame } from '../src/net/protocol';
import { buildStructureModels } from '../src/render/models';
import { applyScars, buildGeometry, buildTextures, HeightField } from '../src/render/terrain';

const opts = { width: 320, height: 200, seed: 42, mapType: 'mixed', difficulty: 'normal', playerName: 'A', bots: 0,
  seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }] } as const;

function game(pid = 1, bots = 0) {
  return new Game({ ...opts, seats: [...opts.seats], bots }, pid);
}

function run(g: Game, n: number) {
  for (let i = 0; i < n; i++) g.update();
}

test('deux points de vue, mêmes ordres et même simulation avec les IA', () => {
  const a = game(1, 3), b = game(2, 3);
  assert.notEqual(a.human.id, b.human.id);
  for (let tick = 1; tick <= 1250; tick++) {
    const frame: Frame = { kind: 'frame', tick, left: tick === 800 ? [2] : [], orders: [] };
    if (tick === 1) frame.orders.push({ pid: 1, cmd: { kind: 'spawn', tile: a.relays[0] } });
    if (tick === 250) frame.orders.push({ pid: 2, cmd: { kind: 'trade', res: 'metal', qty: 3 } });
    if (tick % 65 === 0) frame.orders.push({ pid: 1, cmd: { kind: 'attack', tile: a.relays[2], ratio: 0.3 } });
    advance(a, frame); advance(b, frame);
    if (tick % 100 === 0) assert.equal(fingerprint(a), fingerprint(b));
  }
  assert.deepEqual(a.owner, b.owner);
  assert.deepEqual(a.structures, b.structures);
  assert.equal(b.human.isBot, true);
});

test('la majorité doit être continue et donne une victoire sans élimination', () => {
  const g = game();
  assert.equal(new Set(g.relays).size, 3);
  g.startPlay();
  for (const t of g.relays) g.setOwner(t, 0);
  const [a, b] = g.relays;
  g.setOwner(a, 2); g.setOwner(b, 2);
  run(g, 150);
  assert.equal(g.heldTicks, 150);
  g.setOwner(a, 1); g.update();
  assert.equal(g.heldTicks, 0);
  g.setOwner(b, 1); run(g, HOLD_TICKS - 1);
  assert.equal(g.winner, -1);
  g.update();
  assert.equal(g.winner, 1);
  assert.equal(g.relayWin, true);
  assert.equal(g.alivePlayers.length, 2);
});

test('réserve de crise à usage unique', () => {
  const g = game();
  g.startPlay();
  const p = g.human;
  assert.ok(!g.recover(1, 'funds').ok);
  p.peakTiles = 200;
  p.tiles = 131;
  assert.ok(!g.canRecover(p));
  p.tiles = 130;
  p.troops = 0;
  assert.ok(g.recover(1, 'people').ok);
  assert.equal(p.troops, Math.floor(p.maxTroops * 0.4));
  assert.ok(!g.recover(1, 'funds').ok);
});

test('chantier payé une fois, niveau conservé pendant les travaux et après capture', () => {
  const g = game();
  g.startPlay();
  g.human.credits = g.human.metal = 10000;
  assert.ok(g.build(1, 'city', g.human.spawnTile).ok);
  const s = g.structures[0];
  assert.ok(!g.upgrade(1, s.id).ok);
  run(g, 10 * TPS);
  const before = g.human.maxTroops;
  const cost = upgradeCost(s);
  const cash = g.human.credits;
  assert.ok(!g.upgrade(2, s.id).ok);
  assert.ok(g.upgrade(1, s.id).ok);
  assert.ok(!g.upgrade(1, s.id).ok);
  assert.equal(g.human.credits, cash - cost.credits);
  run(g, cost.seconds * TPS - 1);
  assert.equal(g.human.incomeCities, 12);
  g.update();
  assert.equal(s.level, 2);
  assert.equal(g.human.maxTroops, before + 1250);
  assert.equal(g.human.incomeCities, 18);
  assert.ok(g.upgrade(1, s.id).ok);
  g.setOwner(s.tile, 2);
  run(g, 15 * TPS);
  assert.equal(s.owner, 2);
  assert.equal(s.level, 3);
  assert.equal(g.player(2)?.incomeCities, 24);
  g.players[2]!.credits = g.players[2]!.metal = 25000;
  for (const level of [4, 5, 6]) {
    const delay = upgradeCost(s).seconds;
    assert.ok(g.upgrade(2, s.id).ok);
    run(g, delay * TPS);
    assert.equal(s.level, level);
    assert.equal(g.player(2)?.incomeCities, 6 * (level + 1));
  }
  assert.ok(!g.upgrade(2, s.id).ok);
});

test('impact fictif, perte de ville, effectifs réduits et relief durable', () => {
  const g = game();
  g.startPlay();
  const p = g.human;
  const t = p.spawnTile;
  g.map.elev[t] = 0.55; // Une ville en hauteur conserve un cratère sec.
  assert.ok(g.build(1, 'city', t).ok);
  for (let i = 0; i < g.N && p.tiles < 500; i++) if (g.isLand(i) && !g.owner[i]) g.setOwner(i, 1);
  run(g, 100);
  const oldMax = p.maxTroops;
  p.troops = oldMax;
  const x = t % g.w, y = Math.floor(t / g.w);
  g.missiles.push({ id: 99, type: 'tactical', owner: 2, sx: x, sy: y, tx: x, ty: y, dist: 0, traveled: 1 });
  g.update();
  assert.equal(g.surfStruct[t], -1);
  assert.ok(p.alive && p.troops < oldMax);
  assert.equal(p.maxTroops, oldMax - 2500);
  assert.equal(g.scars[t], 255);
  const f = new HeightField(g.w, g.h, g.map);
  const geo = buildGeometry(g.map, f), textures = buildTextures(g.map, f);
  const old = f.y[t];
  applyScars(g.map, g.scars, f, geo, textures);
  assert.ok(f.y[t] < old && f.y[t] > 0);
  assert.equal(f.at(x + 0.5, y + 0.5), geo.getAttribute('position').getY((y + 1) * (g.w + 2) + x + 1));
  assert.ok(g.isLand(t));
  run(g, 4000);
  assert.equal(g.scars[t], 255);
});

test('chaque bâtiment possède ses extensions 3D distinctes', () => {
  const models = buildStructureModels();
  for (const t of BUILDING_TYPES) {
    const parts = models[t].parts.filter((p) => p.tier);
    assert.deepEqual(parts.map((p) => p.tier), t === 'city' ? [2, 3, 4, 5, 6] : [2, 3]);
    const positions = parts.map((p) => p.geo.getAttribute('position').array);
    assert.ok(positions.every((p) => p.length && p.every(Number.isFinite)));
    assert.notDeepEqual(positions[0], positions[1]);
  }
});

test('les commandes réseau hors limites sont rejetées', () => {
  const g = game();
  for (const cmd of [null, {}, { kind: 'spawn' }, { kind: 'spawn', tile: g.N },
    { kind: 'attack', tile: 2, ratio: 2 }, { kind: 'policy', policy: 'industry' },
    { kind: 'build', type: 'city', tile: -1 }, { kind: 'trade', qty: 2.5, res: 'metal' }])
    assert.equal(validCommand(cmd, g), false);
});

test('export Blender complet, maillages indexés et articulations conservées', () => {
  const models = buildStructureModels(false);
  const mobile = {
    mine: ['cart', 'wheel'], oilwell: ['beam', 'rod'], port: ['crane', 'hook'], amd: ['radar'],
    silo: ['hatchL', 'hatchR'], battery: ['turret', 'turretTeam', 'barrel'],
  };
  for (const t of BUILDING_TYPES) {
    const { parts } = models[t];
    const expected = ['body', 'team', ...(mobile[t as keyof typeof mobile] ?? [])];
    for (const name of expected) assert.ok(parts.some((p) => p.name === name), t + '.' + name);
    assert.ok(parts.some((p) => p.team));
    for (const p of parts) {
      const pos = p.geo.getAttribute('position');
      assert.ok(p.pivot.every(Number.isFinite));
      assert.ok(pos.count && pos.array.every(Number.isFinite));
      assert.equal(p.geo.getAttribute('color').count, pos.count);
      const idx = p.geo.getIndex();
      assert.ok(idx && idx.count && idx.count % 3 === 0);
      assert.ok(idx.array.every((i) => i >= 0 && i < pos.count));
    }
  }
});
