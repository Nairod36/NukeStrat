import { useEffect, useState } from 'react';

interface Release { version: string; builtAt: string; deployedAt?: string }
declare const __RELEASE__: Release;
const current = __RELEASE__;
const format = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

/** Le numéro affiché reste celui du code chargé, même après une nouvelle publication. */
export function Version({ menu = false }: { menu?: boolean }) {
  const [online, setOnline] = useState<Release>();
  useEffect(() => {
    if (location.protocol === 'file:' || import.meta.env.DEV) return;
    const controller = new AbortController();
    const check = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch('/version.json', { cache: 'no-store', signal: controller.signal });
        if (!response.ok) return;
        const data = await response.json();
        if (typeof data?.version === 'string' && typeof data.builtAt === 'string' && Number.isFinite(Date.parse(data.builtAt))) {
          setOnline(data);
        }
      } catch { /* La version embarquée reste lisible hors ligne. */ }
    };
    void check();
    const timer = window.setInterval(check, 90000);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  const changed = online && (online.version !== current.version || online.builtAt !== current.builtAt);
  const deployed = !changed && typeof online?.deployedAt === 'string' && Number.isFinite(Date.parse(online.deployedAt)) ? online.deployedAt : null;
  const stamp = deployed ?? current.builtAt;
  return <div className="release" title={'NukeStrat v' + current.version + ' · Compilation du ' + format.format(new Date(current.builtAt))}>
    <b>v{current.version}</b> ·{' '}
    {changed && menu
      ? <button type="button" onClick={() => location.reload()}>Actualiser · v{online.version}</button>
      : <time dateTime={stamp}>{deployed ? 'Publié' : 'Compilé'} le {format.format(new Date(stamp))}</time>}
    {changed && !menu && <span>· Mise à jour disponible</span>}
  </div>;
}
