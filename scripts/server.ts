import { createServer } from 'node:http';
import type { ReportRecord } from '../src/radio';
import { attachRooms } from './rooms';

// Port interne du service de profils, jamais relayé par le proxy public.
const reports = process.env.NS_REPORTS_URL ?? 'http://127.0.0.1:8789/internal/report';

/** Le journal du service garde une trace complète si le service de profils ne répond pas. */
async function report(record: ReportRecord) {
  const line = JSON.stringify(record);
  try {
    const res = await fetch(reports, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: line, signal: AbortSignal.timeout(4000), redirect: 'error',
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    console.log('[signalement] transmis · ' + record.reason);
  } catch (e) {
    console.error('[signalement] non transmis (' + (e as Error).message + ') ' + line);
  }
}

const server = createServer((req, res) => {
  // Écoute locale uniquement. Le proxy public ne relaie que /play.
  if (req.method === 'GET' && req.url === '/internal/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(rooms.stats()));
  }
  res.writeHead(404).end();
});
const rooms = attachRooms(server, { report: record => void report(record) });
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1');
