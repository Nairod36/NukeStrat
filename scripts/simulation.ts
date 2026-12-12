import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

/** Identique entre deux compilations des mêmes règles, même si leurs dates diffèrent.
 * Le serveur autonome reçoit ces valeurs à la compilation et n'a pas besoin du dépôt. */
declare const __MULTIPLAYER__: { version: string; simulation: string };

function identify() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  const hash = createHash('sha256');
  for (const dir of ['game', 'net']) {
    const base = new URL('../src/' + dir + '/', import.meta.url);
    for (const name of readdirSync(base).filter(n => n.endsWith('.ts')).sort()) {
      hash.update(dir + '/' + name + '\0');
      hash.update(readFileSync(new URL(name, base), 'utf8').replace(/\r\n/g, '\n'));
      hash.update('\0');
    }
  }
  return { version, simulation: hash.digest('hex').slice(0, 24) };
}

export const multiplayer = typeof __MULTIPLAYER__ === 'undefined' ? identify() : __MULTIPLAYER__;
