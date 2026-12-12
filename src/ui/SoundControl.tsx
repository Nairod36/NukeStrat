import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { sound, type Channel } from './audio';

const labels: Record<Channel, string> = { master: 'Général', effects: 'Effets', alerts: 'Alertes', interface: 'Interface', music: 'Musique' };

export function SoundControl() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const s = useSyncExternalStore(sound.subscribe, () => sound.settings);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); setOpen(false); }
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [open]);
  return <div className="audio-wrap" ref={ref}>
    <button className="audio-open" title="Son · V pour couper ou rétablir" aria-expanded={open} aria-label="Réglages audio" onClick={() => setOpen(!open)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" width="18" height="18">
        <path d="M3 9h4l5-4v14l-5-4H3z" />
        <path d={s.muted || !s.master ? 'm16 9 6 6m0-6-6 6' : 'M16 8q4 4 0 8m3-11q7 7 0 14'}/>
      </svg>
    </button>
    {open && <div className="audio-panel panel">
      <div className="panel-title">Son <button onClick={() => sound.change({ muted: !s.muted })}>{s.muted ? 'Rétablir' : 'Couper'} · V</button></div>
      {(Object.keys(labels) as Channel[]).map((k) =>
        <label key={k}>{labels[k]}<input aria-label={labels[k]} type="range" min="0" max="100" value={s[k]}
          onChange={(e) => sound.change({ [k]: e.currentTarget.valueAsNumber })}/><span>{s[k]}</span></label>)}
    </div>}
  </div>;
}
