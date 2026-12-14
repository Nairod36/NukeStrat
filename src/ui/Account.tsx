import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Icon } from './MenuIcon';
import { api, ProfileUnavailable, type Profile } from './profiles';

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
        <input id="profile-username" name="username" type="text" required autoComplete="username" placeholder="3 à 20 lettres, chiffres ou _"
          pattern="[A-Za-z0-9_]{3,20}" maxLength={20} autoCapitalize="none" spellCheck={false} />
      </label>
      <label>Mot de passe
        <input id="profile-password" name="password" type="password" required minLength={signup ? 15 : 1} maxLength={128}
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
