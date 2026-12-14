import { randomInt } from 'node:crypto';
import type { HttpServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { PLAYER_COLORS, TICK_MS, TPS } from '../src/game/constants';
import { Game } from '../src/game/game';
import type { GameOptions } from '../src/game/game';
import { advance, fingerprint, ROOM_CAPACITY, validCommand } from '../src/net/protocol';
import type { Directory, Frame, Message, Order, RoomSettings } from '../src/net/protocol';
import { isDifficulty, isMapType, isSize, sizeDims } from '../src/ui/options';
import { multiplayer } from './simulation';
import { EVIDENCE_LIMIT, readBlock, readReport, readTransmission } from '../src/radio';
import type { RadioError, RadioMessage, ReportAck, ReportRecord } from '../src/radio';

interface Peer {
  ws: WebSocket;
  name: string;
  color: number;
  id: number;
  ready: boolean;
  radio: boolean;
  broadcasts: number[];
  /** Joueurs dont ce joueur ne reçoit plus les messages, pour la partie en cours. */
  blocked: Set<number>;
  reported: Set<number>;
}
/** Dernières transmissions de la partie, en mémoire seulement, pour joindre des preuves à un signalement. */
interface Logged { from: number; tick: number; to: RadioMessage['to']; text: string; audience: number[] }
interface Room {
  code: string;
  public: boolean;
  settings: RoomSettings;
  seed: number;
  peers: Peer[];
  game?: Game;
  initialHash?: number;
  orders: Order[];
  left: number[];
  deadline: number;
  log: Logged[];
}

type Start = Extract<Message, { kind: 'start' }> & { radio: number[]; moderation: true };
function send(p: Peer, message: Message | Start | RadioMessage | RadioError | ReportAck) {
  if (p.ws.bufferedAmount > 256_000) p.ws.terminate();
  else if (p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify(message));
}

function lobby(room: Room) {
  const names = room.peers.map((p) => p.name);
  const colors = room.peers.map((p) => p.color);
  room.peers.forEach((p, i) => send(p, {
    kind: 'lobby', ...multiplayer, ...room.settings, code: room.code, public: room.public, seed: room.seed,
    names, colors, seat: i, host: i === 0,
  }));
}

/** Le serveur décide à chaque envoi qui peut recevoir le message, y compris après une rupture. */
function transmit(room: Room, game: Game, peer: Peer, raw: unknown) {
  const peers = room.peers;
  if (!peer.radio || !peer.ready || game.phase === 'ended') return;
  const fail = (reason: string) => send(peer, { kind: 'radioError', reason });
  const now = performance.now();
  peer.broadcasts = peer.broadcasts.filter(t => now - t < 4000);
  if (peer.broadcasts.length >= 3) return fail('Radio occupée. Patientez quelques secondes.');
  peer.broadcasts.push(now);
  const tx = readTransmission(raw, game.N);
  if (!tx || !game.player(peer.id)?.alive) return fail('Message radio non valide.');
  const recipients = peers.filter(p => p !== peer && p.radio && p.ready && p.ws.readyState === WebSocket.OPEN
    && game.player(p.id)?.alive && (tx.to === 'all' || tx.to === p.id || (tx.to === 'allies' && game.areAllied(peer.id, p.id))));
  if (!recipients.length) return fail('Aucun destinataire disponible sur ce canal.');
  const message = { ...tx, from: peer.id, tick: game.tick };
  // Un joueur bloqué n'est pas prévenu : son message part normalement, sans atteindre ceux qui l'ont bloqué.
  const delivered = recipients.filter(p => !p.blocked.has(peer.id));
  for (const recipient of delivered) send(recipient, message);
  send(peer, message);
  // Le journal retient les destinataires visés, blocage compris : bloquer puis signaler garde les preuves.
  room.log.push({ from: peer.id, tick: game.tick, to: tx.to, text: tx.text, audience: recipients.map(p => p.id) });
  if (room.log.length > 400) room.log.splice(0, room.log.length - 300);
}

/** Le dossier ne contient que les messages du joueur signalé adressés à l'auteur du signalement. */
function evidence(room: Room, reporter: number, target: number): ReportRecord['evidence'] {
  return room.log.filter(l => l.from === target && l.audience.includes(reporter)).slice(-EVIDENCE_LIMIT)
    .map(l => ({ tick: l.tick, channel: l.to === 'all' ? 'all' : l.to === 'allies' ? 'allies' : 'private', text: l.text }));
}

function start(room: Room) {
  const seats = room.peers.map(({ name, color }) => ({ name, color }));
  const { size, ...settings } = room.settings;
  const opts: GameOptions = { ...sizeDims(size), ...settings, seed: room.seed, seats, playerName: seats[0].name };
  room.game = new Game(opts);
  room.initialHash = fingerprint(room.game);
  room.deadline = Date.now() + 60_000;
  const radio = room.peers.flatMap((p, i) => p.radio ? [i + 1] : []);
  room.peers.forEach((p, i) => {
    p.id = i + 1;
    send(p, { kind: 'start', ...multiplayer, opts, pid: p.id, radio, moderation: true });
  });
}

function step(room: Room) {
  const g = room.game;
  if (!g || room.peers.some((p) => !p.ready) || g.phase === 'ended') return;
  const frame: Frame = { kind: 'frame', tick: g.tick + 1, orders: room.orders, left: room.left };
  room.orders = [];
  room.left = [];
  // Rejouer aussi les échecs de simulation, qui peuvent avoir consommé un identifiant ou du hasard.
  advance(g, frame);
  if (g.tick % (5 * TPS) === 0 || g.winner >= 0) frame.hash = fingerprint(g);
  for (const p of room.peers) send(p, frame);
  g.events.length = 0;
  if (g.winner >= 0) room.deadline = Date.now() + 60_000;
}

export interface RoomHooks {
  /** Reçoit chaque signalement validé. Par défaut, il est seulement écrit dans le journal. */
  report?: (record: ReportRecord) => void;
}

export function attachRooms(server: HttpServer, hooks: RoomHooks = {}) {
  const report = hooks.report ?? ((record: ReportRecord) => console.log('[signalement] ' + JSON.stringify(record)));
  const rooms = new Map<string, Room>();
  const viewers = new Set<Peer>();
  function directory(): Directory {
    const list: Directory['rooms'] = [];
    for (const room of rooms.values()) {
      if (!room.public || room.game || !room.peers.length || Date.now() > room.deadline) continue;
      list.push({ ...room.settings, code: room.code, host: room.peers[0].name, players: room.peers.length });
    }
    return { kind: 'rooms', ...multiplayer, rooms: list.reverse() };
  }
  function publish() {
    if (!viewers.size) return;
    const message = directory();
    for (const viewer of viewers) send(viewer, message);
  }
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/play') return; // laisser Vite traiter son propre WebSocket
    const origin = req.headers.origin;
    if (wss.clients.size >= 128 || (origin && !['http://', 'https://'].some((s) => origin === s + req.headers.host))) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws));
  });

  wss.on('connection', (ws) => {
    const peer: Peer = { ws, name: '', color: 0, id: 0, ready: false, radio: false, broadcasts: [], blocked: new Set(), reported: new Set() };
    let room: Room | undefined;
    let lastPong = Date.now();
    const timeout = setTimeout(() => { if (!room) ws.terminate(); }, 10_000);
    const reject = (reason: string) => {
      send(peer, { kind: 'error', reason });
      ws.close();
    };
    ws.on('pong', () => { lastPong = Date.now(); });
    const heartbeat = setInterval(() => {
      if (Date.now() - lastPong > 30_000) ws.terminate();
      else if (ws.readyState === WebSocket.OPEN) ws.ping();
    }, 10_000);
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      viewers.delete(peer);
      if (!room) return;
      room.peers = room.peers.filter((p) => p !== peer);
      if (!room.peers.length) rooms.delete(room.code);
      else if (room.game) room.left.push(peer.id);
      else lobby(room);
      if (room.public && !room.game) publish();
    });
    ws.on('message', (raw) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      let m;
      try { m = JSON.parse(raw.toString()); } catch { return reject('Message illisible'); }
      if (!m || typeof m !== 'object') return reject('Message invalide');
      if (!room) {
        if (m.kind === 'watch') {
          clearTimeout(timeout);
          viewers.add(peer);
          send(peer, directory());
          return;
        }
        viewers.delete(peer);
        if (m.simulation !== multiplayer.simulation) {
          return reject('Version du jeu incompatible avec le serveur v' + multiplayer.version + '. Actualisez le site avant de rejoindre un salon.');
        }
        if (typeof m.name !== 'string' || !m.name.trim()) return reject('Choisissez un nom de nation');
        peer.radio = m.radio === true;
        peer.name = m.name.trim().slice(0, 20);
        if (m.kind === 'create') {
          if (rooms.size >= 24) return reject('Serveur complet');
          if ((m.campaign !== undefined && typeof m.campaign !== 'boolean') || !isSize(m.size) || !isMapType(m.mapType) || !isDifficulty(m.difficulty) ||
            !Number.isInteger(m.seed) || !Number.isInteger(m.bots) || m.bots < 0 || m.bots > 6) return reject('Options invalides');
          let code: string;
          do { code = randomInt(36 ** 6).toString(36).padStart(6, '0').toUpperCase(); } while (rooms.has(code));
          const settings = { campaign: m.campaign === true, size: m.size, mapType: m.mapType, difficulty: m.difficulty, bots: m.bots };
          // Les anciens clients et les valeurs non booléennes restent privés.
          room = { code, public: m.public === true, settings, seed: m.seed >>> 0, peers: [], orders: [], left: [], deadline: Date.now() + 900_000, log: [] };
          rooms.set(code, room);
        } else if (m.kind === 'join') {
          const found = rooms.get(m.code);
          if (found?.game) return reject('Cette partie a déjà commencé.');
          if (!found || Date.now() > found.deadline) return reject('Salon introuvable ou invitation expirée.');
          if (found.peers.length >= ROOM_CAPACITY) return reject('Ce salon est complet.');
          room = found;
        } else return reject('Commande inconnue');
        const used = new Set(room.peers.map((p) => p.color));
        peer.color = Number.isInteger(m.color) && PLAYER_COLORS[m.color] && !used.has(m.color)
          ? m.color : PLAYER_COLORS.findIndex((_, i) => !used.has(i));
        if (room.peers.some((p) => p.name === peer.name)) peer.name = peer.name.slice(0, 15) + ' · ' + (peer.color + 1);
        clearTimeout(timeout);
        room.peers.push(peer);
        lobby(room);
        if (room.public) publish();
      } else if (!room.game) {
        if (m.kind === 'start' && room.peers[0] === peer && room.peers.length >= 2) {
          // Les très grands mondes partagent le même processus de simulation.
          const cells = [...rooms.values()].reduce((n, r) => n + (r.game?.N ?? 0), 0);
          const { width, height } = sizeDims(room.settings.size);
          if (cells + width * height > 4_096_000) {
            send(peer, { kind: 'error', reason: 'Serveur de parties chargé. Réessayez dans quelques instants.' });
            return;
          }
          start(room);
          if (room.public) publish();
        }
      } else if (m.kind === 'radio') {
        transmit(room, room.game, peer, m);
      } else if (m.kind === 'block') {
        const block = readBlock(m, room.game.players.length - 1);
        if (!block || block.target === peer.id) return;
        if (block.on) peer.blocked.add(block.target);
        else peer.blocked.delete(block.target);
      } else if (m.kind === 'report') {
        const game = room.game;
        const r = readReport(m, game.players.length - 1);
        // Un joueur déjà parti peut encore être signalé : son nom reste dans la partie.
        const name = r && game.player(r.target)?.name;
        const ack = (ok: boolean, reason?: string) => send(peer, { kind: 'reportAck', target: Number(m.target) || 0, ok, ...(reason && { reason }) });
        if (!r || !name || r.target === peer.id || game.player(r.target)?.isBot) return ack(false, 'Signalement non valide.');
        if (peer.reported.has(r.target)) return ack(false, 'Vous avez déjà signalé ce joueur pendant cette partie.');
        if (peer.reported.size >= 5) return ack(false, 'Limite de signalements atteinte pour cette partie.');
        peer.reported.add(r.target);
        report({
          version: multiplayer.version, reason: r.reason, note: r.note, reporter: peer.name, target: name,
          tick: game.tick, players: room.peers.length, evidence: evidence(room, peer.id, r.target),
        });
        ack(true);
      } else if (m.kind === 'ready') {
        if (peer.ready) return;
        // Aucun tick ne part avant que chaque navigateur ait généré la même carte.
        if (m.hash !== room.initialHash) return reject('La carte diffère de celle du serveur. Actualisez le site et relancez une partie.');
        peer.ready = true;
      } else if (peer.ready && room.game.phase !== 'ended') {
        if (!validCommand(m, room.game) || room.orders.filter((o) => o.pid === peer.id).length >= 5) return reject('Commande invalide ou trop fréquente');
        room.orders.push({ pid: peer.id, cmd: m });
      }
    });
  });
  let previous = performance.now(), lagMs = 0, peakLag = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    lagMs = Math.max(0, Math.round(now - previous - TICK_MS));
    peakLag = Math.max(peakLag, lagMs);
    previous = now;
    for (const room of rooms.values()) {
      if (Date.now() > room.deadline) {
        for (const p of room.peers) {
          if (!room.game || !p.ready || room.game.phase === 'ended') p.ws.close();
        }
      }
      step(room);
    }
  }, TICK_MS);
  server.on('close', () => {
    clearInterval(timer);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  });
  // Aucune donnée individuelle, aucun code de salon dans les mesures.
  return Object.assign(wss, { stats() {
    const all = [...rooms.values()];
    return {
      ...multiplayer, waiting: all.filter(r => !r.game).length,
      playing: all.filter(r => r.game && r.game.phase !== 'ended').length,
      players: all.reduce((n, r) => n + r.peers.length, 0), viewers: viewers.size,
      lagMs, peakLag, memoryMiB: Math.round(process.memoryUsage().rss / 1048576),
      uptime: Math.floor(process.uptime()),
    };
  } });
}
