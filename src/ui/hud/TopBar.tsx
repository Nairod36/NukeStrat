import { SoundControl } from '../SoundControl';
import { memo } from 'react';
import { useCtl, useUi } from './context';

const SPEEDS: { v: number; label: string; title: string }[] = [
  { v: 0, label: '⏸', title: 'Pause (P)' },
  { v: 1, label: '1×', title: 'Vitesse normale' },
  { v: 2, label: '2×', title: 'Vitesse ×2' },
  { v: 4, label: '4×', title: 'Vitesse ×4' },
];

function Info() {
  const t = useUi((s) => s.top);
  return (
    <div id="topbar" className="panel">
      <span>⏱ {t.time}</span>
      <span className="winter" title="L'hiver nucléaire réduit croissance et revenus de tous. Les abris l'atténuent.">
        ❄ Hiver nucléaire{' '}
        <span className="bar">
          <div style={{ width: `${t.winterPct}%` }} />
        </span>{' '}
        {t.winterLabel} %
      </span>
      <span>
        🚀 {t.missiles} en vol
        {t.onMe ? (
          <>
            {' · '}
            <b style={{ color: '#ff7043' }}>{t.onMe} sur vous !</b>
          </>
        ) : null}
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
      <div id="speed">
        {ctl.session ? <b className="live">EN LIGNE</b> : SPEEDS.map((s) => (
          <button key={s.v} className={speed === s.v ? 'on' : ''} title={s.title} onClick={() => ctl.setSpeed(s.v)}>
            {s.label}
          </button>
        ))}
      </div>
      <button type="button" id="btn-market" className={marketOpen ? 'on' : ''} title="Marché mondial (M)" onClick={() => ctl.setMarket(!marketOpen)}>
        📈 Marché
      </button>
      <SoundControl />
      <button type="button" id="btn-menu" title="Menu (Échap)" onClick={() => ctl.togglePause()}>
        ☰ Menu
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
