import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, landAdvance } from '../src/game/game';
import { Terrain } from '../src/game/constants';
import { advance, execute, fingerprint, validCommand } from '../src/net/protocol';
import { buildRes } from '../src/ui/snapshot';

function createGame(view = 1) {
  return new Game({
    width: 320, height: 200, seed: 42, mapType: 'mixed', difficulty: 'normal', playerName: 'A',
    bots: 0, seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }],
  }, view);
}

function game(view = 1) {
  const g = createGame(view);
  g.startPlay();
  return g;
}

function run(g: Game, ticks: number) {
  for (let i = 0; i < ticks; i++) g.update();
}

test('une expansion renforcée se rappelle une seule fois, sans annuler les conquêtes', () => {
  const g = game();
  const p = g.human;
  const start = p.tiles;
  assert.ok(g.attack(1, 0, 0.5).ok);
  const id = g.attacks[0].id;
  assert.ok(g.attack(1, 0, 0.5).ok);
  assert.equal(g.attacks.length, 1);
  assert.equal(g.totalTroops(1), 1000);
  assert.equal(g.deployedTroops(1), 750);
  g.update();
  const tiles = p.tiles;
  assert.ok(tiles > start);
  assert.equal(g.owner[g.attacks[0].front!], 1);
  const total = g.totalTroops(1);
  assert.ok(total < 1000);
  const cmd = { kind: 'retreat', id } as const;
  assert.ok(validCommand(cmd, g));
  assert.ok(!execute(g, 2, cmd).ok);
  assert.ok(execute(g, 1, cmd).ok);
  assert.equal(p.troops, total);
  assert.equal(g.deployedTroops(1), 0);
  run(g, 5);
  assert.equal(p.tiles, tiles);
  assert.ok(g.attack(1, 0, 0.4).ok);
  assert.ok(!execute(g, 1, cmd).ok);
  assert.equal(g.attacks.length, 1);
  for (const bad of [0, -1, 0.5, NaN, undefined, '1', 2 ** 54])
    assert.equal(validCommand({ kind: 'retreat', id: bad }, g), false);
});

test('le rappel synchronisé ne touche que le front choisi', () => {
  const a = game(), b = game(2);
  for (const g of [a, b]) {
    const adjacent = g.players[1]!.tileList.flatMap((i) => g.neighbors4(i, []))
      .find((i) => g.isLand(i) && !g.owner[i])!;
    g.setOwner(adjacent, 2);
    assert.ok(g.attack(1, 2, 0.4, adjacent).ok);
    assert.ok(g.attack(1, 0, 0.4).ok);
    assert.equal(buildRes(g).attacks[0].kind, g === a ? 'attack' : 'incoming');
    assert.equal(buildRes(g).deployed, g === a ? '640' : '0');
  }
  const id = a.attacks[0].id;
  for (const g of [a, b]) {
    advance(g, { kind: 'frame', tick: 1, left: [], orders: [{ pid: 1, cmd: { kind: 'retreat', id } }] });
    assert.deepEqual(g.attacks.map((op) => op.target), [0]);
    assert.ok(g.players[1]!.troops >= 760);
  }
  assert.equal(fingerprint(a), fingerprint(b));
});

test('les troupes embarquées occupent des places et seules les survivantes reviennent', () => {
  const g = game();
  const p = g.human;
  const shore = g.map.coast.findIndex((c, i) => c === 1 && !g.owner[i]);
  g.setOwner(shore, 1);
  const dest = g.map.coast.findIndex((c, i) => c === 1 && !g.owner[i] && i - shore > 2000 && g.canSendBoat(1, i).ok);
  p.troops = p.maxTroops;
  assert.ok(g.sendBoat(1, dest, 1).ok);
  const boat = g.boats[0];
  assert.equal(buildRes(g).attacks[0].kind, 'boat');
  const startTile = buildRes(g).attacks[0].tile;
  run(g, 5);
  assert.notEqual(buildRes(g).attacks[0].tile, startTile);
  assert.equal(buildRes(g).attacks[0].markerTile, boat.target);
  assert.equal(p.troops, 0);
  p.peakTiles = 300;
  assert.ok(!g.recover(1, 'people').ok);
  boat.troops -= 50;
  const left = boat.troops;
  assert.ok(!g.retreat(2, boat.id).ok);
  assert.ok(g.retreat(1, boat.id).ok);
  assert.ok(!g.retreat(1, boat.id).ok);
  p.regen = 0; // isoler le retour du recrutement passif
  assert.ok(boat.returning);
  assert.equal(p.troops, 0);
  run(g, 5);
  assert.equal(p.troops, left);
  assert.equal(g.boats.length, 0);
  run(g, 300);
  assert.equal(g.owner[dest], 0);
});

test('perdre un bâtiment sans capacité affecte tous les effectifs, sauf si le chantier est inachevé', () => {
  const g = game();
  const t = g.human.spawnTile;
  assert.ok(g.build(1, 'bastion', t).ok);
  g.setOwner(t, 0);
  assert.equal(g.totalTroops(1), 1000);
  g.setOwner(t, 1);
  g.human.metal = 100;
  assert.ok(g.build(1, 'bastion', t).ok);
  run(g, 80);
  assert.ok(g.attack(1, 0, 0.5).ok);
  const before = g.totalTroops(1), engaged = g.deployedTroops(1);
  g.setOwner(t, 2);
  assert.equal(g.deployedTroops(1), engaged * 0.98);
  assert.ok(Math.abs(g.totalTroops(1) - before * 0.98) < 1e-8);
  g.setOwner(t, 0);
  assert.ok(Math.abs(g.totalTroops(1) - before * 0.98) < 1e-8);
});

test('un impact sur une ville réduit aussi un front engagé à 100 % et le rappel conserve ces pertes', () => {
  const g = game();
  const p = g.human, t = p.spawnTile;
  for (let i = 0; i < g.N && p.tiles < 500; i++) if (g.isLand(i) && !g.owner[i]) g.setOwner(i, 1);
  assert.ok(g.build(1, 'city', t).ok);
  run(g, 100);
  p.troops = p.maxTroops;
  const max = p.maxTroops;
  assert.ok(g.attack(1, 0, 1).ok);
  const x = t % g.w, y = Math.floor(t / g.w);
  g.missiles.push({ id: 99, type: 'tactical', owner: 2, sx: x, sy: y, tx: x, ty: y, dist: 0, traveled: 1 });
  g.update();
  assert.equal(p.maxTroops, max - 2500);
  assert.ok(g.deployedTroops(1) > 0 && g.deployedTroops(1) < max - 2500);
  const total = g.totalTroops(1);
  assert.ok(g.retreat(1, g.attacks[0].id).ok);
  assert.equal(p.troops, total);
  for (const id of [1, 2]) assert.ok(g.events.some((e) => e.kind === 'log' && e.to === id && e.text.includes('1 bâtiment détruit')));
});

// Isoler la forme de l'expansion des côtes, montagnes et ressources de la carte.
function plain() {
  const g = createGame();
  const center = 100 * g.w + 160;
  g.map.terrain.fill(Terrain.Plains);
  g.map.spawnable.fill(1);
  g.map.landmass.fill(0);
  assert.ok(g.chooseSpawn(1, center).ok);
  assert.ok(g.chooseSpawn(2, 1).ok);
  g.startPlay();
  g.human.troops = 12000;
  return g;
}

test('un clic lointain oriente une vague compacte dans les quatre directions et en diagonale', () => {
  for (const [dx, dy] of [[90, 0], [-90, 0], [0, 85], [0, -85], [80, 80]]) {
    const g = plain();
    const center = g.human.spawnTile;
    assert.ok(g.attackTile(1, center + dx + dy * g.w, 1).ok);
    // Comparer la forme à surface conquise comparable, indépendamment du rythme.
    for (let i = 0; i < 160 && g.human.tiles < 620; i++) g.update();
    const xs = g.human.tileList.map(t => t % g.w - center % g.w);
    const ys = g.human.tileList.map(t => Math.floor(t / g.w) - Math.floor(center / g.w));
    const w = Math.max(...xs) - Math.min(...xs) + 1;
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    const label = `cible (${dx}, ${dy}), emprise ${w} × ${h}`;
    assert.ok(g.human.tiles > 500, label);
    assert.ok(Math.max(w, h) < 2 * Math.min(w, h), label);
    assert.ok(g.human.tiles > w * h * 0.45, label);
    if (dx) assert.ok(xs.reduce((sum, x) => sum + x, 0) * Math.sign(dx) > 2 * xs.length, label);
    if (dy) assert.ok(ys.reduce((sum, y) => sum + y, 0) * Math.sign(dy) > 2 * ys.length, label);
  }
});

test('la retraite garde son point de clic pendant que le front avance et après un renfort', () => {
  const g = plain();
  const first = g.human.spawnTile + 50;
  const second = g.human.spawnTile + 50 * g.w;
  assert.ok(g.attackTile(1, first, 0.5).ok);
  const op = buildRes(g).attacks[0];
  for (const target of [first, second]) {
    if (target === second) assert.ok(g.attackTile(1, second, 0.5).ok);
    const positions = new Set<number>();
    for (let i = 0; i < 20; i++) {
      g.update();
      const current = buildRes(g).attacks[0];
      assert.equal(current.id, op.id);
      assert.equal(current.markerTile, target);
      assert.equal(g.owner[current.tile], 1);
      positions.add(current.tile);
    }
    assert.ok(positions.size > 1);
  }
  assert.ok(g.retreat(1, op.id).ok);
  assert.equal(buildRes(g).attacks.length, 0);
});

test('le repère défensif ne suit ni le front ni les renforts adverses', () => {
  const g = plain();
  const center = g.human.spawnTile;
  for (let y = -25; y <= 25; y++) {
    for (let x = -25; x <= 25; x++) g.setOwner(center + y * g.w + x, 1);
  }
  g.setOwner(center, 2);
  g.secondUpdate();
  g.players[2]!.troops = 30000;
  assert.ok(g.attack(2, 1, 0.5).ok);
  const first = buildRes(g).attacks[0];
  assert.equal(first.kind, 'incoming');
  assert.equal(g.owner[first.markerTile], 1);
  const positions = new Set<number>();
  for (let i = 0; i < 20; i++) {
    if (i === 5) assert.ok(g.attack(2, 1, 0.2, center + 24).ok);
    if (i === 10) assert.ok(g.attack(1, 0, 0.1).ok);
    g.update();
    const op = buildRes(g).attacks[0];
    assert.equal(op.id, first.id);
    assert.equal(op.markerTile, first.markerTile);
    assert.equal(op.tile, g.attacks[0].front);
    positions.add(op.tile);
  }
  assert.ok(positions.size > 1);
  assert.notEqual(buildRes(g).attacks[0].troops, first.troops);
});

test('contrer réduit seulement l’attaque reçue et laisse le surplus disponible', () => {
  const g = plain();
  g.setOwner(g.human.spawnTile, 2);
  assert.ok(g.attack(2, 1, 0.8).ok);
  const { id } = g.attacks[0];
  const cmd = { kind: 'counter', id, ratio: 0.05 } as const;
  assert.ok(validCommand(cmd, g));
  for (const ratio of [undefined, -1, 0, NaN, Infinity, 1.5]) {
    assert.equal(validCommand({ ...cmd, ratio }, g), false);
  }
  for (const bad of [undefined, 0, 1.5, '1']) assert.equal(validCommand({ ...cmd, id: bad }, g), false);
  assert.ok(!execute(g, 2, cmd).ok);
  assert.equal(g.players[2]!.troops, 200);
  assert.ok(execute(g, 1, cmd).ok);
  assert.equal(g.human.troops, 11400);
  assert.equal(g.attacks[0].troops, 200);
  assert.ok(execute(g, 1, { ...cmd, ratio: 1 }).ok);
  assert.equal(g.human.troops, 11200);
  assert.equal(g.attacks.length, 0);
  assert.ok(g.attack(2, 1, 1).ok);
  assert.ok(!execute(g, 1, cmd).ok);
  assert.equal(g.attacks[0].troops, 200);
  assert.equal(g.human.troops, 11200);
});

test('le même contre est rejoué par les deux clients', () => {
  const a = game(), b = game(2);
  for (const g of [a, b]) {
    g.setOwner(g.players[1]!.spawnTile, 2);
    assert.ok(g.attack(2, 1, 0.8).ok);
    const id = g.attacks[0].id;
    advance(g, { kind: 'frame', tick: 1, orders: [{ pid: 1, cmd: { kind: 'counter', id, ratio: 0.8 } }], left: [] });
    assert.equal(g.attacks.length, 0);
    assert.ok(g.players[1]!.troops < 210);
  }
  assert.equal(fingerprint(a), fingerprint(b));
});

test('les effectifs engagés et les réserves adverses modulent la vitesse sans emballement', () => {
  const match = landAdvance(10000, 10000);
  assert.ok(landAdvance(10000, 40000) < match);
  assert.ok(landAdvance(10000, 2500) > match);
  assert.ok(landAdvance(20000, 10000) > match);
  assert.ok(landAdvance(10000, null) > landAdvance(10000, 0));
  assert.equal(landAdvance(0, 0), 0);
  assert.ok(landAdvance(1e9, 0) < 11 && landAdvance(1e9, null) < 17);
  const g = game();
  const start = g.human.tiles;
  assert.ok(g.attack(1, 0, .4).ok);
  g.update();
  assert.equal(g.human.tiles - start, 2);
  assert.ok(Math.abs(g.attacks[0].acc - (landAdvance(400, null) - 2)) < 1e-8);
});

test('la vitesse affichée suit le front après renfort et changement de garnison', () => {
  const g = plain();
  g.setOwner(g.human.spawnTile, 2);
  g.players[2]!.troops = 20000;
  assert.ok(g.attack(2, 1, .2).ok);
  const speed = () => buildRes(g).attacks[0].pace!;
  const before = speed();
  assert.ok(g.attack(2, 1, .25).ok);
  assert.ok(speed() > before);
  const after = speed();
  g.human.troops *= 3;
  assert.ok(speed() < after);
  const expected = g.frontSpeed(g.attacks[0]);
  const start = g.human.tiles;
  g.update();
  assert.equal(g.human.tiles, start - Math.floor(expected));
  assert.ok(Math.abs(g.attacks[0].acc - (expected % 1)) < 1e-7);
});
