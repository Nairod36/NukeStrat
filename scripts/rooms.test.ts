import { test } from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import type { Message } from '../src/net/protocol';
import { attachRooms } from './rooms';

test('salon privé, hôte, quatre places, ordres synchronisés et départ', { timeout: 10000 }, async (t) => {
  const server = createServer();
  const rooms = attachRooms(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  const clients: WebSocket[] = [];
  t.after(() => {
    for (const ws of [...clients, ...rooms.clients]) ws.terminate();
    server.close();
  });
  async function connect() {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/play');
    clients.push(ws);
    const queue: Message[] = [];
    ws.on('message', (raw) => queue.push(JSON.parse(raw.toString())));
    await once(ws, 'open');
    return {
      send(value: object) { ws.send(JSON.stringify(value)); },
      close() { ws.close(); },
      async next<K extends Message['kind']>(kind: K) {
        while (true) {
          const value = queue.shift();
          if (!value) {
            await once(ws, 'message');
          } else if (value.kind === kind) return value as Extract<Message, { kind: K }>;
          else if (value.kind === 'error') throw new Error(value.reason);
        }
      },
    };
  }
  const a = await connect();
  a.send({ kind: 'create', size: 'small', seed: 1, bots: 0, name: 'A', color: 2, difficulty: 'easy', mapType: 'continents' });
  const first = await a.next('lobby');
  assert.equal(first.host, true);
  const players = [a];
  for (const name of ['B', 'C', 'D', 'E']) {
    const peer = await connect();
    peer.send({ kind: 'join', name, color: 2, code: first.code });
    if (name === 'E') assert.match((await peer.next('error')).reason, /complet/);
    else {
      const room = await peer.next('lobby');
      assert.equal(room.host, false);
      players.push(peer);
    }
  }
  a.send({ kind: 'start' });
  const starts = await Promise.all(players.map((p) => p.next('start')));
  assert.deepEqual(starts.map((s) => s.pid), [1, 2, 3, 4]);
  assert.equal(new Set(starts[0].opts.seats!.map((s) => s.color)).size, 4);
  for (const peer of players) peer.send({ kind: 'ready' });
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
