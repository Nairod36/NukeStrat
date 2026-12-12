import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MAP_SIZES, MAP_SIZE_KEYS, MAP_TYPES, PLAYER_COLORS } from '../game/constants';
import type { Difficulty, MapType } from '../game/constants';
import type { GameOptions } from '../game/game';
import type { Session } from './App';
import { HelpBody } from './help';
import { Horizon } from './Horizon';
import { Icon } from './MenuIcon';
import { Directory, MapPreview, WaitingRoom, css, difficulties } from './RoomPanel';
import { Version } from './Version';
import { SoundControl } from './SoundControl';
import { Showcase } from './Showcase';
import { roomCode, useDirectory, useRoom } from './rooms';
import {
  MAX_BOTS, MIN_BOTS, NAME_KEY, SETTINGS_KEY, clampBots, loadSettings, parseSeed, randomSeed, savedName, sizeDims, store,
} from './options';

const tabs = [
  ['home', 'play', 'Jouer'], ['models', 'box', 'Bâtiments'], ['help', 'book', 'Guide'],
] as const;
type Tab = typeof tabs[number][0];
const colors = ['Bleu', 'Rouge', 'Or', 'Violet', 'Menthe', 'Rose', 'Orange', 'Cyan', 'Citron vert', 'Brun',
  'Gris', 'Indigo', 'Corail', 'Vert', 'Lilas', 'Sable'];

function Dialog({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="setup-title" onCancel={close}>
    <button className="close-dialog" aria-label="Fermer" onClick={close}><Icon name="close"/></button>
    {children}
  </dialog>;
}

function Seg<T extends string>({ id, label, items, value, onPick }: {
  id: string; label: string; items: [T, string, string?][]; value: T; onPick: (v: T) => void;
}) {
  return <div id={id} className="seg" role="group" aria-label={label}>
    {items.map(([v, text, tip]) => (
      <button key={v} type="button" aria-pressed={v === value} className={v === value ? 'on' : ''} title={tip} onClick={() => onPick(v)}>
        {text}
      </button>
    ))}
  </div>;
}

export function Menu({ onStart }: { onStart: (o: GameOptions, session?: Session) => void }) {
  const [st, setSt] = useState(loadSettings);
  const [name, setName] = useState(() => savedName() || "République d'Atome");
  const [seed, setSeed] = useState(randomSeed);
  const [seedText, setSeedText] = useState(() => String(seed));
  const menu = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [mode, setMode] = useState<'solo' | 'create'>();
  const [botsOnline, setBotsOnline] = useState(0);
  const [isPublic, setPublic] = useState(true);
  const [code, setCode] = useState('');
  const { lobby, busy, error, setError, enter, leave, start } = useRoom(name, st.colorIndex, onStart);
  const directory = useDirectory(!lobby && !busy);
  const online = mode === 'create';
  const bots = online ? botsOnline : st.bots;
  const waiting = !!lobby || busy;
  const status = lobby ? 'online' : busy ? 'loading' : directory.status;

  useEffect(() => {
    // Un changement de joueur ne doit pas perturber la lecture de la salle.
    menu.current?.scrollTo(0, 0);
  }, [tab, lobby?.code, error]);

  function patch(p: Partial<typeof st>) {
    const n = { ...st, ...p };
    n.bots = clampBots(n.bots, n.size);
    store(SETTINGS_KEY, JSON.stringify(n));
    setSt(n);
  }

  function join(value: string) {
    const code = roomCode(value);
    if (code) enter({ kind: 'join', code });
  }

  function play() {
    if (online) {
      setMode(undefined);
      enter({ kind: 'create', public: isPublic, size: st.size, seed, bots, difficulty: st.difficulty, mapType: st.mapType });
    } else {
      const playerName = name.trim() || 'Vous';
      store(NAME_KEY, playerName);
      onStart({ ...sizeDims(st.size), seed, bots, difficulty: st.difficulty, playerName, mapType: st.mapType, colorIndex: st.colorIndex });
    }
  }

  const identity = <div className="identity">
    <input id="opt-name" aria-label="Nom de votre nation" placeholder="Nom de votre nation" maxLength={20} value={name}
      onChange={(e) => { setName(e.target.value); store(NAME_KEY, e.target.value); }} />
    <div id="opt-color" className="swatches" role="group" aria-label="Couleur de la nation">
      {PLAYER_COLORS.map((c, i) => <button key={i} type="button" aria-label={colors[i]} title={colors[i]}
        aria-pressed={i === st.colorIndex} style={{ backgroundColor: css(c) }} onClick={() => patch({ colorIndex: i })}>
        {i === st.colorIndex && <Icon name="check" size={16}/>}
      </button>)}
    </div>
  </div>;

  return <main id="menu" ref={menu}>
    <header className="command-head">
      <div className="menu-width">
        <div className="brand"><h1><svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="6" />
          {[0, 120, 240].map((a) => <path key={a} transform={`rotate(${a} 32 32)`} d="M37 40.66 L47 58 A30 30 0 0 1 17 58 L27 40.66 A10 10 0 0 0 37 40.66 Z" />)}
        </svg>NUKE<span>STRAT</span></h1>
          <Version menu={!waiting && !mode} />
        </div>
        <nav aria-label="Menu principal">{tabs.map(([v, icon, label]) =>
          <button key={v} disabled={waiting && v !== 'home'} aria-pressed={tab === v}
            onClick={() => { setTab(v); setError(''); }}>
            <Icon name={icon}/>{label}</button>)}
        </nav>
        <SoundControl />
        <div className={'server-status ' + status} role="status">
          {status === 'online' ? 'En ligne' : status === 'loading' ? 'Connexion…' : 'Hors ligne'}
        </div>
      </div>
    </header>
    <div className="menu-width command-shell">
      {tab === 'help' ? <HelpBody/> : tab === 'models' ? <Showcase color={css(PLAYER_COLORS[st.colorIndex])}/> :
        lobby ? <WaitingRoom room={lobby} start={start} leave={() => leave()}/> : <>
          <section className="banner">
            <Horizon/>
            <div className="banner-content">
              <div className="eyebrow">Stratégie en temps réel</div>
              <h2>Multijoueur</h2>
              <p>De 2 à 4 joueurs en ligne et jusqu’à 6 IA.</p>
              <div className="hero-actions">
                <button className="primary" disabled={busy || location.protocol === 'file:'}
                  onClick={() => { setMode('create'); setError(''); }}><Icon name="plus"/> Créer un salon</button>
                <button disabled={busy} onClick={() => { setMode('solo'); setError(''); }}><Icon name="user"/> Jouer en solo</button>
              </div>
            </div>
          </section>
          {error && <div className="connection-note" role="alert">{error}
            <button aria-label="Fermer le message" onClick={() => setError('')}><Icon name="close"/></button>
          </div>}
          <div className="menu-grid">
            <Directory directory={directory} join={join} busy={busy}/>
            <aside className="player-tools">
              <section className="card">
                <h2><Icon name="flag"/> Votre nation</h2>
                {!mode && identity}
              </section>
              <form className="card" onSubmit={(e) => { e.preventDefault(); join(code); }}>
                <h2><Icon name="key"/> Rejoindre par code</h2>
                <div className="join">
                  <input aria-label="Code du salon" placeholder="Code du salon" autoComplete="off" spellCheck={false} maxLength={6}
                    value={code} onChange={(e) => setCode(e.target.value.trim().toUpperCase())}/>
                  <button type="submit" disabled={busy || !roomCode(code)}>Rejoindre <Icon name="arrow" size={16}/></button>
                </div>
              </form>
            </aside>
          </div>
        </>}
    </div>
    {busy && <Dialog close={() => leave()}>
      <div className="setup"><h2 id="setup-title">Connexion au salon…</h2><button onClick={() => leave()}>Annuler</button></div>
    </Dialog>}
    {mode && <Dialog close={() => setMode(undefined)}>
      <div className="setup">
        <h2 id="setup-title">{online ? 'Créer un salon' : 'Partie solo'}</h2>
        {online && <div className="visibility">
          <div role="group" aria-label="Visibilité">
            <button aria-pressed={isPublic} onClick={() => setPublic(true)}><Icon name="globe"/> Public</button>
            <button aria-pressed={!isPublic} onClick={() => setPublic(false)}><Icon name="lock"/> Privé</button>
          </div>
          <p>{isPublic ? 'Visible sur l’accueil et ouvert à tous.' : 'Accessible uniquement avec le lien ou le code.'}</p>
        </div>}
        <div className="field">
          <label htmlFor="opt-name">Votre nation</label>
          {identity}
        </div>
        <div className="chart">
          <MapPreview mapType={st.mapType} size={st.size} seed={seed}/>
          <div className="field">
            <label htmlFor="opt-map">Carte</label>
            <select id="opt-map" value={st.mapType} onChange={(e) => patch({ mapType: e.target.value as MapType })}>
              {MAP_TYPES.map((m) => <option key={m.type} value={m.type}>{m.name}</option>)}
            </select>
            <div className="seed-row">
              <input aria-label="Graine" id="opt-seed" placeholder="Graine" value={seedText} onChange={(e) => {
                setSeedText(e.target.value); setSeed(e.target.value.trim() ? parseSeed(e.target.value) : randomSeed());
              }} />
              <button title="Autre carte" aria-label="Autre carte" onClick={() => {
                const value = randomSeed(); setSeed(value); setSeedText(String(value));
              }}><Icon name="refresh" size={17}/></button>
            </div>
          </div>
        </div>
        <Seg id="opt-size" label="Taille" items={MAP_SIZE_KEYS.map((k) => [k, MAP_SIZES[k].name, MAP_SIZES[k].desc])}
          value={st.size} onPick={(size) => patch({ size })} />
        <div className="field">
          <label htmlFor="opt-bots">Adversaires IA <b>{bots}</b></label>
          <input id="opt-bots" type="range" min={online ? 0 : MIN_BOTS} max={online ? 6 : MAX_BOTS[st.size]} value={bots}
            onChange={(e) => online ? setBotsOnline(Number(e.target.value)) : patch({ bots: Number(e.target.value) })} />
          {bots > 0 && <Seg id="opt-diff" label="Difficulté" items={Object.entries(difficulties) as [Difficulty, string][]}
            value={st.difficulty} onPick={(difficulty) => patch({ difficulty })} />}
        </div>
        <button id="btn-play" className="primary big" onClick={play}>
          {online ? isPublic ? 'Créer le salon public' : 'Créer le salon privé' : 'Jouer'} <Icon name="arrow"/>
        </button>
      </div>
    </Dialog>}
  </main>;
}
