import { useEffect, useRef, useState } from 'react';
import type { GameOptions } from '../game/game';
import type { Lobby, Message, PublicRoom, RoomSettings } from '../net/protocol';
import type { Session } from './App';
import { NAME_KEY, store } from './options';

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

function connect() {
  return new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play');
}

type DirectoryState = { status: 'loading' | 'online' | 'offline'; rooms: PublicRoom[] };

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
    let timer = window.setTimeout(() => ws.close(), 8000);
    ws.onopen = () => ws.send(JSON.stringify({ kind: 'watch' }));
    ws.onmessage = ({ data }) => {
      const msg: Message = JSON.parse(data);
      if (msg.kind !== 'rooms') return;
      clearTimeout(timer);
      setDirectory({ status: 'online', rooms: msg.rooms });
    };
    ws.onclose = () => {
      clearTimeout(timer);
      setDirectory({ status: 'offline', rooms: [] });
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
    socket.current = ws;
    timeout.current = window.setTimeout(() => leave('Aucune réponse du serveur de salons.'), 12000);
    ws.onopen = () => {
      if (socket.current === ws) ws.send(JSON.stringify({ ...request, name: playerName, color }));
    };
    ws.onclose = () => {
      if (socket.current === ws) leave('Connexion perdue ou salon fermé. Réessayez ou jouez en solo.');
    };
    ws.onmessage = ({ data }) => {
      if (socket.current !== ws) return;
      const msg: Message = JSON.parse(data);
      if (msg.kind === 'error') return leave(msg.reason);
      if (msg.kind === 'lobby') {
        clearTimeout(timeout.current);
        setBusy(false);
        setLobby(msg);
      }
      if (msg.kind === 'start') {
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
