import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from './MenuIcon';

export type Profile = {
  id: string; username: string; nation: string; color: number; admin: boolean; created: string;
};
type Metrics = {
  accounts: number; sessions: number; requests: number; denied: number; uptime: number; heapMiB: number; now: string;
  rooms: null | {
    waiting: number; playing: number; viewers: number; players: number; version: string; lagMs: number;
    memoryMiB: number; simulation: string; peakLag: number; uptime: number;
  };
};
declare const __RELEASE__: { simulation: string };
const offline = 'Service de profils indisponible. Vous pouvez jouer en invité.';

export async function api<T>(path: string, body?: object): Promise<T> {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(9000),
  }).catch(() => { throw Error(offline); });
  if (!r.headers.get('content-type')?.includes('application/json')) throw Error(offline);
  const data = await r.json();
  if (!r.ok) throw Error(data.error || offline);
  return data;
}

export function ProfileForm({ profile, initial, identity, nation, color, done, pending }: {
  profile: Profile | null; initial: 'login' | 'register'; identity: ReactNode;
  nation: string; color: number; done: (p: Profile | null) => void; pending: (v: boolean) => void;
}) {
  const [signup, setSignup] = useState(initial === 'register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
      setError((e as Error).message);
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

export function Monitor({ close }: {close: () => void}) {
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
    <button onClick={close}>← Accueil</button>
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
                  width="4" height={2+v/max*65} fill={v>=100?'#c54b2b':'#226860'}/>)}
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
  </section>;
}
