import { useEffect, useRef, useState } from 'react';
import { PLAYER_COLORS } from '../game/constants';
import { ROOM_CAPACITY } from '../net/protocol';
import type { GameOptions } from '../game/game';
import type { Lobby, Message, PublicRoom, RoomSettings } from '../net/protocol';
import type { Session } from './App';
import { isDifficulty, isMapType, isSize, NAME_KEY, store } from './options';

export function invitationLink(href: string, code: string) {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('salon', code);
  return url.href;
}

export function roomCode(value: string) {
  const code = value.trim().toUpperCase();
  return /^[A-Z0-9]{6}$/.test(code) ? code : '';
}

const incompatible = 'Cette version du serveur ne prend pas en charge les salons actuels. Une mise à jour du serveur est nécessaire.';
const unavailable = 'Le serveur de salons est inaccessible. Vérifiez votre connexion ou réessayez plus tard.';

function validSettings(r: RoomSettings) {
  return r && isSize(r.size) && isMapType(r.mapType) && isDifficulty(r.difficulty)
    && Number.isInteger(r.bots) && r.bots >= 0 && r.bots <= 6;
}

// Les anciens serveurs envoient uniquement code, noms, hôte et nombre d’IA.
// Refuser ces réponses avant que React ne lise une couleur ou une carte absente.
export function readRoomMessage(data: unknown): Message | null {
  if (typeof data !== 'string') return null;
  let m: Message;
  try { m = JSON.parse(data); } catch { return null; }
  if (!m || typeof m !== 'object') return null;
  switch (m.kind) {
    case 'rooms':
      return Array.isArray(m.rooms) && m.rooms.every((r) => validSettings(r)
        && typeof r.code === 'string' && !!roomCode(r.code) && typeof r.host === 'string'
        && Number.isInteger(r.players) && r.players >= 1 && r.players <= ROOM_CAPACITY) ? m : null;
    case 'lobby':
      return validSettings(m) && typeof m.code === 'string' && roomCode(m.code) !== ''
        && typeof m.public === 'boolean' && Number.isInteger(m.seed)
        && Array.isArray(m.names) && m.names.length >= 1 && m.names.length <= ROOM_CAPACITY
        && m.names.every((name) => typeof name === 'string' && name.trim())
        && Array.isArray(m.colors) && m.colors.length === m.names.length
        && m.colors.every((color) => Number.isInteger(color) && !!PLAYER_COLORS[color])
        && Number.isInteger(m.seat) && m.seat >= 0 && m.seat < m.names.length
        && m.host === (m.seat === 0) ? m : null;
    case 'error': return typeof m.reason === 'string' ? m : null;
    case 'start': return m.opts && Number.isInteger(m.pid) ? m : null;
    default: return null;
  }
}

function connect() {
  try {
    return new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play');
  } catch {
    return null;
  }
}

type DirectoryState = { status: 'loading' | 'online' | 'offline' | 'incompatible'; rooms: PublicRoom[] };

export function useDirectory(active: boolean) {
  const [directory, setDirectory] = useState<DirectoryState>({ status: 'loading', rooms: [] });
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!active) return;
    if (location.protocol === 'file:') {
      setDirectory({ status: 'offline', rooms: [] });
      return;
    }
    setDirectory({ status: 'loading', rooms: [] });
    const ws = connect();
    if (!ws) {
      setDirectory({ status: 'offline', rooms: [] });
      return;
    }
    let outdated = false;
    let timer = window.setTimeout(() => ws.close(), 8000);
    ws.onopen = () => ws.send(JSON.stringify({ kind: 'watch' }));
    ws.onmessage = ({ data }) => {
      const msg = readRoomMessage(data);
      if (msg?.kind !== 'rooms') {
        outdated = true;
        ws.close();
        return;
      }
      clearTimeout(timer);
      setDirectory({ status: 'online', rooms: msg.rooms });
    };
    ws.onclose = () => {
      clearTimeout(timer);
      setDirectory({ status: outdated ? 'incompatible' : 'offline', rooms: [] });
      timer = window.setTimeout(() => retry((n) => n + 1), 15000);
    };
    return () => {
      clearTimeout(timer);
      ws.onopen = ws.onmessage = ws.onclose = null;
      ws.close();
    };
  }, [active, attempt]);
  return { ...directory, refresh: () => retry((n) => n + 1) };
}

type Request = { kind: 'join'; code: string } | ({ kind: 'create'; public: boolean; seed: number } & RoomSettings);

export function useRoom(name: string, color: number, onStart: (opts: GameOptions, session: Session) => void) {
  const [lobby, setLobby] = useState<Lobby>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(() => !!roomCode(new URL(location.href).searchParams.get('salon') ?? ''));
  const socket = useRef<WebSocket | null>(null);
  const timeout = useRef(0);

  function disconnect() {
    clearTimeout(timeout.current);
    const ws = socket.current;
    socket.current = null;
    ws?.close();
  }

  function leave(reason = '') {
    disconnect();
    setLobby(undefined);
    setBusy(false);
    setError(reason);
  }

  function enter(request: Request) {
    if (socket.current) return;
    if (location.protocol === 'file:') return leave('Ouvrez la version hébergée pour jouer en ligne.');
    const playerName = name.trim() || 'Vous';
    store(NAME_KEY, playerName);
    setError('');
    setBusy(true);
    const ws = connect();
    if (!ws) return leave(unavailable);
    socket.current = ws;
    // Vérifier l’annuaire sur la même connexion avant de créer un salon public.
    // Un ancien serveur ignorerait la visibilité et créerait un salon privé.
    let checking = request.kind === 'create' && request.public;
    let admitted = false;
    const sendRequest = () => ws.send(JSON.stringify({ ...request, name: playerName, color }));
    timeout.current = window.setTimeout(() => leave('Aucune réponse du serveur de salons.'), 12000);
    ws.onopen = () => {
      if (socket.current !== ws) return;
      if (checking) ws.send(JSON.stringify({ kind: 'watch' }));
      else sendRequest();
    };
    ws.onclose = () => {
      if (socket.current === ws) leave(admitted ? 'Connexion perdue ou salon fermé. Réessayez ou jouez en solo.' : unavailable);
    };
    ws.onmessage = ({ data }) => {
      if (socket.current !== ws) return;
      const msg = readRoomMessage(data);
      if (!msg) return leave(incompatible);
      if (checking) {
        if (msg.kind !== 'rooms') return leave(incompatible);
        checking = false;
        sendRequest();
        return;
      }
      if (msg.kind === 'error') return leave(msg.reason);
      if (msg.kind === 'lobby') {
        if (request.kind === 'create' ? msg.public !== request.public : msg.code !== request.code) return leave(incompatible);
        admitted = true;
        clearTimeout(timeout.current);
        setBusy(false);
        setLobby(msg);
      }
      if (msg.kind === 'start') {
        if (!admitted) return leave(incompatible);
        clearTimeout(timeout.current);
        socket.current = null;
        ws.onclose = ws.onmessage = null;
        onStart(msg.opts, { ws, pid: msg.pid });
      }
    };
  }

  useEffect(() => {
    // Consommer l'invitation une seule fois, y compris si on quitte ensuite la partie.
    const url = new URL(location.href);
    const value = url.searchParams.get('salon');
    if (value !== null) {
      url.searchParams.delete('salon');
      history.replaceState(history.state, '', url);
      const code = roomCode(value);
      if (code) enter({ kind: 'join', code });
      else setError('Invitation invalide. Vérifiez le code à six caractères.');
    }
    return disconnect;
  }, []);

  function start() {
    const ws = socket.current;
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ kind: 'start' }));
  }

  return { lobby, error, setError, busy, enter, leave, start };
}
