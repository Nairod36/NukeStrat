import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Vérifie le processus qui tourne déjà, sans créer de salon ni toucher aux parties.
async function check() {
  const file = resolve(process.argv[2] ?? 'dist', 'version.json');
  const site = JSON.parse(await readFile(file, 'utf8'));
  if (!site.simulation) throw new Error('Signature absente de ' + file + '. Recompilez le site.');
  const url = 'ws://127.0.0.1:' + (process.env.PORT || 8787) + '/play';
  const socket = new WebSocket(url);
  const timeout = setTimeout(() => socket.close(), 5000);
  try {
    const data = await new Promise((resolve, reject) => {
      socket.onopen = () => socket.send(JSON.stringify({ kind: 'watch' }));
      socket.onmessage = event => resolve(event.data);
      socket.onerror = socket.onclose = () => reject(new Error('Serveur de salons inaccessible sur ' + url));
    });
    const server = JSON.parse(data);
    if (server?.kind !== 'rooms' || server.simulation !== site.simulation) {
      throw new Error('Site v' + site.version + ' et serveur de salons incompatibles. Publiez les deux dossiers de la même compilation et redémarrez le service.');
    }
    console.log('Site v' + site.version + ' et serveur v' + server.version + ' compatibles · ' + site.simulation);
  } finally {
    clearTimeout(timeout);
    socket.close();
  }
}

check().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
