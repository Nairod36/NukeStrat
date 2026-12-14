import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../src/game/game';
import { NUKES, Terrain, TPS, samCharges, samHeight, arcHeight, samRadius, samReload, SAM_FLIGHT } from '../src/game/constants';
import { forestBonus } from '../src/game/strategy';
import { buildRes } from '../src/ui/snapshot';
import { execute, fingerprint, validCommand } from '../src/net/protocol';

function setup(view = 1) {
  const g = new Game({
    width: 320, height: 200, seed: 42, mapType: 'archipelago', difficulty: 'normal', playerName: 'A', bots: 0,
    seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }, { name: 'C', color: 1 }],
  }, view);
  g.startPlay();
  for (const p of g.alivePlayers) p.credits = p.metal = p.uranium = 1e5;
  return g;
}

function advance(g: Game, n: number) {
  for (let k = 0; k < n; k++) g.update();
}

function station(g: Game) {
  const t = g.players[1]!.spawnTile;
  assert.ok(g.build(1, 'amd', t).ok);
  advance(g, 11 * TPS);
  return g.structures[0];
}

const contactTick = (level: number) => Math.ceil((54 - samRadius(level)) * TPS / NUKES.tactical.speed);
const impactTick = Math.ceil(54 * TPS / NUKES.tactical.speed);

function wave(g: Game, count: number, owner = 2) {
  const { x, y } = g.structures[0];
  const sign = x < g.w / 2 ? 1 : -1;
  for (let i = 0; i < count; i++) g.missiles.push({
    id: 501 + i, owner, type: 'tactical', tx: x, ty: y, sx: x + sign * 54, sy: y, dist: 54, traveled: 0,
  });
}

test('la zone en cases correspond à la portée de chaque niveau et la réponse reste visible avant le contact', () => {
  for (const level of [1, 2, 3]) {
    const g = setup();
    const site = station(g);
    site.level = level;
    site.siloStock = samCharges(level);
    wave(g, 1);
    advance(g, contactTick(level) - 1);
    assert.equal(g.missiles[0].response, undefined);
    g.update();
    assert.ok(g.missiles[0].response);
    assert.equal(site.cooldown, samReload(level));
    advance(g, Math.min(SAM_FLIGHT, impactTick - contactTick(level)) - 1);
    assert.equal(g.missiles.length, 1);
    g.update();
    assert.equal(g.missiles.length, 0);
    assert.equal(g.events.filter((e) => e.kind === 'intercept').length, 1);
    assert.equal(g.events.filter((e) => e.kind === 'explosion').length, 0);
    advance(g, site.cooldown);
    assert.equal(site.cooldown, 0);
    assert.equal(site.siloStock, samCharges(level));
  }
});

test('chaque niveau de SAM arrête un projectile de plus dans une même salve, puis recharge une charge à la fois', () => {
  for (const level of [1, 2, 3]) {
    const games = [setup(1), setup(2)];
    for (const g of games) {
      const site = station(g);
      assert.equal(site.siloStock, 1);
      for (let l = 1; l < level; l++) {
        // Une amélioration terminée apporte sa charge supplémentaire tout de suite.
        assert.ok(g.upgrade(1, site.id).ok);
        advance(g, 30 * TPS);
        assert.equal(site.level, l + 1);
        assert.equal(site.siloStock, l + 1);
      }
      wave(g, 3);
      advance(g, contactTick(level));
      assert.equal(g.missiles.filter((m) => m.response).length, level);
      assert.equal(site.siloStock, 0);
      assert.equal(site.cooldown, samReload(level));
    }
    assert.equal(fingerprint(games[0]), fingerprint(games[1]));
    const [g] = games;
    const site = g.structures[0];
    // Retirer les projectiles non interceptés, qui détruiraient la station visée.
    g.missiles = g.missiles.filter((m) => m.response);
    advance(g, 10);
    assert.equal(g.events.filter((e) => e.kind === 'intercept').length, level);
    // Les charges reviennent une par une, au rythme de la recharge du niveau.
    for (let ready = 1; ready <= level; ready++) {
      advance(g, site.cooldown);
      assert.equal(site.siloStock, ready);
    }
    assert.equal(site.cooldown, 0);
  }
});

test('salve et recharge produisent le même résultat depuis deux clients', () => {
  const games = [setup(1), setup(2)];
  for (const g of games) {
    station(g);
    wave(g, 3);
    advance(g, contactTick(1));
    assert.equal(g.missiles.filter((m) => m.response).length, 1);
  }
  assert.equal(fingerprint(games[0]), fingerprint(games[1]));
  for (const g of games) {
    advance(g, 10);
    assert.equal(g.events.filter((e) => e.kind === 'intercept').length, 1);
    assert.equal(g.events.filter((e) => e.kind === 'explosion').length, 2);
  }
  assert.equal(fingerprint(games[0]), fingerprint(games[1]));
});

test('les stations amies, alliées ou en chantier ne répondent pas', () => {
  const g = setup();
  const s = station(g);
  assert.ok(g.requestAlliance(1, 2).ok);
  assert.ok(g.respondAlliance(2, 1, true).ok);
  for (const owner of [1, 2, 3]) {
    if (owner === 3) s.progress = 0;
    wave(g, 1, owner);
    advance(g, impactTick - 1);
    assert.equal(g.missiles[0].response, undefined);
    assert.equal(s.cooldown, 0);
    g.missiles.length = 0;
  }
});

test('les forêts productives excluent chantiers, cratères et cases irradiées et accélèrent les travaux', () => {
  const g = setup(), p = g.human;
  const cells = Array.from(g.owner.keys()).filter((i) => g.owner[i] === p.id);
  for (const t of cells) g.map.terrain[t] = Terrain.Forest;
  g.scars[cells[0]] = 128;
  g.rad[cells[1]] = 0.6;
  assert.ok(g.build(1, 'city', p.spawnTile).ok);
  advance(g, TPS);
  const r = buildRes(g);
  assert.equal(p.forests, cells.length - 3);
  assert.equal(p.incomeForests, 0.4 * Math.sqrt(p.forests));
  assert.equal(r.strategy.bonus, forestBonus(p.forests));
  assert.equal(forestBonus(1000), 30);
  assert.ok(p.incomeCredits > p.incomeTerritory);
  advance(g, TPS * 7 - 1);
  assert.equal(g.structures[0].progress, 1);
});

test('plusieurs villes se développent en parallèle depuis le tableau des villes', () => {
  const g = setup();
  for (const t of g.human.tileList) {
    if (g.structures.length === 2) break;
    if (g.canBuild(1, 'city', t).ok) g.build(1, 'city', t);
  }
  assert.equal(g.structures.length, 2);
  advance(g, 9 * TPS);
  const cities = buildRes(g).strategy.sites;
  for (const c of cities) {
    assert.ok(c.canUpgrade);
    assert.ok(execute(g, 1, { kind: 'upgrade', id: c.id }).ok);
  }
  assert.ok(buildRes(g).strategy.sites.every((c) => c.progress === 0 && !c.canUpgrade));
  advance(g, 7 * TPS);
  assert.deepEqual(g.structures.map((s) => s.level), [2, 2]);
  assert.equal(g.human.incomeCities, 36);
});

test('changement de cap, conservation des troupes et rappel sur une route maritime continue', () => {
  const games = [setup(1), setup(2)];
  for (const g of games) {
    assert.ok(g.map.landmassSize.filter((n) => n >= 220).length >= 5);
    const shores = g.map.coast;
    const port = shores.findIndex((kind, i) => kind === 1 && !g.owner[i]);
    g.setOwner(port, 1);
    const a = shores.findIndex((kind, i) => kind === 1 && !g.owner[i] && i > port + 18000 && g.canSendBoat(1, i).ok);
    const plan = g.canSendBoat(1, a);
    assert.ok(g.sendBoat(1, a, 0.4).ok);
    const b = g.boats[0];
    assert.deepEqual(b.path, plan.path);
    advance(g, 13);
    const position = g.boatPos(b);
    const old = b.target;
    const t = shores.findIndex((kind, i) => kind === 1 && !g.owner[i] && i > a + 9000 && g.canSendBoat(1, i, b.id).ok);
    const order = { kind: 'redirect', id: b.id, tile: t } as const;
    assert.ok(validCommand(order, g));
    assert.ok(!validCommand({ ...order, id: -1 }, g));
    assert.ok(!execute(g, 2, order).ok);
    assert.ok(execute(g, 1, order).ok);
    assert.equal(b.troops, 400);
    assert.notEqual(b.target, old);
    assert.deepEqual(g.boatPos(b), position);
    b.path.forEach((v, i, list) => {
      assert.ok(!g.isLand(v));
      if (!i) return;
      const u = list[i - 1];
      assert.ok(Math.abs(v % g.w - u % g.w) <= 1 && Math.abs(Math.floor(v / g.w) - Math.floor(u / g.w)) <= 1);
    });
    advance(g, 6);
    const before = g.boatPos(b);
    assert.ok(g.retreat(1, b.id).ok);
    assert.deepEqual(g.boatPos(b), before);
    assert.ok(!execute(g, 1, order).ok);
    advance(g, 21);
    assert.equal(g.boats.length, 0);
    assert.equal(g.owner[old], 0);
    assert.equal(g.owner[t], 0);
  }
  assert.equal(fingerprint(games[0]), fingerprint(games[1]));
});

test('le plafond de jeu dépend du niveau et de la hauteur actuelle sur la courbe', () => {
  assert.deepEqual([1, 2, 3].map(samHeight), [18, 25, 32]);
  assert.equal(arcHeight(100, 'standard', .5), 25);
  for (const [level, arc, inside] of [[1, 'haute', false], [1, 'basse', true], [3, 'haute', true]] as const) {
    const g = setup();
    const site = station(g);
    site.level = level;
    site.siloStock = samCharges(level);
    wave(g, 1);
    const m = g.missiles[0];
    m.arc = arc;
    const sign = Math.sign(m.sx - m.tx);
    m.sx = site.x + sign * 27;
    m.tx = site.x - sign * 27;
    m.traveled = 27 - NUKES.tactical.speed / TPS;
    g.update();
    assert.equal(Boolean(m.response), inside);
    assert.equal(site.cooldown > 0, inside);
  }
});
