import { readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';

// À exécuter au moment de publier le répertoire statique, jamais au démarrage du serveur.
const file = resolve(process.argv[2] ?? 'dist', 'version.json');
const release = JSON.parse(await readFile(file, 'utf8'));
if (!release.version || !Number.isFinite(Date.parse(release.builtAt))) throw new Error('Version de NukeStrat absente');
release.deployedAt = new Date().toISOString();
await writeFile(file + '.tmp', JSON.stringify(release) + '\n');
await rename(file + '.tmp', file);
console.log('NukeStrat v' + release.version + ' · ' + release.deployedAt);
