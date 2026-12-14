import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AID_COOLDOWN_SECONDS, AID_SHARE, TPS } from '../src/game/constants';
import { Game } from '../src/game/game';
import { execute, fingerprint, validCommand } from '../src/net/protocol';

const settings = { width: 320, height: 200, seed: 145, mapType: 'continents', difficulty: 'normal', playerName: 'A', bots: 2 } as const;

function match(view = 1) {
  const g = new Game({ ...settings, seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }] }, view);
  g.startPlay();
  return g;
}

function ally(g: Game) {
  assert.ok(execute(g, 1, { kind: 'request', other: 2 }).ok);
  assert.ok(execute(g, 2, { kind: 'respond', other: 1, accept: true }).ok);
  assert.ok(g.areAllied(1, 2));
}

test('l’aide est réservée aux alliés et validée à la frontière réseau', () => {
  const g = match();
  assert.equal(validCommand({ kind: 'aid', other: 2, res: 'uranium' }, g), false);
  assert.equal(validCommand({ kind: 'aid', other: 99, res: 'credits' }, g), false);
  assert.ok(validCommand({ kind: 'aid', other: 2, res: 'credits' }, g));
  assert.equal(execute(g, 1, { kind: 'aid', other: 2, res: 'credits' }).ok, false);
  ally(g);
  assert.ok(execute(g, 1, { kind: 'aid', other: 2, res: 'credits' }).ok);
});

test('un envoi transfère une part du stock, puis attend le délai, toutes ressources confondues', () => {
  const views = [match(1), match(2)];
  for (const g of views) {
    ally(g);
    const [a, b] = [g.players[1]!, g.players[2]!];
    a.credits = 1000;
    b.credits = 0;
    assert.ok(execute(g, 1, { kind: 'aid', other: 2, res: 'credits' }).ok);
    assert.equal(a.credits, 1000 * (1 - AID_SHARE));
    assert.equal(b.credits, 1000 * AID_SHARE);
    assert.equal(execute(g, 1, { kind: 'aid', other: 2, res: 'metal' }).ok, false);
    assert.ok(execute(g, 2, { kind: 'aid', other: 1, res: 'metal' }).ok, 'le délai est propre à chaque nation');
    for (let i = 0; i < AID_COOLDOWN_SECONDS * TPS - 1; i++) g.update();
    assert.equal(g.canAid(1, 2, 'metal').ok, false);
    g.update();
    assert.ok(g.canAid(1, 2, 'metal').ok);
  }
  assert.equal(fingerprint(views[0]), fingerprint(views[1]));
});

test('les troupes envoyées ne dépassent pas la place libre de l’allié', () => {
  const g = match();
  ally(g);
  const [a, b] = [g.players[1]!, g.players[2]!];
  a.troops = 10000;
  b.troops = b.maxTroops - 30;
  const before = a.troops + b.troops;
  assert.ok(execute(g, 1, { kind: 'aid', other: 2, res: 'troops' }).ok);
  assert.equal(b.troops, b.maxTroops);
  assert.equal(a.troops + b.troops, before);
  g.players[1]!.aidReadyAt = 0;
  assert.equal(g.canAid(1, 2, 'troops').ok, false);
  assert.ok(g.canAid(1, 2, 'troops').reason?.includes('au complet'));
});
