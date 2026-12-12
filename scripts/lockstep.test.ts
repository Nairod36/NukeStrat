import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, type GameOptions } from '../src/game/game';
import { TPS } from '../src/game/constants';
import { Lockstep } from '../src/net/lockstep';
import { advance, fingerprint, type Frame } from '../src/net/protocol';

const opts: GameOptions = {
  width: 320, height: 200, seed: 42, mapType: 'archipelago', difficulty: 'normal', bots: 2,
  playerName: 'A', seats: [{ name: 'A', color: 2 }, { name: 'B', color: 0 }],
};

function next(server: Game, orders: Frame['orders'] = [], left: number[] = []): Frame {
  const frame: Frame = { kind: 'frame', tick: server.tick + 1, orders, left };
  advance(server, frame);
  if (frame.tick % (5 * TPS) === 0) frame.hash = fingerprint(server);
  server.events.length = 0;
  return frame;
}

test('reprise pendant le placement sans double confirmation ni perte du point de vue', () => {
  const server = new Game(opts);
  const local = new Game(opts, 2);
  const sync = new Lockstep(local);
  const results: boolean[] = [];
  const first = server.map.spawnable.indexOf(1);
  const last = server.map.spawnable.lastIndexOf(1);
  assert.equal(fingerprint(local), fingerprint(server));
  for (let tick = 1; tick <= 400; tick++) {
    const orders: Frame['orders'] = [];
    if (tick === 3) orders.push({ pid: 1, cmd: { kind: 'spawn', tile: first } });
    if (tick === 9 || tick === 100) orders.push({ pid: 2, cmd: { kind: 'spawn', tile: last } });
    if (tick === 70) {
      local.rng.next();
      assert.notEqual(fingerprint(local), fingerprint(server));
      local.human.credits += 5;
      local.owner[last] = 1; // Le choix du joueur au tour 100 échouerait localement.
    }
    if (tick === 215) orders.push({ pid: 2, cmd: { kind: 'logging', enabled: true } });
    const frame = next(server, orders, tick === 80 ? [1] : []);
    const outcome = sync.receive(frame, r => results.push(r.ok));
    assert.equal(outcome, tick === 100 ? 'recovered' : 'ok');
    assert.equal(local.tick, tick);
    if (frame.hash !== undefined) assert.equal(fingerprint(local), frame.hash);
    if (tick === 100) {
      assert.equal(local.players[1]?.isBot, true);
      assert.equal(local.human.id, 2);
      assert.equal(local.human.spawnTile, last);
      assert.deepEqual(results, [true, true]);
      assert.equal(local.events.length, 0);
    }
    local.events.length = 0;
  }
  assert.equal(local.phase, 'play');
  assert.deepEqual(local.owner, server.owner);
  assert.deepEqual(results, [true, true, true]);
});

test('une trame manquante ou répétée ne fait pas avancer la simulation', () => {
  const server = new Game(opts);
  const local = new Game(opts);
  const sync = new Lockstep(local);
  const frame = next(server);
  assert.equal(sync.receive({ ...frame, tick: 2 }), 'gap');
  assert.equal(local.tick, 0);
  assert.equal(sync.receive(frame), 'ok');
  assert.equal(sync.receive(frame), 'gap');
  assert.equal(local.tick, 1);
});

test('une reprise qui ne correspond pas au serveur ne remplace jamais la partie', () => {
  const local = new Game(opts);
  const sync = new Lockstep(local);
  const owner = local.owner;
  const server = new Game(opts);
  const frame = next(server);
  frame.hash = fingerprint(server) ^ 1;
  assert.equal(sync.receive(frame), 'diverged');
  assert.equal(local.owner, owner);
});

test('la reprise est limitée à une tentative et à la première minute', () => {
  for (const firstDrift of [50, 60 * TPS + 50]) {
    const server = new Game(opts);
    const local = new Game(opts);
    const sync = new Lockstep(local);
    for (let tick = 1; tick <= 60 * TPS + 50; tick++) {
      const drift = tick === firstDrift || tick === firstDrift + 50;
      if (drift) local.human.credits += 5;
      const outcome = sync.receive(next(server));
      if (!drift) assert.equal(outcome, 'ok');
      else if (tick === 50) assert.equal(outcome, 'recovered');
      else {
        assert.equal(outcome, 'diverged');
        break;
      }
    }
  }
});
