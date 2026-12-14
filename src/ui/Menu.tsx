import { CAMPAIGN_MINUTES, HOLD_SECONDS } from '../game/strategy';
import { ProfileForm } from './Account';
import { AdminPanel } from './Admin';
import { Shop, type ShopInfo } from './Shop';
import { api, type Profile } from './profiles';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { MAP_SIZES, MAP_SIZE_KEYS, MAP_TYPES, PLAYER_COLORS } from '../game/constants';
import type { Difficulty, MapType } from '../game/constants';
import type { GameOptions } from '../game/game';
import type { Session } from './App';
import { Guide } from './help';
import { Crest, ScreenMode, TitleScreen, type Page } from './TitleScreen';
import { Icon } from './MenuIcon';
import { GameplayVideo, useMenuMovie } from './MenuMovie';
import { Directory, MapPreview, WaitingRoom, css, difficulties } from './RoomPanel';
import { Version } from './Version';
import { SoundControl } from './SoundControl';
import { Showcase } from './Showcase';
import { roomCode, useDirectory, useRoom } from './rooms';
import {
  MAX_BOTS, MIN_BOTS, NAME_KEY, SETTINGS_KEY, clampBots, loadSettings, parseSeed, randomSeed, savedName, sizeDims, store,
} from './options';

const colors = ['Bleu', 'Rouge', 'Or', 'Violet', 'Menthe', 'Rose', 'Orange', 'Cyan', 'Citron vert', 'Brun',
  'Gris', 'Indigo', 'Corail', 'Vert', 'Lilas', 'Sable'];

function Dialog({ children, close }: { children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="setup-title" onCancel={e => {e.preventDefault(); close();}}>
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

export function Menu({ onStart, onTutorial }: { onTutorial: (o: GameOptions) => void; onStart: (o: GameOptions, session?: Session) => void }) {
  const [st, setSt] = useState(loadSettings);
  const [name, setName] = useState(() => savedName() || "République d'Atome");
  const [seed, setSeed] = useState(randomSeed);
  const [seedText, setSeedText] = useState(() => String(seed));
  const menu = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<Page>('home');
  const [editing, setEditing] = useState(false);
  const [mode, setMode] = useState<'solo' | 'create'>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [shop, setShop] = useState<ShopInfo>({ enabled: false });
  const [account, setAccount] = useState<'login' | 'register'>();
  const [saving, setSaving] = useState(false);
  const [botsOnline, setBotsOnline] = useState(0);
  const [isPublic, setPublic] = useState(true);
  const [code, setCode] = useState('');
  const { lobby, busy, error, setError, enter, leave, start } = useRoom(name, st.colorIndex, onStart);
  const directory = useDirectory(!lobby && !busy);
  const online = mode === 'create';
  const bots = online ? botsOnline : st.bots;
  const waiting = !!lobby || busy;
  const status = lobby ? 'online' : busy ? 'loading' : directory.status;

  const home = !lobby && tab === 'home';
  const [watching, setWatching] = useState(false);
  const movie = useMenuMovie(home, watching || busy || editing || !!account || !!mode, () => setWatching(true));
  const back = () => { setTab('home'); setError(''); };
  useEffect(() => {
    if (home || waiting) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !menu.current?.querySelector('dialog[open], .audio-panel')) {
        setTab('home');
        setError('');
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [home, waiting]);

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

  // Recharger la boutique quand le profil change : l'équipe en garde un aperçu même fermée.
  const reloadShop = () => { if (location.protocol !== 'file:') void api<ShopInfo>('shop').then(setShop, () => setShop({ enabled: false })); };
  useEffect(reloadShop, [profile?.username, profile?.role]);
  const shopVisible = !!shop.items;
  useEffect(() => { if (tab === 'shop' && !shopVisible) setTab('home'); }, [tab, shopVisible]);

  function applyProfile(p: Profile | null) {
    setProfile(p);
    if (p) {
      setName(p.nation);
      store(NAME_KEY, p.nation);
      patch({ colorIndex: p.color });
    } else if (tab === 'admin') setTab('home');
    setAccount(undefined);
  }

  useEffect(() => {
    if (location.protocol === 'file:') return;
    let active = true;
    const initialName = savedName();
    void api<Profile | null>('me').then(p => {
      if (!active || !p) return;
      if (initialName === savedName() && !document.querySelector('dialog[open]')) applyProfile(p);
      else setProfile(p);
    }).catch(() => { /* Le jeu invité reste autonome. */ });
    return () => {active = false;};
  }, []);

  function join(value: string) {
    const code = roomCode(value);
    if (code) enter({ kind: 'join', code });
  }

  function play() {
    if (online) {
      setMode(undefined);
      enter({ kind: 'create', public: isPublic, size: st.size, seed, bots, difficulty: st.difficulty, campaign: st.campaign, mapType: st.mapType });
    } else {
      const playerName = name.trim() || 'Vous';
      store(NAME_KEY, playerName);
      onStart({ ...sizeDims(st.size), seed, bots, difficulty: st.difficulty, playerName, campaign: st.campaign, mapType: st.mapType, colorIndex: st.colorIndex });
    }
  }

  const color = css(PLAYER_COLORS[st.colorIndex]);
  const map = MAP_TYPES.find(m => m.type === st.mapType)!;
  const size = MAP_SIZES[st.size];
  const canConnect = !busy && status !== 'incompatible' && location.protocol !== 'file:';
  const create = () => { setPublic(true); setMode('create'); setError(''); };
  const identity = <div className="identity">
    <div className="name-row">
      <svg className="standard" viewBox="0 0 64 58" style={{ color }} aria-hidden="true">
        <path d="M7 5V55" stroke="#bfd3da" strokeWidth="3" strokeLinecap="round"/>
        <circle cx="7" cy="5" r="3" fill="#ffbe58"/>
        <path d="M9 10Q21 4 34 10T60 10V42Q48 48 34 42T9 42Z" fill="currentColor"/>
        <path d="M34 10Q44 15 50 13V45Q44 47 34 42Z" fill="#041526" opacity=".18"/>
        <path d="m31 15 3 8 9 4-9 2-3 9-3-10-9-4 9-1Z" fill="#fff"/>
      </svg>
      <label htmlFor="opt-name">Nom de la nation
        <input id="opt-name" aria-label="Nom de votre nation" placeholder="Nom de votre nation" maxLength={20} value={name}
          onChange={(e) => { setName(e.target.value); store(NAME_KEY, e.target.value); }} />
      </label>
    </div>
    <div className="palette-title">Couleur <span>{colors[st.colorIndex]}</span></div>
    <div id="opt-color" className="swatches" role="group" aria-label="Couleur de la nation">
      {PLAYER_COLORS.map((c, i) => <button key={i} type="button" aria-label={colors[i]} title={colors[i]}
        aria-pressed={i === st.colorIndex} style={{ backgroundColor: css(c) }} onClick={() => patch({ colorIndex: i })}>
        {i === st.colorIndex && <Icon name="check" size={16}/>}
      </button>)}
    </div>
  </div>;

  return <main id="menu" ref={menu} className={home ? 'start' : 'subpage'}>
    <div className="backdrop" aria-hidden="true">
      {movie.film}
      {home && !busy && <div className="embers">{Array.from({ length: 18 }, (_, i) =>
        <i key={i} style={{left: (i * 37) % 100 + '%', bottom: (i * 19) % 45 + '%',
          animationDelay: -i * 1.7 + 's', animationDuration: 7 + i % 6 + 's'}}/>)}</div>}
    </div>
    <header className="topline">
      {!home && !waiting && <button className="back" onClick={back}><Icon name="back"/>Menu</button>}
      <button className="nation" disabled={waiting} onClick={() => profile ? setAccount('login') : setEditing(true)}
        aria-label={'Modifier la nation ' + (name.trim() || 'Vous')}>
        <Crest color={color}/>
        <span><strong>{name.trim() || 'Vous'}</strong>
          <small>{profile ? 'Ma nation' : 'Invité'} {!waiting && <Icon name="pencil" size={14}/>}</small>
        </span>
      </button>
      <div className="tools">
        {profile?.admin && <button className="admin-link" disabled={waiting} onClick={() => setTab('admin')}>Admin</button>}
        <SoundControl/>
        <ScreenMode/>
        <button className="account-link" aria-label={profile?.username ?? 'Connexion'} disabled={waiting} onClick={() => setAccount('login')}>
          <Icon name="user" size={18}/><span>{profile?.username ?? 'Connexion'}</span>
        </button>
      </div>
    </header>
    <div className="command-shell">
      {error && <div className="connection-note" role="alert">{error}
        <button aria-label="Fermer le message" onClick={() => setError('')}><Icon name="close"/></button>
      </div>}
      {lobby ? <WaitingRoom room={lobby} start={start} leave={() => {leave(); setTab('multi');}}/> :
        tab === 'admin' && profile?.admin ? <AdminPanel profile={profile} shopChanged={reloadShop} openShop={() => setTab('shop')}/> :
        tab === 'shop' && shopVisible ? <Shop info={shop} profile={profile}/> :
        tab === 'help' ? <Guide/> : tab === 'models' ? <Showcase color={color}/> :
        tab === 'multi' ? <section className="multiplayer">
          <div className="section-title">
            <h1>Multijoueur</h1>
            <button className="primary" disabled={!canConnect} onClick={create}><Icon name="plus"/>Créer un salon</button>
          </div>
          <Directory directory={directory} join={join} busy={busy}>
            <form className="join" onSubmit={(e) => { e.preventDefault(); if (canConnect) join(code); }}>
              <label htmlFor="join-code"><Icon name="key"/> Rejoindre par code</label>
              <input id="join-code" aria-label="Code du salon" placeholder="6 caractères" autoComplete="off" spellCheck={false} maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.trim().toUpperCase())}/>
              <button type="submit" disabled={!canConnect || !roomCode(code)}>Rejoindre <Icon name="arrow" size={16}/></button>
            </form>
          </Directory>
        </section> :
        <TitleScreen rooms={directory.rooms.length} shop={shopVisible} open={page => {setTab(page); setError('');}}
          tutorial={() => onTutorial({ ...sizeDims('small'), seed: 42, bots: 3, difficulty: 'easy',
            mapType: 'mixed', campaign: true, playerName: name.trim() || 'Vous', colorIndex: st.colorIndex })}
          solo={() => {setMode('solo'); setError('');}}/>}
    </div>
    <footer className="menu-foot">
      <div className={'server-status ' + status} role="status">
        {status === 'online' ? 'En ligne' : status === 'loading' ? 'Connexion…' : status === 'incompatible' ? 'Versions incompatibles' : 'Hors ligne'}
      </div>
      <div className="movie-release">{movie.control}<Version menu={!waiting && !mode} /></div>
    </footer>
    {watching && <Dialog close={() => setWatching(false)}><GameplayVideo/></Dialog>}
    {editing && <Dialog close={() => setEditing(false)}>
      <form className="setup nation-form" onSubmit={e => {e.preventDefault(); setEditing(false);}}>
        <h2 id="setup-title">Ma nation</h2>
        {identity}
        <button type="submit" className="primary">Terminé <Icon name="check"/></button>
        <button type="button" className="profile-link" onClick={() => {setEditing(false); setAccount('register');}}>Créer mon profil</button>
      </form>
    </Dialog>}
    {account && <Dialog close={() => { if (!saving) setAccount(undefined); }}>
      <ProfileForm initial={account} profile={profile} nation={name} color={st.colorIndex} identity={identity} pending={setSaving} done={applyProfile} close={() => setAccount(undefined)} />
    </Dialog>}
    {busy && <Dialog close={() => leave()}>
      <div className="setup"><h2 id="setup-title">Connexion au salon…</h2><button onClick={() => leave()}>Annuler</button></div>
    </Dialog>}
    {mode && <Dialog close={() => setMode(undefined)}>
      <div className="setup settings">
        <h2 id="setup-title">{online ? 'Créer un salon' : 'Partie solo'}</h2>
        <div className="participants">
          {identity}
          {online && <div className="visibility">
            <div role="group" aria-label="Visibilité">
              <button aria-pressed={isPublic} onClick={() => setPublic(true)}><Icon name="globe"/> Public</button>
              <button aria-pressed={!isPublic} onClick={() => setPublic(false)}><Icon name="lock"/> Privé</button>
            </div>
            <p>{isPublic ? 'Visible dans les salons publics et ouvert à tous.' : 'Accessible uniquement avec le lien ou le code.'}</p>
          </div>}
          <div className="field">
            <label htmlFor="opt-bots">Adversaires IA <b>{bots}</b></label>
            <input id="opt-bots" type="range" min={online ? 0 : MIN_BOTS} max={online ? 6 : MAX_BOTS[st.size]} value={bots}
              onChange={(e) => online ? setBotsOnline(Number(e.target.value)) : patch({ bots: Number(e.target.value) })} />
            {bots > 0 && <Seg id="opt-diff" label="Difficulté" items={Object.entries(difficulties) as [Difficulty, string][]}
              value={st.difficulty} onPick={(difficulty) => patch({ difficulty })} />}
          </div>
          <div className="match-length">
            <Seg id="opt-format" label="Format de la partie" items={[['classic', 'Classique'], ['campaign', 'Campagne longue']]}
              value={st.campaign ? 'campaign' : 'classic'} onPick={v => patch({ campaign: v === 'campaign' })} />
            <p>{st.campaign ? `Décompte des relais après ${CAMPAIGN_MINUTES} min. ` : ''}
              Tenez deux relais pendant {HOLD_SECONDS} s ou restez la dernière nation en jeu.</p>
          </div>
        </div>
        <div className="chart">
          <div className="preview-map">
            <MapPreview mapType={st.mapType} size={st.size} seed={seed}/>
            <span>{size.w} × {size.h}</span>
          </div>
          <div className="field">
            <label htmlFor="opt-map">Carte</label>
            <select id="opt-map" value={st.mapType} onChange={(e) => patch({ mapType: e.target.value as MapType })}>
              {MAP_TYPES.map((m) => <option key={m.type} value={m.type}>{m.name}</option>)}
            </select>
            <span className="map-hint">{map.desc}</span>
          </div>
          <Seg id="opt-size" label="Taille" items={MAP_SIZE_KEYS.map((k) => [k, MAP_SIZES[k].name, MAP_SIZES[k].desc])}
            value={st.size} onPick={(size) => patch({ size })} />
          {st.size === 'atlas' && <span className="map-hint">1 024 000 cases · ordinateur conseillé</span>}
          <div className="seed-row">
            <label htmlFor="opt-seed">Graine</label>
            <input id="opt-seed" placeholder="Graine" value={seedText} onChange={(e) => {
              setSeedText(e.target.value); setSeed(e.target.value.trim() ? parseSeed(e.target.value) : randomSeed());
            }} />
            <button title="Autre carte" aria-label="Autre carte" onClick={() => {
              const value = randomSeed(); setSeed(value); setSeedText(String(value));
            }}><Icon name="refresh" size={17}/></button>
          </div>
        </div>
        <div className="setup-foot">
          <span>{map.name} · {size.name} · {bots} IA</span>
          <button id="btn-play" className="primary big" disabled={online && !canConnect} onClick={play}>
            {online ? isPublic ? 'Créer le salon public' : 'Créer le salon privé' : 'Lancer la partie'} <Icon name="arrow"/>
          </button>
        </div>
      </div>
    </Dialog>}
  </main>;
}
