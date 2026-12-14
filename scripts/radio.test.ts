import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RADIO_LIMIT, readTransmission } from '../src/radio';
import { Game } from '../src/game/game';
import { MatchRadio } from '../src/ui/matchRadio';

test('radio · texte borné, repère sur la carte et destinataire explicite', () => {
  const msg = { kind: 'radio', to: 'allies', text: '  On\nse\u202erejoint ?   ', tile: 99 };
  assert.deepEqual(readTransmission(msg, 100), { ...msg, text: 'On se rejoint ?' });
  assert.ok(readTransmission({ ...msg, text: 'é'.repeat(RADIO_LIMIT) }, 100));
  for (const patch of [{ tile: -1 }, { tile: 100 }, { tile: 4.2 }, { tile: '12' }, { text: ' \t\u200b' },
    { text: 'x'.repeat(RADIO_LIMIT + 1) }, { text: { content: 'texte' } }, { kind: 'spawn' },
    { to: null }, { to: 'a' }, { to: '2' }, { to: 0 }, { to: 1.1 }]) {
    assert.equal(readTransmission({ ...msg, ...patch }, 100), null);
  }
});

test('radio · accusés de réception, brouillon, mode discret et historique limité à la partie', () => {
  const g = new Game({ width: 150, height: 110, seed: 7, playerName: 'A', difficulty: 'easy', bots: 1,
    mapType: 'continents', seats: [{ name: 'A', color: 0 }, { name: 'B', color: 1 }] });
  const sent: string[] = [];
  const socket = { readyState: WebSocket.OPEN, send: (s: string) => { sent.push(s); } };
  const radio = new MatchRadio(g, socket, [1, 2]);
  assert.ok(radio.contact(2));
  assert.ok(!radio.contact(1) && !radio.contact(3));
  const line = { kind: 'radio', from: 2, tick: 5, to: 1, text: 'Bonsoir' } as const;
  for (let tick = 0; tick < 45; tick++) radio.receive({ ...line, tick });
  assert.equal(radio.get().history.length, 40);
  assert.equal(radio.get().history[0].tick, 5);
  assert.ok(radio.get().unread);
  radio.open(2);
  radio.set({ draft: 'Hello', tile: 26 });
  radio.send();
  radio.send();
  assert.deepEqual(sent.map(s => JSON.parse(s)), [{ kind: 'radio', to: 2, text: 'Hello', tile: 26 }]);
  radio.receive({ kind: 'radioError', reason: 'Limite' });
  assert.equal(radio.get().draft, 'Hello');
  radio.send('Reçu');
  radio.receive({ ...line, text: 'Reçu', tile: 26, from: 1, to: 2 });
  assert.equal(radio.get().mode, 'closed');
  assert.equal(radio.get().draft, 'Hello');
  assert.equal(radio.get().tile, undefined);
  radio.set({ quiet: true });
  radio.receive(line);
  assert.equal(radio.get().unread, 0);
  g.player(2)!.isBot = true;
  assert.equal(radio.contact(2), false);
  assert.equal(new MatchRadio(g, socket, [1, 2]).get().history.length, 0);
});
