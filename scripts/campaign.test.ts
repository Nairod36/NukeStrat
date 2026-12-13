import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, landAdvance } from '../src/game/game';
import { TPS } from '../src/game/constants';
import { CAMPAIGN_MINUTES, HOLD_TICKS } from '../src/game/strategy';
import { inStorm, stormAt } from '../src/game/weather';
import { fingerprint } from '../src/net/protocol';
import { MatchHistory, SEA } from '../src/ui/history';

function setup(campaign = false, pid = 1) {
  const g = new Game({
    width: 320, height: 200, seed: 42, mapType: 'mixed', bots: 0, playerName: 'A', difficulty: 'normal',
    seats: [{ name: 'A', color: 0 }, { name: 'B', color: 1 }], campaign,
  }, pid);
  g.startPlay();
  return g;
}

test('campagne longue · aucune seconde de domination accumulée avant l’ouverture', () => {
  const g = setup(true);
  assert.notEqual(fingerprint(g), fingerprint(setup()));
  for (const tile of g.relays) g.setOwner(tile, 1);
  const opening = CAMPAIGN_MINUTES * 60 * TPS;
  g.tick = opening - 2;
  g.update();
  assert.equal(g.heldTicks, 0);
  assert.equal(g.leader, 1, 'les bots savent qui contester avant l’ouverture du décompte');
  g.update();
  assert.equal(g.heldTicks, 1);
  for (let i = 1; i < HOLD_TICKS; i++) g.update();
  assert.equal(g.tick, opening + HOLD_TICKS - 1);
  assert.equal(g.winner, 1);
  assert.equal(g.relayWin, true);
});

test('la tempête suit la même trajectoire pour tous et ne ralentit que les fronts dans le cercle', () => {
  const a = setup(), b = setup(false, 2);
  assert.equal(stormAt(42, 1199, 320, 200), null);
  assert.equal(stormAt(42, 1800, 320, 200), null);
  const storm = stormAt(42, 1500, a.w, a.h)!;
  const center = storm.y * a.w + storm.x;
  assert.equal(inStorm(storm, center + storm.radius, a.w), true);
  assert.equal(inStorm(storm, center + storm.radius + 1, a.w), false);
  assert.equal(inStorm(null, center, a.w), false);
  for (const g of [a, b]) {
    g.tick = 1499;
    assert.ok(g.attack(1, 0, .4).ok);
    g.attacks[0].front = center;
    const before = g.human.id === 1 ? g.human.tiles : g.players[1]!.tiles;
    g.update();
    assert.equal(g.players[1]!.tiles - before, 2);
    assert.ok(Math.abs(g.attacks[0].acc - (landAdvance(400, null) * .8 % 1)) < 1e-8);
    assert.deepEqual(g.storm, storm);
  }
  assert.equal(fingerprint(a), fingerprint(b));
});

test('le bilan conserve la première et la dernière carte, sans modifier la simulation', () => {
  const g = setup();
  const history = new MatchHistory(g);
  const before = fingerprint(g);
  history.record();
  assert.equal(fingerprint(g), before);
  const first = history.frames[0].map;
  const index = first.findIndex(tile => tile === 0);
  assert.ok(index >= 0 && first.includes(SEA));
  g.setOwner(history.indices[index], 1);
  for (let i = 1; i <= 800; i++) {
    g.tick = i * 30;
    history.record();
  }
  g.tick++;
  g.phase = 'ended';
  history.record();
  const last = history.frames.at(-1)!;
  assert.equal(last.tick, g.tick);
  assert.equal(last.map[index], 1);
  assert.equal(history.frames[0].map[index], 0);
  assert.ok(history.frames.length <= 160);
  assert.ok(history.frames.every((f, i, frames) => !i || f.tick > frames[i - 1].tick));
  g.tick++;
  history.record();
  assert.equal(history.frames.at(-1), last);
  history.reset();
  assert.equal(history.frames.length, 0);
});
