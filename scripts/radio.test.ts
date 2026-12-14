import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NOTE_LIMIT, RADIO_LIMIT, readBlock, readReport, readTransmission } from '../src/radio';
import { Game } from '../src/game/game';
import { BLOCKED_KEY, MatchRadio } from '../src/ui/matchRadio';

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

test('modération · messages de blocage et de signalement reconstruits et bornés', () => {
  assert.deepEqual(readBlock({ kind: 'block', target: 2, on: true, extra: 1 }, 4), { kind: 'block', target: 2, on: true });
  for (const bad of [{ target: 0 }, { target: 5 }, { target: '2' }, { on: 'oui' }, { kind: 'report' }]) {
    assert.equal(readBlock({ kind: 'block', target: 2, on: true, ...bad }, 4), null);
  }
  assert.deepEqual(readReport({ kind: 'report', target: 3, reason: 'spam' }, 4), { kind: 'report', target: 3, reason: 'spam', note: '' });
  assert.equal(readReport({ kind: 'report', target: 3, reason: 'hate', note: ' a\u202e b ' }, 4)!.note, 'a b');
  for (const bad of [{ reason: 'toString' }, { reason: 'autre' }, { note: 'x'.repeat(NOTE_LIMIT + 1) }, { note: 4 }, { target: 9 }]) {
    assert.equal(readReport({ kind: 'report', target: 3, reason: 'spam', ...bad }, 4), null);
  }
});

test('modération · blocage local mémorisé par nom, signalement envoyé une seule fois', () => {
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v); },
  } });
  const g = new Game({ width: 150, height: 110, seed: 7, playerName: 'A', difficulty: 'easy', bots: 1, mapType: 'continents',
    seats: [{ name: 'A', color: 0 }, { name: 'B', color: 1 }, { name: 'C', color: 2 }] });
  const sent: object[] = [];
  const socket = { readyState: WebSocket.OPEN, send: (s: string) => { sent.push(JSON.parse(s)); } };
  const radio = new MatchRadio(g, socket, [1, 2, 3], true);
  assert.deepEqual(radio.people(), [2, 3]);
  const line = { kind: 'radio', from: 2, tick: 5, to: 'all', text: 'Bonsoir' } as const;
  radio.receive(line);
  radio.open(2);
  radio.block(2, true);
  assert.deepEqual(sent, [{ kind: 'block', target: 2, on: true }]);
  assert.equal(radio.get().to, 'all');
  assert.equal(radio.get().history.length, 0);
  assert.equal(radio.contact(2), false);
  radio.receive(line);
  assert.equal(radio.get().history.length, 0);
  assert.deepEqual(JSON.parse(saved.get(BLOCKED_KEY)!), ['B']);

  // Partie suivante : la nation B est bloquée dès le départ, y compris auprès du serveur.
  sent.length = 0;
  const next = new MatchRadio(g, socket, [1, 2, 3], true);
  assert.deepEqual(next.get().blocked, [2]);
  assert.deepEqual(sent, [{ kind: 'block', target: 2, on: true }]);
  next.block(2, false);
  assert.deepEqual(JSON.parse(saved.get(BLOCKED_KEY)!), []);

  sent.length = 0;
  radio.startReport(3);
  radio.submitReport();
  assert.deepEqual(sent, [], 'motif obligatoire');
  radio.editReport({ reason: 'abuse', note: ' Insultes\nrépétées ' });
  radio.submitReport();
  radio.submitReport();
  assert.deepEqual(sent, [{ kind: 'report', target: 3, reason: 'abuse', note: 'Insultes répétées' }]);
  radio.acknowledge({ kind: 'reportAck', target: 3, ok: true });
  assert.deepEqual(radio.get().reported, [3]);
  assert.ok(radio.isBlocked(3), 'bloqué en même temps, case cochée par défaut');
  assert.equal(radio.get().report, null);
  radio.startReport(3);
  assert.equal(radio.get().report, null, 'déjà signalé');

  // Serveur 0.4.8 : blocage local seulement, aucun message inconnu envoyé.
  sent.length = 0;
  const legacy = new MatchRadio(g, socket, [1, 2, 3]);
  legacy.block(3, true);
  legacy.startReport(2);
  assert.deepEqual(sent, []);
  assert.equal(legacy.get().report, null);
  delete (globalThis as { localStorage?: unknown }).localStorage;
});
