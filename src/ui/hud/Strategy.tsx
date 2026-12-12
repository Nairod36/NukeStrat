import { TPS } from '../../game/constants';
import { HOLD_TICKS } from '../../game/strategy';
import { CITY_RANKS } from '../../game/upgrades';
import { useState } from 'react';
import { useCtl, useUi } from './context';

export function Strategy({ closeDrawer }: { closeDrawer: () => void }) {
  const ctl = useCtl();
  const s = useUi((u) => u.res.strategy);
  const wood = useUi((u) => u.res.income.forests);
  const [open, setOpen] = useState(false);
  if (!s.active) return null;
  const ready = s.cities.filter((c) => c.canUpgrade).length;
  return <div className="districts">
    <div className="woods" title="Chaque groupe de 10 cases boisées saines accélère vos travaux de 2 %, jusqu’à 30 %.">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6 1 2 7h2l-3 5h4v3h2v-3h4L8 7h2zM11 3l-1 2 2 4h-1l2 3h3l-3-5h1z"/></svg>
      <span>{s.forests} forêts</span><b>+{wood}/s</b><span>Travaux +{s.bonus} %</span>
    </div>
    <button className="city-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
      <span>{open ? '▾' : '▸'} Villes · {s.cities.length}</span>
      <b>{ready ? '↑ ' + ready + ' dispo.' : 'Gérer'}</b>
    </button>
    {open && <div className="city-list">
      {s.cities.map((c, i) => <div className="city-row" key={c.id}>
        <button title="Centrer sur la ville" className="city-place" onClick={() => { ctl.renderer.focus(c.tile, 26); closeDrawer(); }}>
          <b>{String(i + 1).padStart(2, '0')} · {CITY_RANKS[c.level - 1]}</b>
          <small>Niv. {c.level} · +{c.income}/s</small>
        </button>
        {c.progress !== null ? <span>{c.progress} %</span> : c.price ?
          <button title={c.price + ' · ' + c.seconds + ' s'} aria-label={'Améliorer la ville ' + (i + 1)}
            disabled={!c.canUpgrade} onClick={() => ctl.order({ kind: 'upgrade', id: c.id }, 'Travaux lancés')}>
            ↑ {c.level + 1}
          </button> : <span>Max.</span>}
        {c.price && c.progress === null && <small>{c.price} · {c.seconds} s</small>}
      </div>)}
      <button onClick={() => { ctl.selectBuild('city'); closeDrawer(); }}>+ Fonder une ville</button>
    </div>}
    {s.recover && <div className="reserve">
      <b>Réserve de crise · choix unique</b>
      <button onClick={() => ctl.order({ kind: 'recover', choice: 'people' })}>+40 % de l’effectif maximal</button>
      <button onClick={() => ctl.order({ kind: 'recover', choice: 'funds' })}>+1 500 crédits et 80 métal</button>
    </div>}
  </div>;
}

export function Objectives() {
  const ctl = useCtl();
  const status = useUi((u) => u.connection);
  const { relays, leader, ticks } = useUi((u) => u.res.strategy);
  if (status) return <div className="objectives panel" role="status">{status} <button onClick={() => ctl.quit()}>Menu</button></div>;
  return <div className="objectives panel">
    {relays.map((r, i) => <button key={i} style={{ color: r.color }} title={'Relais ' + 'ABC'[i] + ' · ' + r.name}
      onClick={() => ctl.renderer.focus(ctl.game.relays[i], 9)}>◇ {'ABC'[i]}</button>)}
    <span>{leader ? leader + ' · ' + Math.ceil((HOLD_TICKS - ticks) / TPS) + ' s' : 'Tenir 2 relais pendant 90 s'}</span>
    <div className="objective-fill" style={{ width: ticks * 100 / HOLD_TICKS + '%' }} />
  </div>;
}
