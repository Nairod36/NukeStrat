import { useEffect, useRef, useState } from 'react';
import { store } from './options';
import { Icon } from './MenuIcon';
import movie from './art/gameplay.mp4';

const preference = 'nukestrat.menu.video';
function autoplay() {
  const net = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || net.connection?.saveData) return false;
  try { return localStorage.getItem(preference) !== 'off'; } catch { return true; }
}

/** La vidéo se décharge en quittant l'accueil. Les fenêtres modales suspendent la lecture. */
export function useMenuMovie(active: boolean, covered: boolean, watch: () => void) {
  const video = useRef<HTMLVideoElement>(null);
  const [enabled, setEnabled] = useState(autoplay);
  const [blocked, setBlocked] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const reduce = () => { if (query.matches) setEnabled(false); };
    query.addEventListener('change', reduce);
    return () => query.removeEventListener('change', reduce);
  }, []);

  useEffect(() => {
    const el = video.current;
    if (!active || !el || failed) return;
    let disposed = false;
    function sync() {
      if (!el) return;
      if (covered || !enabled || blocked || document.hidden) { el.pause(); return; }
      el.muted = true;
      void el.play().catch(e => {
        if (disposed || e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') setBlocked(true);
        else setFailed(true);
      });
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', sync);
      el.pause();
    };
  }, [active, enabled, covered, blocked, failed]);

  const playing = enabled && !blocked;
  const label = playing ? 'Mettre la vidéo en pause' : 'Lire la vidéo de la partie';
  // Aucune source média avant le premier consentement en mode économie de données.
  const [loaded, setLoaded] = useState(enabled);
  const film = active && !failed && (enabled || loaded) && <video className="menu-movie" ref={video}
    src={movie} preload="none" muted playsInline loop disablePictureInPicture aria-hidden="true"
    onPlaying={e => { setLoaded(true); e.currentTarget.classList.add('visible'); }}
    onError={() => setFailed(true)}/>;
  const control = active && !failed && <div className="movie-controls">
    <button className="movie-watch" title="Voir la partie" aria-label="Voir la partie" onClick={watch}>
      <Icon name="expand" size={16}/><span>Voir la partie</span>
    </button>
    <button className="movie-toggle" title={label} aria-label={label}
      onClick={() => {
        store(preference, playing ? 'off' : 'on');
        setEnabled(!playing);
        setBlocked(false);
      }}>
      <svg viewBox="0 0 20 20" fill="currentColor" width="16" height="16" aria-hidden="true">
        <path d={playing ? 'M4 3H8V17H4ZM12 3H16V17H12Z' : 'M4 2L18 10 4 18Z'}/>
      </svg>
    </button>
  </div>;
  return { film, control };
}

export function GameplayVideo() {
  return <section className="gameplay-preview">
    <h2 id="setup-title">NukeStrat · Partie solo · 1080p</h2>
    <video src={movie} controls playsInline autoPlay muted loop aria-label="Extrait de partie avec l’interface complète" />
  </section>;
}
