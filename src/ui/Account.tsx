import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from './MenuIcon';
import { api, ProfileUnavailable, type Profile } from './profiles';
import { REPORT_REASONS, type ReportRecord } from '../radio';
import { TPS } from '../game/constants';
import { clock } from './snapshot';

type StoredReport = ReportRecord & { id: number; received: string; done: boolean };

type Metrics = {
  accounts: number; sessions: number; requests: number; denied: number; uptime: number; heapMiB: number; now: string;
  rooms: null | {
    waiting: number; playing: number; viewers: number; players: number; version: string; lagMs: number;
    memoryMiB: number; simulation: string; peakLag: number; uptime: number;
  };
};
declare const __RELEASE__: { simulation: string };

export function ProfileForm({ profile, initial, identity, nation, color, done, pending, close }: {
  profile: Profile | null; initial: 'login' | 'register'; identity: ReactNode;
  close: () => void; nation: string; color: number; done: (p: Profile | null) => void; pending: (v: boolean) => void;
}) {
  const [signup, setSignup] = useState(initial === 'register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [check, setCheck] = useState(0);
  const [service, setService] = useState<string | null>(profile ? '' : null);
  useEffect(() => {
    if (profile) { setService(''); return; }
    let active = true;
    setService(null);
    void api<Profile | null>('me').then(current => {
      if (!active) return;
      if (current) done(current);
      else setService('');
    }).catch(e => { if (active) setService(e.message); });
    return () => {active = false;};
  }, [check, profile]);

  if (service !== '') return <div className="setup account">
    <h2 id="setup-title">{service === null ? 'Connexion aux profils…' : 'Profils hors ligne'}</h2>
    {service && <>
      <div role="alert">{service}</div>
      <p>Votre nom et votre couleur restent enregistrés sur cet appareil.</p>
      <button className="primary" onClick={() => setCheck(n => n + 1)}><Icon name="refresh"/>Réessayer</button>
      <button onClick={close}>Continuer en invité</button>
    </>}
  </div>;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const fields = new FormData(e.currentTarget);
    const logout = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'logout';
    const action = logout ? 'logout' : profile ? 'profile' : signup ? 'register' : 'login';
    const values = { nation: nation.trim(), color };
    const credentials = { username: fields.get('username'), password: fields.get('password') };
    setBusy(true); pending(true); setError('');
    try {
      done(await api<Profile | null>(action, logout ? {} : profile ? values : signup ? { ...credentials, ...values } : credentials));
    } catch (e) {
      if (e instanceof ProfileUnavailable && !profile) setService(e.message);
      else setError((e as Error).message);
    } finally { setBusy(false); pending(false); }
  }
  return <form className="setup account" onSubmit={submit}>
    <h2 id="setup-title">{profile ? profile.username : signup ? 'Créer mon profil' : 'Connexion'}</h2>
    {!profile && <>
      <label>Identifiant
        <input name="username" required autoComplete="username" placeholder="3 à 20 lettres, chiffres ou _"
          pattern="[A-Za-z0-9_]{3,20}" maxLength={20} autoCapitalize="none" spellCheck={false} />
      </label>
      <label>Mot de passe
        <input name="password" type="password" required minLength={signup ? 15 : 1} maxLength={128}
          autoComplete={signup ? 'new-password' : 'current-password'} placeholder={signup ? '15 caractères minimum' : 'Votre mot de passe'} />
      </label>
    </>}
    {profile && <p>Membre depuis le {new Date(profile.created).toLocaleDateString('fr-FR')}</p>}
    {(profile || signup) && identity}
    {profile && <details><summary>Identifiant technique du profil</summary><code>{profile.id}</code></details>}
    {error && <div role="alert">{error}</div>}
    <button className="primary" type="submit" disabled={busy}>
      {busy ? 'Un instant…' : profile ? 'Enregistrer la nation' : signup ? 'Créer le profil' : 'Se connecter'}</button>
    {profile ? <button value="logout" type="submit" formNoValidate disabled={busy}>Se déconnecter</button> :
      <button type="button" disabled={busy} onClick={() => {setSignup(!signup); setError('');}}>
        {signup ? 'J’ai déjà un profil' : 'Créer un profil'}</button>}
  </form>;
}

const duration = (s: number) => Math.floor(s / 3600) + ' h ' + Math.floor(s / 60) % 60 + ' min';
function Figures({ rows }: { rows: [string, string | number][] }) {
  return <dl>{rows.map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Monitor() {
  const [data, set] = useState<Metrics>();
  const [samples, record] = useState<number[]>([]);
  const [error, fail] = useState('');
  useEffect(() => {
    let stop = false, timer = 0;
    async function poll() {
      if (!document.hidden) {
        try {
          const m = await api<Metrics>('admin/monitor');
          if (stop) return;
          set(m); fail('');
          record(values => m.rooms ? [...values.slice(-59), m.rooms.lagMs] : []);
        } catch (e) {
          if (stop) return;
          set(undefined); record([]); fail((e as Error).message);
        }
      }
      if (!stop) timer = window.setTimeout(poll, 5000);
    }
    void poll();
    return () => {stop = true; clearTimeout(timer);};
  }, []);
  const r = data?.rooms;
  const max = Math.max(100, ...samples);
  return <section className="monitor">
    <h2>État des services</h2>
    {!data ? <p role="status">{error || 'Lecture des mesures…'}</p> : <>
      <p>Dernière mesure à {new Date(data.now).toLocaleTimeString('fr-FR')} · Actualisation toutes les 5 s</p>
      <div className="services">
        <article className="card">
          <div className="card-head"><h2><Icon name="radio"/> Salons {r && 'v' + r.version}</h2>
          <b>{!r ? 'Injoignables' : r.simulation === __RELEASE__.simulation ? 'Compatibles' : 'Incompatibles'}</b></div>
          {r ? <>
            <Figures rows={[[ 'Parties en cours', r.playing ],['Salons en attente',r.waiting],['Joueurs en salon ou en partie',r.players],
              ['Visiteurs de l’accueil',r.viewers],['Mémoire du processus',r.memoryMiB+' Mio'],['Disponibilité continue',duration(r.uptime)]]}/>
            <div className="lag">
              Retard de simulation · {r.lagMs} ms
              <svg role="img" aria-label="Retard de la boucle, 60 dernières mesures au maximum" viewBox="0 0 360 70">
                {samples.map((v,i) => <rect key={i} x={360-(samples.length-i)*6} y={68-v/max*65}
                  width="4" height={2+v/max*65} fill={v>=100?'#ff8466':'#6de1c7'}/>)}
              </svg>
              Pic depuis le démarrage · {r.peakLag} ms
            </div>
          </> : <p>Aucune mesure disponible. Vérifiez le service de salons et son port local.</p>}
        </article>
        <article className="card">
          <div className="card-head"><h2><Icon name="user"/> API des profils</h2><b>En ligne</b></div>
          <Figures rows={[[ 'Profils inscrits',data.accounts ],['Sessions ouvertes',data.sessions],['Requêtes',data.requests],
            ['Erreurs et refus', data.denied],['Mémoire allouée',data.heapMiB+' Mio'],['Disponibilité continue',duration(data.uptime)]]}/>
          <p>Les compteurs de requêtes et de refus repartent à zéro à chaque redémarrage de l’API.</p>
        </article>
      </div>
    </>}
    <Reports/>
  </section>;
}

const channels = { all: 'Tous', allies: 'Alliés', private: 'Privé' };

/** Signalements de la radio, du plus récent au plus ancien. Les messages joints viennent du serveur de salons. */
function Reports() {
  const [data, set] = useState<{ open: number; reports: StoredReport[] }>();
  const [error, fail] = useState('');
  const [all, showAll] = useState(false);
  const [busy, setBusy] = useState(0);
  const load = () => api<{ open: number; reports: StoredReport[] }>('admin/reports').then(d => { set(d); fail(''); }, e => fail((e as Error).message));
  useEffect(() => { void load(); }, []);
  async function mark(id: number, done: boolean) {
    setBusy(id);
    try { await api('admin/reports', { id, done }); await load(); } catch (e) { fail((e as Error).message); } finally { setBusy(0); }
  }
  const list = data?.reports.filter(r => all || !r.done) ?? [];
  return <section className="reports">
    <div className="reports-head">
      <h2><Icon name="flag"/> Signalements {data && <b>{data.open} à traiter</b>}</h2>
      <label><input type="checkbox" checked={all} onChange={e => showAll(e.currentTarget.checked)}/> Afficher les dossiers traités</label>
      <button onClick={() => void load()}><Icon name="refresh"/>Actualiser</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {!data ? !error && <p role="status">Lecture des signalements…</p> : !list.length ? <p>Aucun signalement {all ? 'enregistré' : 'à traiter'}.</p> :
      <ul>{list.map(r => <li key={r.id} className={'card' + (r.done ? ' done' : '')}>
        <div className="card-head">
          <h3>{REPORT_REASONS[r.reason] ?? r.reason}</h3>
          <button disabled={busy === r.id} onClick={() => void mark(r.id, !r.done)}>
            <Icon name={r.done ? 'refresh' : 'check'}/>{r.done ? 'Rouvrir' : 'Marquer traité'}</button>
        </div>
        <p><bdi>{r.reporter}</bdi> signale <b><bdi>{r.target}</bdi></b> · {new Date(r.received).toLocaleString('fr-FR')}
          {' '}· partie à {clock(Math.floor(r.tick / TPS))} · {r.players} joueurs · v{r.version}</p>
        {r.note && <blockquote><bdi>{r.note}</bdi></blockquote>}
        {r.evidence.length ? <ol aria-label="Messages joints">{r.evidence.map((e, i) => <li key={i}>
          <small>{clock(Math.floor(e.tick / TPS))}</small><span>{channels[e.channel]}</span><bdi>{e.text}</bdi>
        </li>)}</ol> : <p className="muted">Aucun message de ce joueur adressé à l’auteur du signalement.</p>}
      </li>)}</ul>}
  </section>;
}
