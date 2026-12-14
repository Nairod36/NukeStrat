import { Radio } from './Radio';
import { SoundControl } from '../SoundControl';
import { memo } from 'react';
import { useCtl, useUi } from './context';

function Glyph({shape}: {shape: string}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    width="16" height="16" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round"><path d={shape}/></svg>;
}

const SPEEDS: { v: number; label: string; title: string }[] = [
  { v: 0, label: 'Pause', title: 'Pause (P)' },
  { v: 1, label: '1×', title: 'Vitesse normale' },
  { v: 2, label: '2×', title: 'Vitesse ×2' },
  { v: 4, label: '4×', title: 'Vitesse ×4' },
];

function Info() {
  const t = useUi((s) => s.top);
  return (
    <div id="topbar" className="panel">
      <span className="match-time"><Glyph shape="M9 2h6m-3 1v2m6 2 2-2M12 9v5l3 2M21 14a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z"/>{t.time}</span>
      <span className="winter" title="L'hiver nucléaire réduit croissance et revenus de tous. Les abris l'atténuent.">
        <Glyph shape="M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3"/> Hiver <span className="winter-detail">nucléaire</span>
        <span className="bar">
          <div style={{ width: `${t.winterPct}%` }} />
        </span>{' '}
        {t.winterLabel} %
      </span>
      <span>
        <Glyph shape="M3 17 21 3l-5 18-5-7-8 3Zm8-3L21 3"/> {t.missiles} en vol
      </span>
    </div>
  );
}

function SysBar() {
  const ctl = useCtl();
  const speed = useUi((s) => s.speed);
  const marketOpen = useUi((s) => s.marketOpen);
  return (
    <div id="sysbar" className="panel">
      {ctl.radio ? <Radio radio={ctl.radio}/> : <div id="speed">
        {ctl.session ? <b className="live">EN LIGNE</b> : SPEEDS.map((s) => (
          <button key={s.v} aria-label={s.title} className={speed === s.v ? 'on' : ''} title={s.title} onClick={() => ctl.setSpeed(s.v)}>
            {s.v === 0 ? <svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true">
              <path d="M3 2h3v12H3zm7 0h3v12h-3z" />
            </svg> : s.label}
          </button>
        ))}
      </div>}
      <button type="button" id="btn-market" className={marketOpen ? 'on' : ''} title="Marché mondial (M)" onClick={() => ctl.setMarket(!marketOpen)}>
        <Glyph shape="M3 4v16h18M6 14l5-6 4 3 6-7m-5 0h5v5"/> Marché
      </button>
      <SoundControl />
      <button type="button" id="btn-menu" title="Menu (Échap)" onClick={() => ctl.togglePause()}>
        <Glyph shape="M3 6h18M3 12h18M3 18h18"/> Menu
      </button>
    </div>
  );
}

export const TopBar = memo(function TopBar() {
  return (
    <div className="toprow">
      <Info />
      <SysBar />
    </div>
  );
});
