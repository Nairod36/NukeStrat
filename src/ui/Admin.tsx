import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Icon } from './MenuIcon';
import { api, type Profile } from './profiles';
import { REPORT_REASONS, type ReportRecord } from '../radio';
import { PLAYER_COLORS, TPS } from '../game/constants';
import { clock } from './snapshot';
import { css } from './RoomPanel';
import './admin.css';

type StoredReport = ReportRecord & { id: number; received: string; done: boolean };

type Metrics = {
  accounts: number; sessions: number; requests: number; denied: number; uptime: number; heapMiB: number; now: string;
  rooms: null | {
    waiting: number; playing: number; viewers: number; players: number; version: string; lagMs: number;
    memoryMiB: number; simulation: string; peakLag: number; uptime: number;
  };
};
declare const __RELEASE__: { simulation: string };

const duration = (s: number) => Math.floor(s / 3600) + ' h ' + Math.floor(s / 60) % 60 + ' min';
function Figures({ rows }: { rows: [string, string | number][] }) {
  return <dl>{rows.map(([title, value]) => <div key={title}><dt>{title}</dt><dd>{value}</dd></div>)}</dl>;
}

export function Dashboard() {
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
  return <div className="admin-dashboard">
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
  </div>;
}

const channels = { all: 'Tous', allies: 'Alliés', private: 'Privé' };

/** Signalements de la radio, du plus récent au plus ancien. Les messages joints viennent du serveur de salons. */
export function Reports() {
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

// ───────────────────────── Joueurs, boutique et journal ─────────────────────────

type Role = '' | 'moderator' | 'admin';
type Grant = { id: string; since: string; until?: string; source: string; by?: string };
type Kind = 'grade' | 'skin' | 'emblem';
type Item = {
  id: string; kind: Kind; name: string; description: string; price: number; days: number;
  color: string; includes: string[]; active: boolean; updated?: string;
};
type Entry = { id: number; at: string; by: string; action: string; target: string; detail: string };
type Summary = {
  username: string; id: string; nation: string; color: number; created: string; lastLogin: string;
  role: Role; owner: boolean; grade: Grant | null; banned: boolean; items: number;
};
type Detail = Omit<Summary, 'items'> & {
  ban: { reason: string; since: string; until?: string; by: string } | null;
  items: Grant[]; notes: string; history: Entry[]; reports: StoredReport[]; password?: string;
};

const ROLES: Record<Role, string> = { '': 'Joueur', moderator: 'Modérateur', admin: 'Administrateur' };
const KINDS: Record<Kind, string> = { grade: 'Grade', skin: 'Skin', emblem: 'Insigne' };
const ACTIONS: Record<string, string> = {
  role: 'Rôle', ban: 'Suspension', unban: 'Levée', note: 'Note', logout: 'Déconnexion', grade: 'Grade', ungrade: 'Grade retiré',
  give: 'Objet', take: 'Objet retiré', password: 'Mot de passe', delete: 'Suppression', catalog: 'Catalogue', report: 'Signalement', shop: 'Boutique',
};
const date = (iso?: string) => !iso || iso.startsWith('0001') ? 'jamais' : new Date(iso).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
const euros = (cents: number) => (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const lasting = (g: { until?: string }) => g.until ? 'jusqu’au ' + new Date(g.until).toLocaleDateString('fr-FR') : 'à vie';
const expired = (g: { until?: string }) => !!g.until && new Date(g.until).getTime() <= Date.now();
const swatch = (color: number) => ({ background: css(PLAYER_COLORS[color] ?? PLAYER_COLORS[0]) });

function Badge({ grade, catalog }: { grade: Grant | null; catalog: Map<string, Item> }) {
  if (!grade) return null;
  const it = catalog.get(grade.id);
  return <span className={'badge' + (expired(grade) ? ' expired' : '')} style={{ borderColor: it?.color || undefined, color: it?.color || undefined }}
    title={(it?.name ?? grade.id) + ' · ' + lasting(grade)}>{it?.name ?? grade.id}</span>;
}

function Players({ viewer, catalog }: { viewer: Profile; catalog: Map<string, Item> }) {
  const [q, setQ] = useState('');
  const [data, set] = useState<{ total: number; accounts: Summary[] }>();
  const [error, fail] = useState('');
  const [open, select] = useState<string>();
  const [stamp, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      api<{ total: number; accounts: Summary[] }>('admin/accounts?q=' + encodeURIComponent(q.trim()))
        .then(d => { if (live) { set(d); fail(''); } }, e => { if (live) fail((e as Error).message); });
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [q, stamp]);
  return <section className="admin-players">
    <div className="admin-toolbar">
      <input type="search" aria-label="Rechercher un joueur" placeholder="Identifiant, nation ou identifiant technique…"
        value={q} onChange={e => setQ(e.currentTarget.value)}/>
      {data && <span>{data.accounts.length} affichés sur {data.total} profils</span>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className={'admin-split' + (open ? ' with-card' : '')}>
      <table className="admin-table">
        <thead><tr><th>Joueur</th><th>Rôle</th><th>Grade</th><th>Dernière connexion</th></tr></thead>
        <tbody>{data?.accounts.map(p => <tr key={p.username} aria-selected={open === p.username} onClick={() => select(p.username)}>
          <td><button className="link" onClick={() => select(p.username)}>
            <i className="dot" style={swatch(p.color)}/><b>{p.username}</b><small><bdi>{p.nation}</bdi></small></button>
            {p.banned && <span className="badge danger">Suspendu</span>}</td>
          <td>{p.owner ? 'Principal' : ROLES[p.role]}</td>
          <td><Badge grade={p.grade} catalog={catalog}/></td>
          <td>{date(p.lastLogin)}</td>
        </tr>)}</tbody>
      </table>
      {open && <PlayerCard key={open} username={open} viewer={viewer} catalog={catalog}
        close={() => select(undefined)} changed={() => refresh(n => n + 1)}/>}
    </div>
  </section>;
}

function PlayerCard({ username, viewer, catalog, close, changed }: {
  username: string; viewer: Profile; catalog: Map<string, Item>; close: () => void; changed: () => void;
}) {
  const [d, set] = useState<Detail>();
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState('');
  const [ban, setBan] = useState({ reason: '', days: 7 });
  const [give, setGive] = useState({ grade: '', item: '', days: 0 });
  const [notes, setNotes] = useState('');
  const [confirm, setConfirm] = useState('');
  const admin = viewer.role === 'admin';
  useEffect(() => {
    api<Detail>('admin/account?u=' + encodeURIComponent(username)).then(x => { set(x); setNotes(x.notes); }, e => fail((e as Error).message));
  }, [username]);
  async function act(body: object) {
    setBusy(true); fail(''); setPassword('');
    try {
      const x = await api<Detail & { deleted?: boolean }>('admin/account', { username, ...body });
      changed();
      if (x.deleted) return close();
      set(x); setNotes(x.notes);
      if (x.password) setPassword(x.password);
    } catch (e) { fail((e as Error).message); } finally { setBusy(false); }
  }
  if (!d) return <aside className="card player-card"><p role="status">{error || 'Lecture du profil…'}</p></aside>;
  const self = d.username === viewer.username;
  // Mêmes règles que le serveur : le compte principal, soi-même et l'équipe (pour un modérateur) sont protégés.
  const protectedAccount = d.owner || self || (d.role !== '' && !admin);
  const grades = [...catalog.values()].filter(i => i.kind === 'grade');
  const goods = [...catalog.values()].filter(i => i.kind !== 'grade');
  const durations: [number, string][] = [[0, 'Durée du catalogue'], [7, '7 jours'], [30, '30 jours'], [90, '90 jours'], [365, '1 an'], [-1, 'À vie']];
  return <aside className="card player-card" aria-label={'Profil de ' + d.username}>
    <div className="card-head">
      <h3><i className="dot" style={swatch(d.color)}/>{d.username} <Badge grade={d.grade} catalog={catalog}/></h3>
      <button aria-label="Fermer la fiche" onClick={close}><Icon name="close"/></button>
    </div>
    {error && <p role="alert">{error}</p>}
    <dl className="facts">
      <div><dt>Nation</dt><dd><bdi>{d.nation}</bdi></dd></div>
      <div><dt>Inscrit le</dt><dd>{date(d.created)}</dd></div>
      <div><dt>Dernière connexion</dt><dd>{date(d.lastLogin)}</dd></div>
      <div><dt>Identifiant technique</dt><dd><code>{d.id}</code></dd></div>
    </dl>

    <fieldset disabled={busy}>
      <legend>Rôle</legend>
      {d.owner ? <p>Administrateur principal, défini sur le serveur (NS_ADMIN_ID). Il ne peut pas être modifié ici.</p> :
        <select aria-label="Rôle" value={d.role} disabled={!admin || self} onChange={e => void act({ action: 'role', role: e.currentTarget.value })}>
          {Object.entries(ROLES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>}
    </fieldset>

    <fieldset disabled={busy || protectedAccount}>
      <legend>Sanction</legend>
      {d.ban ? <div className={'ban' + (expired(d.ban) ? ' expired' : '')}>
        <p><b>{expired(d.ban) ? 'Suspension terminée' : 'Suspendu'}</b> {d.ban.until ? lasting(d.ban) : 'définitivement'} par {d.ban.by}
          {' '}· depuis le {date(d.ban.since)}<br/>Motif : <bdi>{d.ban.reason}</bdi></p>
        <button onClick={() => void act({ action: 'unban' })}>Lever la suspension</button>
      </div> : <form className="row" onSubmit={(e: FormEvent) => { e.preventDefault(); void act({ action: 'ban', ...ban }); }}>
        <input aria-label="Motif de la suspension" placeholder="Motif (visible par le joueur)" minLength={3} maxLength={200} required
          value={ban.reason} onChange={e => setBan({ ...ban, reason: e.currentTarget.value })}/>
        <select aria-label="Durée" value={ban.days} onChange={e => setBan({ ...ban, days: Number(e.currentTarget.value) })}>
          {[[1, '1 jour'], [3, '3 jours'], [7, '7 jours'], [30, '30 jours'], [0, 'Définitive']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button type="submit" className="danger">Suspendre</button>
      </form>}
      {protectedAccount && <small>Ce compte est protégé : {self ? 'c’est le vôtre' : d.owner ? 'administrateur principal' : 'membre de l’équipe'}.</small>}
    </fieldset>

    <fieldset disabled={busy || !admin}>
      <legend>Grade et objets</legend>
      {d.grade ? <p className="row">
        <Badge grade={d.grade} catalog={catalog}/> {lasting(d.grade)} · attribué par {d.grade.by ?? d.grade.source} le {date(d.grade.since)}
        <button onClick={() => void act({ action: 'ungrade' })}>Retirer</button>
      </p> : <p>Aucun grade.</p>}
      <div className="row">
        <select aria-label="Grade à attribuer" value={give.grade} onChange={e => setGive({ ...give, grade: e.currentTarget.value })}>
          <option value="">Choisir un grade…</option>
          {grades.map(i => <option key={i.id} value={i.id}>{i.name}{i.days ? ' · ' + i.days + ' j' : ' · à vie'}</option>)}
        </select>
        <select aria-label="Durée" value={give.days} onChange={e => setGive({ ...give, days: Number(e.currentTarget.value) })}>
          {durations.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <button disabled={!give.grade} onClick={() => void act({ action: 'grade', item: give.grade, days: give.days })}>Attribuer</button>
      </div>
      <ul className="owned">{d.items.map(g => <li key={g.id} className={expired(g) ? 'expired' : ''}>
        <span>{catalog.get(g.id)?.name ?? g.id}</span><small>{KINDS[catalog.get(g.id)?.kind ?? 'skin']} · {lasting(g)}</small>
        <button aria-label={'Retirer ' + (catalog.get(g.id)?.name ?? g.id)} onClick={() => void act({ action: 'take', item: g.id })}><Icon name="close" size={14}/></button>
      </li>)}</ul>
      <div className="row">
        <select aria-label="Objet à donner" value={give.item} onChange={e => setGive({ ...give, item: e.currentTarget.value })}>
          <option value="">Donner un skin ou un insigne…</option>
          {goods.map(i => <option key={i.id} value={i.id}>{KINDS[i.kind]} · {i.name}</option>)}
        </select>
        <button disabled={!give.item} onClick={() => void act({ action: 'give', item: give.item, days: give.days })}>Donner</button>
      </div>
      {!catalog.size && <small>Le catalogue est vide : créez d’abord des grades et des objets dans l’onglet Boutique.</small>}
    </fieldset>

    <fieldset disabled={busy}>
      <legend>Notes internes</legend>
      <textarea aria-label="Notes internes" maxLength={500} rows={3} placeholder="Visible uniquement par l’équipe"
        value={notes} onChange={e => setNotes(e.currentTarget.value)}/>
      <button disabled={notes === d.notes} onClick={() => void act({ action: 'note', text: notes })}>Enregistrer la note</button>
    </fieldset>

    <fieldset disabled={busy || protectedAccount}>
      <legend>Compte</legend>
      <div className="row">
        <button onClick={() => void act({ action: 'logout' })}>Déconnecter partout</button>
        {admin && <button onClick={() => void act({ action: 'password' })}>Mot de passe temporaire</button>}
      </div>
      {password && <p className="secret" role="status">Mot de passe temporaire, affiché une seule fois : <code>{password}</code>
        <br/>Transmettez-le au joueur. Il pourra le changer une fois connecté.</p>}
      {admin && <form className="row" onSubmit={(e: FormEvent) => { e.preventDefault(); void act({ action: 'delete', confirm }); }}>
        <input aria-label="Recopier l’identifiant pour supprimer" placeholder={'Recopier « ' + d.username + ' »'}
          value={confirm} onChange={e => setConfirm(e.currentTarget.value)}/>
        <button type="submit" className="danger" disabled={confirm !== d.username}>Supprimer le compte</button>
      </form>}
    </fieldset>

    {d.reports.length > 0 && <fieldset>
      <legend>Signalements visant la nation « <bdi>{d.nation}</bdi> »</legend>
      <ul className="history">{d.reports.map(r => <li key={r.id}>
        <small>{date(r.received)}</small>{REPORT_REASONS[r.reason] ?? r.reason} · par <bdi>{r.reporter}</bdi>{r.done ? ' · traité' : ''}
      </li>)}</ul>
    </fieldset>}
    <fieldset>
      <legend>Historique</legend>
      {d.history.length ? <ul className="history">{d.history.map(e => <li key={e.id}>
        <small>{date(e.at)}</small><b>{e.by}</b> · {e.detail}</li>)}</ul> : <p>Aucune action de l’équipe sur ce compte.</p>}
    </fieldset>
  </aside>;
}

const blank: Item = { id: '', kind: 'grade', name: '', description: '', price: 0, days: 30, color: '#ffb74d', includes: [], active: false };

type ShopState = { enabled: boolean; notice: string; updated?: string; by?: string };

/** Interrupteur de la boutique des joueurs et annonce affichée en tête. */
function ShopSwitch({ changed, open }: { changed: () => void; open: () => void }) {
  const [st, set] = useState<ShopState>();
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  useEffect(() => { api<ShopState>('admin/shop').then(x => { set(x); setNotice(x.notice); }, e => fail((e as Error).message)); }, []);
  async function save(enabled: boolean) {
    setBusy(true); fail('');
    try { const x = await api<ShopState>('admin/shop', { enabled, notice }); set(x); setNotice(x.notice); changed(); }
    catch (e) { fail((e as Error).message); } finally { setBusy(false); }
  }
  if (!st) return <p role="status">{error || 'Lecture de l’état de la boutique…'}</p>;
  return <div className={'card shop-switch' + (st.enabled ? ' on' : '')}>
    <div className="card-head">
      <h3><Icon name="bag"/> Boutique des joueurs · <b>{st.enabled ? 'Ouverte' : 'Fermée'}</b></h3>
      <div className="row">
        <button onClick={open}>Voir la boutique</button>
        <button className={st.enabled ? 'danger' : 'primary'} disabled={busy} onClick={() => void save(!st.enabled)}>
          {st.enabled ? 'Fermer la boutique' : 'Ouvrir la boutique'}</button>
      </div>
    </div>
    <p>{st.enabled ? 'Les joueurs voient le bouton Boutique dans le menu et les articles en vente.' :
      'Les joueurs ne voient ni le bouton ni les articles. L’équipe garde un aperçu pour préparer l’ouverture.'}
      {st.by && <> Dernier changement par {st.by} le {date(st.updated)}.</>}</p>
    <form className="row" onSubmit={(e: FormEvent) => { e.preventDefault(); void save(st.enabled); }}>
      <input aria-label="Annonce en tête de la boutique" maxLength={200} placeholder="Annonce en tête de la boutique (facultatif)"
        value={notice} onChange={e => setNotice(e.currentTarget.value)}/>
      <button type="submit" disabled={busy || notice === st.notice}>Enregistrer l’annonce</button>
    </form>
    {error && <p role="alert">{error}</p>}
  </div>;
}

function Catalog({ catalog, reload, changed, open }: { catalog: Map<string, Item>; reload: () => void; changed: () => void; open: () => void }) {
  const [form, setForm] = useState<Item | null>(null);
  const [isNew, setNew] = useState(false);
  const [error, fail] = useState('');
  const [busy, setBusy] = useState(false);
  const list = [...catalog.values()];
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true); fail('');
    try {
      await api('admin/catalog', { ...form, updated: undefined, color: form.kind === 'grade' ? form.color : '', includes: form.kind === 'grade' ? form.includes : [] });
      setForm(null); reload(); changed();
    } catch (x) { fail((x as Error).message); } finally { setBusy(false); }
  }
  return <section className="admin-shop">
    <ShopSwitch changed={changed} open={open}/>
    <p className="notice">Le paiement n’est pas encore branché. Les prix préparent la future boutique : en attendant,
      les grades et objets s’attribuent à la main depuis la fiche d’un joueur. Un objet retiré de la vente reste chez ceux qui l’ont.</p>
    <div className="admin-toolbar">
      <span>{list.length} objets au catalogue</span>
      <button className="primary" onClick={() => { setForm({ ...blank }); setNew(true); fail(''); }}><Icon name="plus"/>Nouvel objet</button>
    </div>
    {form && <form className="card item-form" onSubmit={save}>
      <div className="card-head"><h3>{isNew ? 'Nouvel objet' : 'Modifier ' + form.name}</h3>
        <button type="button" aria-label="Annuler" onClick={() => setForm(null)}><Icon name="close"/></button></div>
      <fieldset disabled={busy}>
        <label>Identifiant<input required pattern="[a-z0-9][a-z0-9\-]{1,31}" disabled={!isNew} placeholder="ex. vip-or"
          value={form.id} onChange={e => setForm({ ...form, id: e.currentTarget.value.toLowerCase() })}/>
          <small>Définitif : lettres minuscules, chiffres et tirets.</small></label>
        <label>Type<select disabled={!isNew} value={form.kind} onChange={e => setForm({ ...form, kind: e.currentTarget.value as Kind })}>
          {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Nom<input required maxLength={40} value={form.name} onChange={e => setForm({ ...form, name: e.currentTarget.value })}/></label>
        <label className="wide">Description<textarea maxLength={300} rows={2} value={form.description}
          onChange={e => setForm({ ...form, description: e.currentTarget.value })}/></label>
        <label>Prix (€)<input type="number" min={0} max={1000} step={0.01} value={form.price / 100}
          onChange={e => setForm({ ...form, price: Math.round(Number(e.currentTarget.value) * 100) })}/></label>
        <label>Durée (jours)<input type="number" min={0} max={3650} value={form.days}
          onChange={e => setForm({ ...form, days: Math.max(0, Math.round(Number(e.currentTarget.value))) })}/>
          <small>0 = à vie</small></label>
        {form.kind === 'grade' && <label>Couleur du badge<input type="color" value={form.color || '#ffb74d'}
          onChange={e => setForm({ ...form, color: e.currentTarget.value })}/></label>}
        <label className="check"><input type="checkbox" checked={form.active} onChange={e => setForm({ ...form, active: e.currentTarget.checked })}/>
          Proposé à la vente</label>
        {form.kind === 'grade' && <div className="wide includes"><span>Objets compris dans le grade</span>
          {list.filter(i => i.kind !== 'grade').map(i => <label key={i.id} className="check"><input type="checkbox" checked={form.includes.includes(i.id)}
            onChange={e => setForm({ ...form, includes: e.currentTarget.checked ? [...form.includes, i.id] : form.includes.filter(x => x !== i.id) })}/>
            {KINDS[i.kind]} · {i.name}</label>)}
          {!list.some(i => i.kind !== 'grade') && <small>Aucun skin ni insigne pour l’instant.</small>}</div>}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>Enregistrer</button>
    </form>}
    {(Object.keys(KINDS) as Kind[]).map(kind => {
      const group = list.filter(i => i.kind === kind);
      return group.length > 0 && <div key={kind} className="catalog-group">
        <h3>{KINDS[kind]}s</h3>
        <ul>{group.map(i => <li key={i.id} className="card">
          <div><b style={{ color: i.color || undefined }}>{i.name}</b> <code>{i.id}</code>
            <span className={'badge' + (i.active ? '' : ' expired')}>{i.active ? 'En vente' : 'Hors vente'}</span></div>
          <small>{i.price ? euros(i.price) : 'Gratuit'} · {i.days ? i.days + ' jours' : 'à vie'}
            {i.includes.length > 0 && ' · comprend ' + i.includes.map(x => catalog.get(x)?.name ?? x).join(', ')}</small>
          {i.description && <p>{i.description}</p>}
          <button onClick={() => { setForm({ ...i }); setNew(false); fail(''); }}><Icon name="pencil" size={16}/>Modifier</button>
        </li>)}</ul>
      </div>;
    })}
  </section>;
}

function Journal() {
  const [list, set] = useState<Entry[]>();
  const [error, fail] = useState('');
  useEffect(() => { api<Entry[]>('admin/audit').then(set, e => fail((e as Error).message)); }, []);
  if (!list) return <p role="status">{error || 'Lecture du journal…'}</p>;
  return <table className="admin-table journal">
    <thead><tr><th>Date</th><th>Par</th><th>Action</th><th>Cible</th><th>Détail</th></tr></thead>
    <tbody>{list.map(e => <tr key={e.id}><td>{date(e.at)}</td><td>{e.by}</td><td>{ACTIONS[e.action] ?? e.action}</td>
      <td><bdi>{e.target}</bdi></td><td><bdi>{e.detail}</bdi></td></tr>)}</tbody>
  </table>;
}

type AdminTab = 'dashboard' | 'players' | 'reports' | 'shop' | 'journal';

/** Panneau de l'équipe. Les modérateurs voient le suivi, les joueurs et les signalements. */
export function AdminPanel({ profile, shopChanged, openShop }: { profile: Profile; shopChanged: () => void; openShop: () => void }) {
  const admin = profile.role === 'admin';
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [items, setItems] = useState<Item[]>([]);
  const [stamp, reload] = useState(0);
  useEffect(() => { api<Item[]>('admin/catalog').then(setItems, () => setItems([])); }, [stamp]);
  const catalog = useMemo(() => new Map(items.map(i => [i.id, i])), [items]);
  const tabs: [AdminTab, string, boolean][] = [
    ['dashboard', 'Tableau de bord', true], ['players', 'Joueurs', true], ['reports', 'Signalements', true],
    ['shop', 'Boutique', admin], ['journal', 'Journal', admin],
  ];
  return <section className="monitor admin-panel">
    <h2>Administration <small>{ROLES[profile.role ?? ''] ?? ''}</small></h2>
    <nav className="admin-tabs" role="tablist" aria-label="Sections de l’administration">
      {tabs.filter(t => t[2]).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>)}
    </nav>
    {tab === 'dashboard' ? <Dashboard/> : tab === 'players' ? <Players viewer={profile} catalog={catalog}/> :
      tab === 'reports' ? <Reports/> : tab === 'shop' ? <Catalog catalog={catalog} reload={() => reload(n => n + 1)} changed={shopChanged} open={openShop}/> : <Journal/>}
  </section>;
}
