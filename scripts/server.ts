import { createServer } from 'node:http';
import { attachRooms } from './rooms';

const server = createServer((_, res) => res.writeHead(404).end());
attachRooms(server);
server.listen(Number(process.env.PORT ?? 8787), '127.0.0.1');
