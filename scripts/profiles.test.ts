import { test } from 'node:test';
import assert from 'node:assert/strict';
import { api, ProfileUnavailable } from '../src/ui/profiles';

test('profils · une page de jeu servie avec le statut 200 ne vaut pas une session', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html; charset=UTF-8' } }));
  await assert.rejects(api('me'), /page du jeu/);
});

test('profils · panne du proxy, réponse JSON invalide et retour en ligne', async t => {
  const responses = [
    new Response('bad gateway', { status: 502 }),
    new Response('invalid', { headers: { 'Content-Type': 'application/json' } }),
    Response.json({}), Response.json(null), Response.json({ error: 'Identifiants invalides' }, { status: 401 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (let i=0; i<3; i++) await assert.rejects(api('me'), ProfileUnavailable);
  assert.equal(await api('me'), null);
  await assert.rejects(api('login', {}), /Identifiants invalides/);
});
