import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Game } from '../src/game/game';
import { advance, fingerprint, type Frame } from '../src/net/protocol';
import { buildRes } from '../src/ui/snapshot';
import { LootAmounts, totalLoot } from '../src/ui/hud/Conquests';

function match(view = 1, seats = 3) {
  const g = new Game({
    width: 320, height: 200, seed: 42, mapType: 'mixed', difficulty: 'normal', playerName: 'A', bots: 0,
    seats: Array.from({ length: seats }, (_, color) => ({ name: 'Nation ' + (color + 1), color })),
  }, view);
  g.startPlay();
  return g;
}

// Conserver une dernière case de la nation visée au contact du joueur 1.
function finalTile(g: Game, id = 2) {
  const victim = g.players[id]!;
  const tile = g.players[1]!.tileList.flatMap(i => g.neighbors4(i, [])).find(i => !g.owner[i] && g.isLand(i))!;
  g.setOwner(tile, id);
  for (const t of victim.tileList) g.setOwner(t, 0);
  assert.equal(victim.tiles, 1);
  Object.assign(victim, { troops: 1, regen: 0, credits: 2001, metal: 71, uranium: 7.5, wood: 12 });
  return tile;
}

test('la dernière case rapporte un seul versement, identique pour tous les clients, visible du vainqueur seul', () => {
  const clients = [match(), match(2), match(3)];
  for (const g of clients) {
    const tile = finalTile(g);
    const a = g.players[1]!, b = g.players[2]!;
    const { credits, metal, uranium, wood } = a;
    const snapshot = buildRes(g);
    const frame: Frame = { kind: 'frame', tick: 1, left: [], orders: [{ pid: 1, cmd: { kind: 'attack', tile, ratio: 1 } }] };
    advance(g, frame);
    assert.equal(b.eliminatedBy, 1);
    assert.deepEqual([b.credits, b.metal, b.uranium], [0, 0, 0]);
    assert.deepEqual([a.credits, a.metal, a.uranium, a.wood], [credits + 1000, metal + 35.5, uranium + 3.75, wood]);
    assert.deepEqual(snapshot.conquests, []);
    assert.deepEqual(a.conquests, [{ tick: 1, nation: 2, credits: 1000, metal: 35.5, uranium: 3.75 }]);
    assert.deepEqual(buildRes(g).conquests, g.human.id === 1 ? a.conquests : []);
    g.events.length = 0;
    g.setOwner(tile, 3);
    g.update();
    assert.equal(a.credits, credits + 1000);
    assert.equal(a.conquests.length, 1);
    assert.deepEqual(g.players[3]!.conquests, []);
  }
  assert.equal(new Set(clients.map(fingerprint)).size, 1);
});

test('ni la perte de la dernière ville ni une dernière case devenue neutre ne donnent de butin', () => {
  const g = match();
  const b = g.players[2]!;
  assert.ok(g.build(2, 'city', b.spawnTile).ok);
  for (let i = 0; i < 100; i++) g.update();
  g.setOwner(b.spawnTile, 1);
  assert.ok(b.alive);
  assert.equal(g.structuresOf(1)[0].type, 'city');
  assert.deepEqual(buildRes(g).conquests, []);
  for (const i of b.tileList) if (g.owner[i] === 2) g.setOwner(i, 0);
  assert.equal(b.alive, false);
  assert.deepEqual(buildRes(g).conquests, []);
});

test('les reçus sans crédits survivent aux dépenses et à la victoire, même avec des stocks vides', () => {
  const g = match();
  const t = finalTile(g);
  g.players[2]!.credits = 0;
  g.setOwner(t, 1);
  const earlier = buildRes(g).conquests;
  g.human.metal = g.human.uranium = 0;
  const t2 = finalTile(g, 3);
  Object.assign(g.players[3]!, { credits: 1, metal: 0, uranium: 0 });
  g.setOwner(t2, 1);
  g.secondUpdate();
  assert.equal(g.phase, 'ended');
  assert.equal(g.winner, 1);
  const entries = buildRes(g).conquests;
  assert.equal(earlier.length, 1);
  assert.deepEqual(entries.map(e => e.nation), [2, 3]);
  assert.deepEqual(totalLoot(entries), { credits: 0, metal: 35.5, uranium: 3.75 });
  const render = (loot: ReturnType<typeof totalLoot>) => renderToStaticMarkup(createElement(LootAmounts, { loot }));
  assert.match(render(entries[0]), /35,5.*métal.*3,75.*uranium/);
  assert.match(render(entries[1]), /Aucune ressource récupérée/);
  assert.match(render({ credits: 0, metal: 0.001, uranium: 0 }), /&lt; 0,01/);
});

test('un débarquement sur la dernière case verse le butin au propriétaire du bateau', () => {
  const g = match();
  const start = g.coastLand.find(i => !g.owner[i])!;
  g.setOwner(start, 1);
  const t = g.coastLand.find(i => !g.owner[i] && i - start > 2000 && g.canSendBoat(1, i).ok)!;
  g.setOwner(t, 2);
  const b = g.players[2]!;
  for (const i of b.tileList) g.setOwner(i, 0);
  assert.ok(g.sendBoat(1, t, 1).ok);
  const boat = g.boats[0];
  boat.pos = boat.path.length - 1;
  Object.assign(b, { troops: 1, credits: 999 });
  g.update();
  assert.equal(g.owner[t], 1);
  assert.equal(buildRes(g).conquests[0].credits, 499);
});
