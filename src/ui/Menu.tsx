import type { Lobby, Message } from '../net/protocol';
import type { Session } from './App';
import { Showcase } from './Showcase';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Difficulty } from '../game/constants';
import { MAP_SIZES, MAP_SIZE_KEYS, MAP_TYPES, PLAYER_COLORS } from '../game/constants';
import type { GameOptions } from '../game/game';
import { generateMap } from '../game/map';
import { renderMapPreview } from '../render/preview';
import { HelpBody } from './help';
import {
  MAX_BOTS, MIN_BOTS, NAME_KEY, SETTINGS_KEY, clampBots, loadSettings, parseSeed, randomSeed, savedName, sizeDims, store,
} from './options';

const DIFF: [Difficulty, string][] = [['easy', 'Facile'], ['normal', 'Normal'], ['hard', 'Difficile']];
const css = (c: [number, number, number]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

function Seg<T extends string>({ id, label, items, value, onPick, title }: {
  id: string; label: string; items: [T, string, string?][]; value: T; onPick: (v: T) => void; title?: string;
}) {
  return (
    <div id={id} className="seg" role="radiogroup" aria-label={label} title={title}>
      {items.map(([v, text, tip]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} title={tip} onClick={() => onPick(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

export const Menu = memo(function Menu({ onStart }: { onStart: (o: GameOptions, session?: Session) => void }) {
  const [st, setSt] = useState(loadSettings);
  const [name, setName] = useState(() => savedName() || "République d'Atome");
  const [seed, setSeed] = useState(randomSeed);
  const [seedText, setSeedText] = useState(() => String(seed));
  const [delay, setDelay] = useState(0);
  const [tab, setTab] = useState<'new' | 'online' | 'help'>('new');
  const [botsOnline, setBotsOnline] = useState(0);
  const [code, setCode] = useState('');
  const [lobby, setLobby] = useState<Lobby>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const online = tab === 'online';
  const bots = online ? botsOnline : st.bots;
  const color = css(PLAYER_COLORS[st.colorIndex]);
  useEffect(() => {
    const t = setTimeout(() => {
      if (!preview.current) return;
      const { width, height } = sizeDims(st.size);
      renderMapPreview(preview.current, generateMap(width, height, seed, st.mapType));
    }, delay);
    return () => clearTimeout(t);
  }, [st.size, st.mapType, seed, delay, lobby, tab]);
  useEffect(() => () => socket.current?.close(), []);

  const patch = useCallback((p: Partial<typeof st>) => {
    setDelay(0);
    setSt((s) => {
      const n = { ...s, ...p };
      n.bots = clampBots(n.bots, n.size);
      store(SETTINGS_KEY, JSON.stringify(n));
      return n;
    });
  }, []);

  function leave() {
    socket.current?.close();
    socket.current = null;
    setLobby(undefined);
    setBusy(false);
    setError('');
  }

  function play(join = false) {
    const playerName = name.trim() || 'Vous';
    store(NAME_KEY, playerName);
    if (!online) {
      onStart({ ...sizeDims(st.size), seed, bots, difficulty: st.difficulty, playerName, mapType: st.mapType, colorIndex: st.colorIndex });
      return;
    }
    if (busy) return;
    if (location.protocol === 'file:') {
      setError('Pour le multijoueur, ouvrez la version hébergée avec son serveur de salons.');
      return;
    }
    setError('');
    setBusy(true);
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/play');
    socket.current = ws;
    const timeout = setTimeout(() => {
      if (socket.current !== ws) return;
      leave();
      setError('Aucune réponse du serveur de salons.');
    }, 12000);
    ws.onopen = () => ws.send(JSON.stringify({ kind: join ? 'join' : 'create', code, name: playerName, color: st.colorIndex,
      seed, bots, difficulty: st.difficulty, size: st.size, mapType: st.mapType }));
    ws.onclose = () => {
      if (socket.current !== ws) return;
      leave();
      setError('Serveur indisponible ou salon fermé. Réessayez ou jouez en solo.');
    };
    ws.onmessage = ({ data }) => {
      if (socket.current !== ws) return;
      const msg: Message = JSON.parse(data);
      if (msg.kind === 'error') { leave(); setError(msg.reason); }
      if (msg.kind === 'lobby') { clearTimeout(timeout); setLobby(msg); }
      if (msg.kind === 'start') {
        socket.current = null;
        ws.onclose = ws.onmessage = null;
        onStart(msg.opts, { ws, pid: msg.pid });
      }
    };
  }

  return <main id="menu">
    <div className="command-shell">
      <header className="command-head">
        <h1><svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="5" />
          {[0, 120, 240].map((a) => <path key={a} transform={`rotate(${a} 32 32)`} d="M37 40.66 L47 58 A30 30 0 0 1 17 58 L27 40.66 A10 10 0 0 0 37 40.66 Z" />)}
        </svg>NUKE<span>STRAT</span></h1>
        <nav>{(['new', 'online', 'help'] as const).map((v, i) =>
          <button key={v} disabled={(busy && tab !== v) || (v === 'online' && location.protocol === 'file:')} title={v === 'online' && location.protocol === 'file:' ? 'Nécessite le serveur de salons' : undefined} aria-pressed={tab === v} onClick={() => { setTab(v); setError(''); }}>
            {['Solo', 'Multijoueur', 'Guide'][i]}</button>)}</nav>
      </header>
      {tab === 'help' ? <HelpBody /> : <div className="briefing">
        <Showcase color={color} />
        <section className="setup panel">
          <div className="eyebrow">{online ? 'EN LIGNE  /  2 – 4 JOUEURS' : 'PARTIE SOLO'}</div>
          <h2>{lobby ? 'Salon privé' : online ? 'Jouer ensemble' : 'Nouvelle partie'}</h2>
          {lobby ? <>
            <div className="invite"><span>Code à partager</span><strong>{lobby.code}</strong></div>
            <p>{lobby.names.length} / 4 joueurs · {lobby.bots} IA</p>
            {lobby.names.map((n, i) => <div key={i} className="seat">{n}{!i && <b>HÔTE</b>}</div>)}
            {lobby.host ? <button className="primary big" disabled={lobby.names.length < 2} onClick={() => socket.current?.send('{"kind":"start"}')}>Lancer la partie</button> : <p>En attente du lancement par l’hôte…</p>}
            <button onClick={leave}>Quitter le salon</button>
          </> : <>
            <div className="field">
              <label htmlFor="opt-name">Votre nation</label>
              <input id="opt-name" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
              <div id="opt-color" className="swatches" role="radiogroup" aria-label="Couleur">
                {PLAYER_COLORS.map((c, i) => <button key={i} role="radio" aria-label={'Couleur ' + (i + 1)}
                  aria-checked={i === st.colorIndex} style={{ backgroundColor: css(c) }} onClick={() => patch({ colorIndex: i })} />)}
              </div>
            </div>
            {online && <div className="join">
              <input aria-label="Code du salon" placeholder="Code du salon" maxLength={6} value={code}
                onChange={(e) => setCode(e.target.value.trim().toUpperCase())} />
              <button disabled={busy || code.length !== 6} onClick={() => play(true)}>Rejoindre</button>
            </div>}
            <div className="chart">
              <canvas ref={preview} width={480} height={300} aria-label="Aperçu de la carte" />
              <div className="field">
                <label htmlFor="opt-map">Carte</label>
                <select id="opt-map" value={st.mapType} onChange={(e) => patch({ mapType: MAP_TYPES[e.target.selectedIndex].type })}>
                  {MAP_TYPES.map((m) => <option key={m.type} value={m.type}>{m.name}</option>)}
                </select>
                <div className="seed-row">
                  <input aria-label="Graine" id="opt-seed" placeholder="Graine" value={seedText} onChange={(e) => {
                    setSeedText(e.target.value); setDelay(200); setSeed(e.target.value.trim() ? parseSeed(e.target.value) : randomSeed());
                  }} />
                  <button title="Autre carte" aria-label="Autre carte" onClick={() => {
                    const value = randomSeed(); setSeed(value); setDelay(0); setSeedText(String(value));
                  }}>↻</button>
                </div>
              </div>
            </div>
            <Seg id="opt-size" label="Taille" items={MAP_SIZE_KEYS.map((k) => [k, MAP_SIZES[k].name, MAP_SIZES[k].desc])}
              value={st.size} onPick={(size) => patch({ size })} />
            <div className="field">
              <label htmlFor="opt-bots">Adversaires IA <b>{bots}</b></label>
              <input id="opt-bots" type="range" min={online ? 0 : MIN_BOTS} max={online ? 6 : MAX_BOTS[st.size]} value={bots}
                onChange={(e) => online ? setBotsOnline(Number(e.target.value)) : patch({ bots: Number(e.target.value) })} />
              {bots > 0 && <Seg id="opt-diff" label="Difficulté" items={DIFF} value={st.difficulty} onPick={(difficulty) => patch({ difficulty })} />}
            </div>
            {error && <div role="alert">{error}</div>}
            <button id="btn-play" className="primary big" disabled={busy} onClick={() => play()}>
              {busy ? 'Connexion…' : online ? 'Créer un salon' : 'Jouer'} <span>→</span>
            </button>
            {busy && <button onClick={leave}>Annuler</button>}
          </>}
        </section>
      </div>}
    </div>
  </main>;
});
