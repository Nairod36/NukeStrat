import { TPS } from '../../game/constants';
import { HOLD_TICKS, POLICIES } from '../../game/strategy';
import type { Policy } from '../../game/strategy';
import { useCtl, useUi } from './context';

export function Strategy() {
  const ctl = useCtl();
  const s = useUi((u) => u.res.strategy);
  if (!s.active) return null;
  return <div className="doctrine">
    <div className="panel-title">Doctrine <span>{s.wait ? s.wait + ' s' : '30 s'}</span></div>
    <div className="policies">{(Object.keys(POLICIES) as Policy[]).map((policy) =>
      <button key={policy} title={POLICIES[policy].description} disabled={!!s.wait && s.policy !== policy}
        aria-pressed={s.policy === policy} onClick={() => { if (policy !== s.policy) ctl.order({ kind: 'policy', policy }); }}>
        {POLICIES[policy].name}</button>)}</div>
    <p>{POLICIES[s.policy].description}</p>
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
