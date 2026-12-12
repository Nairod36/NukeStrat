import { createServer } from 'node:http';
import { attachRooms } from './rooms';

const server = createServer((req, res) => {
  // Écoute locale uniquement. Le proxy public ne relaie que /play.
  if (req.method === 'GET' && req.url === '/internal/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(rooms.stats()));
  }
  res.writeHead(404).end();
});
const rooms = attachRooms(server);
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1');
