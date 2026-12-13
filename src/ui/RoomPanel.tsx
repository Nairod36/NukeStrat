import { type ReactNode, useEffect, useRef, useState } from 'react';
import { MAP_SIZES, MAP_TYPES, PLAYER_COLORS } from '../game/constants';
import { generateMap } from '../game/map';
import { ROOM_CAPACITY } from '../net/protocol';
import type { Lobby, RoomSettings } from '../net/protocol';
import { renderMapPreview, drawPreview } from '../render/preview';
import { Icon } from './MenuIcon';
import { sizeDims } from './options';
import { invitationLink } from './rooms';
import type { useDirectory } from './rooms';

export const css = (c: [number, number, number]) => `rgb(${c.join(',')})`;
export const difficulties = { easy: 'Facile', normal: 'Normal', hard: 'Difficile' };
const mapName = (r: RoomSettings) => MAP_TYPES.find((m) => m.type === r.mapType)?.name;

export function MapPreview({ mapType, size, seed }: Pick<Lobby, 'mapType' | 'size' | 'seed'>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = [mapType, size, seed].join('/');
  const [drawn, setDrawn] = useState('');
  useEffect(() => {
    let worker: Worker | undefined;
    let cancelled = false;
    const { width, height } = sizeDims(size);
    const fallback = () => {
      if (cancelled || !ref.current) return;
      renderMapPreview(ref.current, generateMap(width, height, seed, mapType));
      setDrawn(target);
    };
    const timer = setTimeout(() => {
      if (!ref.current) return;
      if (typeof Worker === 'undefined' || location.protocol === 'file:') return fallback();
      try {
        worker = new Worker(new URL('./map.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = ({ data }: MessageEvent<Uint32Array>) => {
          if (!cancelled && ref.current) {
            drawPreview(ref.current, width, height, data);
            setDrawn(target);
          }
          worker?.terminate();
        };
        worker.onerror = event => { event.preventDefault(); worker?.terminate(); fallback(); };
        worker.postMessage({ width, height, seed, mapType });
      } catch { fallback(); }
    }, 120);
    return () => { cancelled = true; clearTimeout(timer); worker?.terminate(); };
  }, [mapType, size, seed, target]);
  return <div className="map-frame" aria-busy={drawn !== target}>
    <canvas ref={ref} width={480} height={300} aria-label="Aperçu de la carte"/>
    {drawn !== target && <div role="status">Génération de la carte…</div>}
  </div>;
}

function Radar() {
  return <svg className="radar" viewBox="0 0 100 100" width="96" height="96" fill="none" aria-hidden="true">
    <defs><linearGradient id="sweep" x1="0" y1="0" x2="1" y2="0">
      <stop stopColor="#53e3c8" stopOpacity="0"/><stop offset="1" stopColor="#53e3c8" stopOpacity=".55"/>
    </linearGradient></defs>
    <g stroke="currentColor" strokeOpacity=".42">
      <circle cx="50" cy="50" r="47" strokeDasharray="2 4"/>
      {[13, 27, 41].map(r => <circle key={r} cx="50" cy="50" r={r}/>)}
      <path d="M50 4v92M4 50h92"/>
    </g>
    <g className="sweep">
      <path fill="url(#sweep)" d="M50 50 32 13a41 41 0 0 1 49 10Z"/>
      <path d="M50 50 81 23" stroke="currentColor" strokeWidth="2"/>
    </g>
    <g fill="currentColor"><circle cx="50" cy="50" r="3"/><circle cx="33" cy="63" r="2.5"/><circle cx="61" cy="32" r="2.5"/></g>
  </svg>;
}

export function Directory({ directory, join, busy, children }: {
  children: ReactNode;
  directory: ReturnType<typeof useDirectory>; join: (code: string) => void; busy: boolean;
}) {
  const { status, rooms, refresh } = directory;
  return <section className="card directory" aria-labelledby="public-title">
    <div className="card-head">
      <h2 id="public-title"><Icon name="radio" size={23}/> Salons publics
        {status === 'online' && <span className="room-count" aria-live="polite">{rooms.length}</span>}
      </h2>
      <button type="button" className="refresh" onClick={refresh} disabled={status === 'loading' || busy}
        aria-label="Actualiser les salons" title="Actualiser les salons"><Icon name="refresh"/></button>
    </div>
    {!rooms.length ? <div className="empty-rooms" role="status">
      <Radar/>
      <div>
        {status === 'online' ? <><strong>Aucun salon public</strong>
          <p>Créez un salon ou rejoignez une partie avec un code.</p></> :
          status === 'loading' ? <strong>Recherche de salons…</strong> :
          status === 'incompatible' ? <><strong>Versions incompatibles</strong>
            <p>Actualisez le jeu. Si le problème persiste, le serveur de salons doit être mis à jour.</p>
            <button onClick={() => location.reload()}>Actualiser le jeu</button></> :
          <><strong>Serveur de salons indisponible</strong>
            <p>Le mode solo reste disponible.</p>
            <button onClick={refresh} disabled={busy}>Réessayer</button></>}
      </div>
    </div> : <ul className="room-list">
      {rooms.map((r) => {
        const full = r.players >= ROOM_CAPACITY;
        return <li key={r.code}>
          <div className={'map-symbol ' + r.mapType} aria-hidden="true"><Icon name="globe" size={27}/></div>
          <div className="room-name">
            <strong>{r.host}</strong>
            <span>{r.campaign && 'Campagne · '}{mapName(r)} · {MAP_SIZES[r.size].name} · {r.bots} IA{r.bots > 0 && ' (' + difficulties[r.difficulty].toLowerCase() + ')'}</span>
          </div>
          <span className="population"><Icon name="users" size={17}/>{r.players}/{ROOM_CAPACITY}</span>
          <button className="join-room" disabled={full || busy} onClick={() => join(r.code)}
            aria-label={full ? 'Salon complet' : 'Rejoindre le salon de ' + r.host}>
            {full ? 'Complet' : <>Rejoindre <Icon name="arrow" size={16}/></>}
          </button>
        </li>;
      })}
    </ul>}
    {children}
  </section>;
}

function Invite({ code }: { code: string }) {
  const [feedback, setFeedback] = useState('');
  const [manual, setManual] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (manual) input.current?.select();
  }, [manual]);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);
  async function copy(link: boolean) {
    const value = link ? invitationLink(location.href, code) : code;
    try {
      await navigator.clipboard.writeText(value);
      setManual('');
      setFeedback(link ? 'Lien copié' : 'Code copié');
    } catch {
      setFeedback('');
      setManual(value);
      input.current?.select();
    }
  }
  return <div className="sharing">
    <div className="hero-actions">
      <button className="copy-code" aria-label={'Copier le code ' + code} title="Copier le code" onClick={() => copy(false)}>
        {code} <Icon name="copy"/>
      </button>
      <button className="primary" onClick={() => copy(true)}><Icon name="link"/> Copier le lien</button>
    </div>
    {manual ? <label>Copiez cette invitation manuellement
      <input ref={input} readOnly value={manual} onFocus={e => e.target.select()}/>
    </label> : <p role="status">{feedback || 'Le lien permet de rejoindre directement le salon.'}</p>}
  </div>;
}

export function WaitingRoom({ room, start, leave }: { room: Lobby; start: () => void; leave: () => void }) {
  const ready = room.names.length >= 2;
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus({ preventScroll: true }), []);
  return <>
    <section className="banner waiting">
      <div className="banner-content">
        <div className="eyebrow"><Icon name={room.public ? 'globe' : 'lock'} size={16}/>{room.public ? 'Salon public' : 'Salon privé'}</div>
        <h2 tabIndex={-1} ref={title}>Salle d’attente</h2>
        <Invite code={room.code}/>
      </div>
    </section>
    <div className="menu-grid">
      <section className="card roster">
        <div className="card-head"><h2><Icon name="users"/> Joueurs <span className="room-count">{room.names.length}/{ROOM_CAPACITY}</span></h2>
          <button onClick={leave}><Icon name="exit" size={17}/> Quitter le salon</button>
        </div>
        <ol aria-live="polite">{Array.from({ length: ROOM_CAPACITY }, (_, i) => <li key={i}>
          {room.names[i] ? <>
            <span className="nation-flag" style={{ color: css(PLAYER_COLORS[room.colors[i]]) }}><Icon name="flag"/></span>
            <strong>{room.names[i]}</strong>{room.seat === i && <span>Vous</span>}
            {i === 0 && <b>Hôte</b>}
          </> : <><Icon name="user"/> Place libre</>}
        </li>)}</ol>
        <div className="launch">
          <span role="status">{!ready ? 'En attente d’un autre joueur…' : room.host ? 'Vous pouvez lancer la partie.' : 'En attente du lancement par l’hôte…'}</span>
          {room.host && <button className="primary" disabled={!ready} onClick={start}>Lancer la partie <Icon name="arrow"/></button>}
        </div>
      </section>
      <aside className="card room-map">
        <h2><Icon name="globe"/> {mapName(room)}</h2>
        <MapPreview {...room}/>
        <p>{room.campaign && 'Campagne · '}{MAP_SIZES[room.size].name} · {room.bots} IA{room.bots > 0 && ' · ' + difficulties[room.difficulty]}</p>
        <span>Graine {room.seed}</span>
      </aside>
    </div>
  </>;
}
