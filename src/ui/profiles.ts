export type Profile = {
  id: string; username: string; nation: string; color: number; created: string;
  /** Membre de l'équipe (administrateur ou modérateur). */
  admin: boolean;
  role?: '' | 'moderator' | 'admin';
  /** Grade actif et objets possédés, y compris ceux compris dans le grade. */
  grade?: { id: string; until?: string } | null;
  items?: string[];
};

const offline = 'Le service de profils ne répond pas. Réessayez dans un instant.';
const routing = 'Le site renvoie la page du jeu à la place du service de profils. La configuration du serveur doit être corrigée.';

export class ProfileUnavailable extends Error {}

/** Une réécriture vers index.html donne un HTTP 200 même quand l'API est absente. */
export async function api<T>(path: string, body?: object): Promise<T> {
  const r = await fetch('/api/' + path, {
    method: body ? 'POST' : 'GET', cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(9000),
  }).catch(() => { throw new ProfileUnavailable(offline); });
  if (r.status >= 500) throw new ProfileUnavailable(offline);
  const mime = r.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (mime !== 'application/json') {
    throw new ProfileUnavailable(r.ok && mime === 'text/html' ? routing : offline);
  }
  const data = await r.json().catch(() => { throw new ProfileUnavailable(offline); });
  if (!r.ok) throw new Error(typeof data?.error === 'string' ? data.error : offline);
  if (path === 'me' && data !== null &&
      (typeof data?.id !== 'string' || typeof data?.nation !== 'string' ||
       typeof data?.username !== 'string' || !Number.isInteger(data.color) || data.color < 0 || data.color >= 16)) {
    throw new ProfileUnavailable(offline);
  }
  return data;
}
