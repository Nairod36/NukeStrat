import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { invitationLink, readRoomMessage as readMessage, roomCode } from '../src/ui/rooms';
import { once } from 'node:events';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { fingerprint, type Message } from '../src/net/protocol';
import { SPAWN_SECONDS, TICK_MS } from '../src/game/constants';
import type { RadioMessage, RadioError, ReportAck, ReportRecord } from '../src/radio';
import { Game } from '../src/game/game';
import { multiplayer } from './simulation';
import { attachRooms, type RoomHooks } from './rooms';

type Incoming = Message | RadioMessage | RadioError | ReportAck;
const readRoomMessage = (data: unknown) => readMessage(data, multiplayer.simulation);

async function setup(t: TestContext, hooks?: RoomHooks) {
  const server = createServer();
  const rooms = attachRooms(server, hooks);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const clients: WebSocket[] = [];
  t.after(async () => {
    // Fermer les sockets et leurs intervalles avant le prochain changement d’horloge.
    const pending = [...clients, ...rooms.clients].filter(ws => ws.readyState !== WebSocket.CLOSED);
    const closed = pending.map(ws => once(ws, 'close'));
    for (const ws of pending) ws.terminate();
    await Promise.all([...closed, new Promise<void>(resolve => server.close(() => resolve()))]);
  });
  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/play');
    clients.push(ws);
    const queue: Incoming[] = [];
    ws.on('message', (raw) => queue.push(JSON.parse(raw.toString())));
    await once(ws, 'open');
    return {
      send(value: object) { ws.send(JSON.stringify(value)); },
      close() { ws.close(); },
      async flush() { ws.ping(); await once(ws, 'pong'); },
      radioMessages() { return queue.filter(m => m.kind === 'radio'); },
      async next<K extends Incoming['kind']>(kind: K) {
        while (true) {
          const value = queue.shift();
          if (!value) {
            await once(ws, 'message');
          } else if (value.kind === kind) return value as Extract<Incoming, { kind: K }>;
          else if (value.kind === 'error') throw new Error(value.reason);
        }
      },
    };
  }
  return connect;
}

test('salon privé, hôte, quatre places, ordres synchronisés et départ', { timeout: 10000 }, async (t) => {
  const connect = await setup(t);
  const a = await connect();
  a.send({ simulation: multiplayer.simulation, kind: 'create', campaign: true, size: 'small', seed: 1, bots: 0, name: 'A', color: 2, difficulty: 'easy', mapType: 'continents' });
  const first = await a.next('lobby');
  assert.equal(first.host, true);
  assert.equal(first.campaign, true);
  assert.equal(first.public, false);
  const players = [a];
  for (const name of ['B', 'C', 'D', 'E']) {
    const peer = await connect();
    peer.send({ simulation: multiplayer.simulation, kind: 'join', name, color: 2, code: first.code });
    if (name === 'E') assert.match((await peer.next('error')).reason, /complet/);
    else {
      const room = await peer.next('lobby');
      assert.equal(room.host, false);
      players.push(peer);
    }
  }
  a.send({ kind: 'start' });
  const starts = await Promise.all(players.map((p) => p.next('start')));
  for (const msg of starts) assert.deepEqual(readRoomMessage(JSON.stringify(msg)), msg);
  assert.ok(starts.every(msg => msg.opts.campaign === true));
  assert.deepEqual(starts.map((s) => s.pid), [1, 2, 3, 4]);
  assert.equal(new Set(starts[0].opts.seats!.map((s) => s.color)).size, 4);
  players.forEach((peer, i) => {
    const { opts, pid } = starts[i];
    peer.send({ kind: 'ready', hash: fingerprint(new Game(opts, pid)) });
  });
  players[1].send({ kind: 'spawn', tile: 123, pid: 1 });
  async function orderFrame(peer: typeof a) {
    for (;;) {
      const m = await peer.next('frame');
      if (m.orders.length) return m;
    }
  }
  const frames = await Promise.all(players.map(orderFrame));
  assert.equal(frames[0].orders[0].pid, 2);
  assert.deepEqual(frames[3], frames[0]);
  players[2].close();
  let next;
  do { next = await a.next('frame'); } while (!next.left.length);
  assert.deepEqual(next.left, [3]);
});

const options = { ...multiplayer, kind: 'create', size: 'small', seed: 7, bots: 2, color: 2, difficulty: 'easy', mapType: 'mixed' };

test('les réponses anciennes ou incomplètes ne parviennent pas à la salle d’attente', () => {
  const legacy = { kind: 'lobby', code: 'ABC123', names: ['A'], host: true, bots: 0 };
  const lobby = { ...options, ...legacy, public: true, seat: 0, colors: [0] };
  assert.deepEqual(readRoomMessage(JSON.stringify(lobby)), lobby);
  for (const message of [legacy, null, { ...lobby, colors: [] }, { ...lobby, colors: [99] },
    { ...lobby, size: 'inconnue' }, { ...lobby, seat: 1 }, { ...lobby, seed: undefined },
    { kind: 'rooms', rooms: [null] }, { kind: 'rooms', rooms: [{ code: 'ABC123' }] }]) {
    assert.equal(readRoomMessage(JSON.stringify(message)), null);
  }
  assert.equal(readRoomMessage('réponse illisible'), null);
  const error = { kind: 'error', reason: 'Version incompatible' };
  assert.deepEqual(readRoomMessage(JSON.stringify(error)), error);
  const start = { ...multiplayer, kind: 'start', opts: { seats: [{ name: 'A', color: 2 }] }, pid: 1 };
  for (const msg of [{ kind: 'rooms', ...multiplayer, rooms: [] }, lobby, start]) {
    for (const simulation of [undefined, 'autres-règles']) {
      assert.equal(readRoomMessage(JSON.stringify({ ...msg, simulation })), null);
    }
  }
});

test('les anciens clients ne peuvent ni créer un salon ni le rejoindre par invitation', { timeout: 10000 }, async t => {
  const connect = await setup(t);
  const host = await connect();
  host.send({ ...options, name: 'A' });
  const { code } = await host.next('lobby');
  for (const simulation of [undefined, 'autres-règles']) {
    for (const request of [options, { kind: 'join', code }]) {
      const guest = await connect();
      guest.send({ ...request, name: 'B', simulation });
      assert.match((await guest.next('error')).reason, /incompatible/);
    }
  }
  const guest = await connect();
  guest.send({ kind: 'join', code, name: 'C', simulation: multiplayer.simulation });
  assert.deepEqual((await guest.next('lobby')).names, ['A', 'C']);
});

test('la carte est vérifiée avant le premier tour et un joueur écarté ne bloque pas les autres', { timeout: 10000 }, async t => {
  const connect = await setup(t);
  const host = await connect();
  host.send({ ...options, name: 'A' });
  const { code } = await host.next('lobby');
  const guest = await connect();
  guest.send({ kind: 'join', code, name: 'B', simulation: multiplayer.simulation });
  await guest.next('lobby');
  host.send({ kind: 'start' });
  const { opts } = await host.next('start');
  await guest.next('start');
  const hash = fingerprint(new Game(opts));
  host.send({ kind: 'ready', hash });
  guest.send({ kind: 'ready', hash: hash ^ 1 });
  assert.match((await guest.next('error')).reason, /carte diffère/);
  const first = await host.next('frame');
  assert.equal(first.tick, 1);
  assert.deepEqual(first.left, [2]);
});

test('un visiteur peut vérifier l’annuaire puis créer un salon public sur la même connexion', { timeout: 10000 }, async (t) => {
  const connect = await setup(t);
  const guest = await connect();
  guest.send({ kind: 'watch' });
  await guest.next('rooms');
  const host = await connect();
  host.send({ kind: 'watch' });
  const directory = await host.next('rooms');
  assert.deepEqual(readRoomMessage(JSON.stringify(directory)), { kind: 'rooms', ...multiplayer, rooms: [] });
  host.send({ ...options, name: 'A', public: true });
  const first = await host.next('lobby');
  assert.deepEqual(readRoomMessage(JSON.stringify(first)), first);
  assert.equal(first.public, true);
  const list = await guest.next('rooms');
  assert.deepEqual(readRoomMessage(JSON.stringify(list)), list);
  assert.deepEqual(list.rooms.map((room) => room.code), [first.code]);
  guest.send({ simulation: multiplayer.simulation, kind: 'join', name: 'B', code: first.code });
  const joined = await guest.next('lobby');
  assert.deepEqual(readRoomMessage(JSON.stringify(joined)), joined);
  assert.deepEqual(joined.names, ['A', 'B']);
  assert.equal(joined.code, first.code);
});

test('annuaire en direct, salons privés invisibles, changement d’hôte et fermeture', { timeout: 10000 }, async (t) => {
  const connect = await setup(t);
  const hidden = await connect();
  hidden.send({ ...options, name: 'Privé', public: false });
  const secret = await hidden.next('lobby');
  const observer = await connect();
  observer.send({ kind: 'watch' });
  assert.deepEqual((await observer.next('rooms')).rooms, []);
  const invited = await connect();
  invited.send({ simulation: multiplayer.simulation, kind: 'join', code: secret.code, name: 'Invité' });
  assert.equal((await invited.next('lobby')).public, false);

  const host = await connect();
  host.send({ ...options, name: 'A', public: true });
  const { code } = await host.next('lobby');
  const expected = { code, campaign: false, host: 'A', players: 1, size: 'small', bots: 2, difficulty: 'easy', mapType: 'mixed' };
  assert.deepEqual((await observer.next('rooms')).rooms, [expected]);
  const guest = await connect();
  guest.send({ simulation: multiplayer.simulation, kind: 'join', name: 'B', code, color: 2 });
  const lobby = await guest.next('lobby');
  assert.equal(lobby.public, true);
  assert.equal(lobby.seat, 1);
  assert.equal(lobby.seed, options.seed);
  assert.notEqual(lobby.colors[0], lobby.colors[1]);
  assert.deepEqual((await observer.next('rooms')).rooms, [{ ...expected, players: 2 }]);
  host.close();
  const promoted = await guest.next('lobby');
  assert.equal(promoted.host, true);
  assert.equal(promoted.seat, 0);
  assert.deepEqual((await observer.next('rooms')).rooms, [{ ...expected, host: 'B' }]);
  guest.close();
  assert.deepEqual((await observer.next('rooms')).rooms, []);
  const late = await connect();
  late.send({ simulation: multiplayer.simulation, kind: 'join', code, name: 'C' });
  assert.match((await late.next('error')).reason, /introuvable/);
});

test('un salon public complet peut se rouvrir et disparaît dès le lancement', { timeout: 10000 }, async (t) => {
  const connect = await setup(t);
  const host = await connect();
  host.send({ ...options, name: 'A', public: true });
  const { code } = await host.next('lobby');
  const browser = await connect();
  browser.send({ kind: 'watch' });
  assert.equal((await browser.next('rooms')).rooms[0].code, code);
  const guests = [];
  for (const name of ['B', 'C', 'D']) {
    const p = await connect();
    guests.push(p);
    p.send({ simulation: multiplayer.simulation, kind: 'join', code, name });
    assert.equal((await browser.next('rooms')).rooms[0].players, guests.length + 1);
  }
  guests[0].close();
  assert.equal((await browser.next('rooms')).rooms[0].players, 3);
  host.send({ kind: 'start' });
  const { opts } = await host.next('start');
  assert.equal(opts.seats?.length, 3);
  assert.equal(opts.mapType, options.mapType);
  assert.equal(opts.seed, options.seed);
  assert.deepEqual((await browser.next('rooms')).rooms, []);
  const late = await connect();
  late.send({ simulation: multiplayer.simulation, kind: 'join', code, name: 'E' });
  assert.match((await late.next('error')).reason, /commencé/);
});

test('le lien ne conserve que le code et le chemin de la page hébergée', () => {
  assert.equal(invitationLink('https://example.org/jeu/?auto=1&seed=4#guide', '02ZK7H'), 'https://example.org/jeu/?salon=02ZK7H');
  assert.equal(roomCode(' 02zk7h '), '02ZK7H');
  for (const invalid of ['', 'abc', 'ABC1234', 'A?C123', 'abc 12']) assert.equal(roomCode(invalid), '');
});

test('un format de campagne mal formé ne peut pas démarrer un salon', { timeout: 10000 }, async t => {
  const connect = await setup(t);
  const a = await connect();
  a.send({ ...options, name: 'A', campaign: 'false' });
  assert.match((await a.next('error')).reason, /Options invalides/);
});

async function radioMatch(t: TestContext, hooks?: RoomHooks) {
  const connect = await setup(t, hooks);
  const a = await connect();
  a.send({ ...options, name: 'A', radio: true, public: true });
  const { code } = await a.next('lobby');
  const peers = [a];
  for (const name of ['B', 'C', 'Ancien']) {
    const p = await connect();
    p.send({ ...multiplayer, kind: 'join', code, name, radio: name !== 'Ancien' });
    await p.next('lobby');
    peers.push(p);
  }
  a.send({ kind: 'start' });
  const starts = await Promise.all(peers.map(p => p.next('start')));
  const first = starts[0];
  assert.deepEqual('radio' in first && first.radio, [1, 2, 3]);
  assert.equal('moderation' in first && first.moderation, true);
  const hash = fingerprint(new Game(first.opts));
  for (const p of peers) p.send({ kind: 'ready', hash });
  await Promise.all(peers.map(p => p.flush()));
  return peers;
}

test('radio privée, annonce publique et ancien client restent hors des ordres de simulation', { timeout: 10000 }, async t => {
  const [a, b, c, legacy] = await radioMatch(t);
  a.send({ kind: 'radio', from: 3, tick: -1, to: 2, text: '  Salut\nB ', tile: 0, extra: 'ignoré' });
  const msg = await b.next('radio');
  assert.deepEqual(msg, { kind: 'radio', from: 1, tick: msg.tick, to: 2, text: 'Salut B', tile: 0 });
  assert.ok(msg.tick >= 0);
  assert.deepEqual(await a.next('radio'), msg);
  a.send({ kind: 'radio', to: 'all', text: 'Bonjour' });
  assert.equal((await c.next('radio')).text, 'Bonjour');
  assert.equal((await b.next('radio')).text, 'Bonjour');
  a.send({ kind: 'radio', to: 4, text: 'Ancien client' });
  assert.match((await a.next('radioError')).reason, /destinataire/);
  a.send({ kind: 'radio', to: 2, text: 'Trop vite' });
  assert.match((await a.next('radioError')).reason, /Patientez/);
  await legacy.flush();
  assert.deepEqual(legacy.radioMessages(), []);
  await b.flush();
  assert.deepEqual(b.radioMessages(), []);
  legacy.send({ kind: 'spawn', tile: 123 });
  for (const p of [a, b, c, legacy]) {
    let frame;
    do { frame = await p.next('frame'); } while (!frame.orders.length);
    assert.deepEqual(frame.orders, [{ pid: 4, cmd: { kind: 'spawn', tile: 123 } }]);
  }
});

test('radio alliée réservée aux alliés actuels, sans repli public après rupture', { timeout: 15000 }, async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const [a, b, c] = await radioMatch(t);
  t.mock.timers.tick(SPAWN_SECONDS * 1000);
  a.send({ kind: 'request', other: 2 });
  await a.flush();
  t.mock.timers.tick(TICK_MS);
  b.send({ kind: 'respond', other: 1, accept: true });
  await b.flush();
  t.mock.timers.tick(TICK_MS);
  a.send({ kind: 'radio', to: 'allies', text: 'Ensemble' });
  assert.equal((await b.next('radio')).text, 'Ensemble');
  b.send({ kind: 'break', other: 1 });
  await b.flush();
  t.mock.timers.tick(TICK_MS);
  a.send({ kind: 'radio', to: 'allies', text: 'Après rupture' });
  assert.match((await a.next('radioError')).reason, /destinataire/);
  await Promise.all([b.flush(), c.flush()]);
  assert.deepEqual(b.radioMessages(), []);
  assert.deepEqual(c.radioMessages(), []);
});

test('blocage discret et signalement avec les seuls messages adressés à son auteur', { timeout: 10000 }, async t => {
  const reports: ReportRecord[] = [];
  const [a, b, c, legacy] = await radioMatch(t, { report: r => reports.push(r) });
  b.send({ kind: 'block', target: 1, on: true });
  b.send({ kind: 'block', target: 'A', on: true });
  b.send({ kind: 'block', target: 2, on: true });
  await b.flush();
  a.send({ kind: 'radio', to: 'all', text: 'Insulte publique' });
  assert.equal((await c.next('radio')).text, 'Insulte publique');
  assert.equal((await a.next('radio')).text, 'Insulte publique');
  await b.flush();
  assert.deepEqual(b.radioMessages(), []);
  await new Promise(resolve => setTimeout(resolve, 4100));
  // Le joueur bloqué n'est pas prévenu : son message privé semble parti normalement.
  a.send({ kind: 'radio', to: 2, text: 'Message privé à B' });
  assert.equal((await a.next('radio')).text, 'Message privé à B');
  await Promise.all([b.flush(), c.flush()]);
  assert.deepEqual(b.radioMessages(), []);
  assert.deepEqual(c.radioMessages(), []);

  c.send({ kind: 'report', target: 1, reason: 'abuse', note: ' trop\n méchant ' });
  assert.deepEqual(await c.next('reportAck'), { kind: 'reportAck', target: 1, ok: true });
  assert.equal(reports.length, 1);
  assert.deepEqual({ ...reports[0], version: '' }, {
    version: '', reason: 'abuse', note: 'trop méchant', reporter: 'C', target: 'A', tick: reports[0].tick, players: 4,
    evidence: [{ tick: reports[0].evidence[0].tick, channel: 'all', text: 'Insulte publique' }],
  });
  c.send({ kind: 'report', target: 1, reason: 'spam' });
  assert.match((await c.next('reportAck')).reason!, /déjà signalé/);
  for (const bad of [{ target: 3, reason: 'abuse' }, { target: 1, reason: 'inconnu' }, { target: 9, reason: 'abuse' },
    { target: 1, reason: 'abuse', note: 'x'.repeat(281) }]) {
    c.send({ kind: 'report', ...bad });
    assert.equal((await c.next('reportAck')).ok, false);
  }
  // B a bloqué A avant de le signaler : les messages qui lui étaient adressés restent dans le dossier.
  b.send({ kind: 'report', target: 1, reason: 'abuse' });
  assert.equal((await b.next('reportAck')).ok, true);
  assert.deepEqual(reports[1].evidence.map(e => [e.channel, e.text]), [['all', 'Insulte publique'], ['private', 'Message privé à B']]);
  assert.equal(reports.length, 2);

  // Débloquer rétablit la réception. Les messages de modération ne deviennent jamais des ordres.
  b.send({ kind: 'block', target: 1, on: false });
  await b.flush();
  a.send({ kind: 'radio', to: 2, text: 'Paix' });
  assert.equal((await b.next('radio')).text, 'Paix');
  legacy.send({ kind: 'spawn', tile: 123 });
  let frame;
  do { frame = await a.next('frame'); } while (!frame.orders.length);
  assert.deepEqual(frame.orders, [{ pid: 4, cmd: { kind: 'spawn', tile: 123 } }]);
});
