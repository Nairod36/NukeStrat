import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUILDINGS, Terrain, TPS } from '../src/game/constants';
import { Game } from '../src/game/game';
import { REGROW_CHANCE, treeSlots } from '../src/game/forestry';
import { harvest, RUSH_COST, RUSH_SECONDS, WOOD_CAP, workBonus, workSeconds } from '../src/game/strategy';
import { execute, fingerprint, validCommand } from '../src/net/protocol';
import { buildBoard, buildRes } from '../src/ui/snapshot';

const settings = { width: 320, height: 200, seed: 145, mapType: 'continents', difficulty: 'normal', playerName: 'A', bots: 0 } as const;

function advance(g: Game, n: number) {
  for (let i = 0; i < n; i++) g.update();
}

function match(view = 1) {
  const g = new Game({ ...settings, seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }] }, view);
  g.startPlay();
  return g;
}

test('les bots commencent par explorer, même après le compte à rebours complet', () => {
  for (const [difficulty, delay] of [['hard', 18], ['normal', 24], ['easy', 30]] as const) {
    for (const immediate of [false, true]) {
      const g = new Game({ ...settings, difficulty, bots: 4 });
      if (immediate) g.startPlay();
      else advance(g, g.spawnTicks);
      const start = g.tick;
      const area = g.players[2]!.tiles;
      assert.equal(g.phase, 'play');
      advance(g, delay * TPS - 1);
      assert.equal(g.structures.length, 0);
      assert.ok(g.players[2]!.tiles > area);
      advance(g, 11 * TPS);
      assert.ok(g.structures.length > 0, 'aucune construction après ' + (g.tick - start) + ' ticks');
    }
  }
});

test('la montagne multiplie le coût de la conquête en terrain neutre ou occupé', () => {
  const g = match();
  const tile = g.players[2]!.spawnTile;
  for (const target of [0, 2]) {
    g.map.terrain[tile] = Terrain.Plains;
    const cost = g.conquestCost(1, target, tile);
    g.map.terrain[tile] = Terrain.Mountains;
    assert.ok(Math.abs(g.conquestCost(1, target, tile) / cost - 4.5) < 1e-8);
  }
});

test('exploitation facultative, stock plafonné, arrêt et restauration du revenu', () => {
  const g = match(), p = g.human;
  for (const i of p.tileList) g.map.terrain[i] = Terrain.Forest;
  advance(g, TPS);
  const income = p.incomeForests;
  assert.ok(income > 0);
  assert.equal(p.wood, 0);
  assert.equal(validCommand({ kind: 'logging', enabled: 1 }, g), false);
  assert.ok(execute(g, 1, { kind: 'logging', enabled: true }).ok);
  const production = harvest(p);
  assert.ok(production > 0);
  advance(g, TPS);
  assert.equal(p.wood, production);
  assert.equal(p.incomeForests, income / 2);
  p.wood = WOOD_CAP - 1;
  advance(g, 2 * TPS);
  assert.equal(p.wood, WOOD_CAP);
  // Les parcelles rasées ne comptent plus : le revenu revient au plein tarif des forêts restantes.
  assert.ok(p.incomeForests <= income);
  assert.equal(p.incomeForests, 0.4 * Math.sqrt(p.forests) * g.growthFactor(p));
  assert.equal(buildRes(g).strategy.harvest, 0);
  assert.ok(execute(g, 1, { kind: 'logging', enabled: false }).ok);
  p.wood = 0;
  advance(g, TPS);
  assert.equal(p.wood, 0);
  for (const i of p.tileList) g.map.terrain[i] = Terrain.Plains;
  g.setLogging(1, true);
  advance(g, TPS);
  assert.equal(p.wood, 0);
});

test('accélération synchronisée, du chantier initial à la fin du bonus, sans double dépense', () => {
  const views = [match(1), match(2)];
  for (const g of views) {
    const p = g.players[1]!;
    assert.ok(validCommand({ kind: 'rush' }, g));
    assert.equal(g.rushWorks(1).ok, false);
    p.wood = 2 * RUSH_COST;
    assert.equal(g.rushWorks(1).ok, false);
    assert.ok(g.build(1, 'city', p.spawnTile).ok);
    assert.ok(execute(g, 1, { kind: 'rush' }).ok);
    assert.equal(g.rushWorks(1).ok, false);
    assert.equal(p.wood, RUSH_COST);
    const bonus = workBonus(p, g.tick + 1);
    advance(g, 1);
    assert.ok(Math.abs(g.structures[0].progress - (1 + bonus / 100) / (TPS * BUILDINGS.city.time)) < 1e-9);
    advance(g, 6 * TPS);
    assert.equal(g.structures[0].progress, 1);
    p.credits = p.metal = 10000;
    assert.ok(g.upgrade(1, g.structures[0].id).ok);
    advance(g, TPS);
    assert.ok(g.structures[0].upgrade! > 0);
    advance(g, RUSH_SECONDS * TPS - g.tick - TPS);
    assert.ok(workSeconds(p, g.tick, 20) > 20 / (1 + bonus / 100));
    advance(g, TPS);
    assert.equal(workBonus(p, g.tick + 1), bonus - 50);
    assert.equal(buildRes(g).strategy.rush, 0);
  }
  assert.equal(fingerprint(views[0]), fingerprint(views[1]));
  views[0].players[1]!.wood++;
  assert.notEqual(fingerprint(views[0]), fingerprint(views[1]));
});

test('le classement inclut toutes les nations et signale les positions disponibles', () => {
  const g = new Game({ ...settings, bots: 15 });
  assert.equal(buildBoard(g).find(row => row.me)?.placed, false);
  g.startPlay();
  const rows = buildBoard(g);
  assert.equal(rows.length, 16);
  assert.ok(rows.every(row => row.placed));
  assert.equal(rows.filter(row => row.me).length, 1);
});

test('la coupe abat un arbre par bois, rase des parcelles voisines, puis les arbres repoussent', () => {
  const views = [match(1), match(2)];
  for (const g of views) {
    const p = g.players[1]!;
    for (const i of p.tileList) g.map.terrain[i] = Terrain.Forest;
    advance(g, TPS);
    const standing = () => p.tileList.reduce((n, i) => n + treeSlots(i) - g.felled[i], 0);
    const before = standing(), forests = p.forests;
    assert.ok(execute(g, 1, { kind: 'logging', enabled: true }).ok);
    advance(g, 20 * TPS);
    // Un arbre abattu par bois, moins les rares repousses de ces 20 secondes.
    const cut = before - standing();
    assert.ok(cut <= p.wood && cut >= p.wood - 4, cut + ' arbres abattus pour ' + p.wood + ' bois');
    assert.ok(p.forests < forests);
    const cleared = p.tileList.filter(i => !g.hasTrees(i));
    assert.ok(cleared.some(i => cleared.includes(i + 1) || cleared.includes(i + g.w)), 'clairières contiguës');
    assert.ok(execute(g, 1, { kind: 'logging', enabled: false }).ok);
    const version = g.fellVersion;
    advance(g, Math.ceil(4 / REGROW_CHANCE) * TPS);
    assert.ok(g.fellVersion > version);
    assert.ok(standing() > before - p.wood);
  }
  assert.equal(fingerprint(views[0]), fingerprint(views[1]));
  views[0].felled[views[0].players[1]!.tileList[0]] ^= 1;
  assert.notEqual(fingerprint(views[0]), fingerprint(views[1]));
});
