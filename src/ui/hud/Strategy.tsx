import { RAIN_PENALTY } from '../../game/weather';
import { clock } from '../snapshot';
import { BUILDINGS, BUILDING_TYPES, TPS } from '../../game/constants';
import { HOLD_SECONDS, HOLD_TICKS, RUSH_BONUS, RUSH_COST, RUSH_SECONDS, WOOD_CAP } from '../../game/strategy';
import { BuildingArt } from '../BuildingArt';
import { BENEFIT, CITY_RANKS } from '../../game/upgrades';
import { useState } from 'react';
import { useCtl, useUi } from './context';

export function Strategy({ closeDrawer }: { closeDrawer: () => void }) {
  const ctl = useCtl();
  const s = useUi((u) => u.res.strategy);
  const [woods, setWoods] = useState(false);
  const open = useUi(u => u.manage);
  const [filter, setFilter] = useState('all');
  if (!s.active) return null;
  const ready = s.sites.filter(c => c.canUpgrade).length;
  const types = BUILDING_TYPES.filter(t => s.sites.some(c => c.type === t));
  const shown = s.sites.filter(c => filter === 'all' || (filter === 'ready' ? c.canUpgrade : c.type === filter));
  return <div className="districts">
    <button className="woods" aria-expanded={woods} title="Gérer les forêts et l’exploitation du bois" onClick={() => setWoods(!woods)}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6 1 2 7h2l-3 5h4v3h2v-3h4L8 7h2zM11 3l-1 2 2 4h-1l2 3h3l-3-5h1z"/></svg>
      <span>{s.forests} forêts</span><b>{s.wood} bois</b>
      <span>{s.rush ? s.rush + ' s' : s.harvest ? '+' + s.harvest + '/s' : '+' + s.bonus + ' %'} {woods ? '▾' : '▸'}</span>
    </button>
    {woods && <div className="timber">
      <b>Bois {s.wood}/{WOOD_CAP} · Travaux +{s.bonus} %</b>
      <span>{!s.forests ? 'Aucune forêt productive.' : s.wood >= WOOD_CAP ? 'Stock plein. Coupe en pause.' :
        'La coupe abat vos arbres et réduit de moitié les crédits des forêts. Ils repoussent lentement.'}</span>
      <button aria-pressed={s.logging} onClick={() => ctl.order({ kind: 'logging', enabled: !s.logging })}>
        {s.logging ? 'Arrêter la coupe' : 'Exploiter le bois'}
      </button>
      <span>+{RUSH_BONUS} % de vitesse sur tous les chantiers pendant {RUSH_SECONDS} s.</span>
      <button disabled={!!s.rush || s.wood < RUSH_COST || !s.hasWorks}
        onClick={() => ctl.order({ kind: 'rush' }, 'Chantiers accélérés')}>
        {s.rush ? 'Accélération · ' + s.rush + ' s' : 'Accélérer · ' + RUSH_COST + ' bois'}
      </button>
      {!s.hasWorks && !s.rush && <small>Lancez un chantier pour l’accélérer.</small>}
    </div>}
    <button className="city-toggle" title="Gérer mes bâtiments (I)" onClick={() => ctl.toggleSites()} aria-expanded={open}>
      <span>{open ? '▾' : '▸'} Mes bâtiments · {s.sites.length}</span>
      <b>{ready ? '↑ ' + ready : 'Gérer'}</b>
    </button>
    {open && <div className="city-list">
      <select aria-label="Filtrer les bâtiments" value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">Tous les bâtiments</option>
        <option value="ready">Améliorables ({ready})</option>
        {types.map(t => <option key={t} value={t}>{BUILDINGS[t].name}</option>)}
        {filter !== 'all' && filter !== 'ready' && !types.some(t => t === filter) &&
          <option value={filter}>Aucun bâtiment de ce type</option>}
      </select>
      {shown.length === 0 && <small>{s.sites.length ? 'Aucun bâtiment pour ce filtre.' : 'Construisez votre premier bâtiment.'}</small>}
      {shown.map(c => {
        const name = BUILDINGS[c.type].name;
        return <div key={c.id} className="city-row">
          <button title={'Centrer · ' + name} className="city-place" onClick={() => { ctl.renderer.focus(c.tile, 26); closeDrawer(); }}>
            <BuildingArt type={c.type}/><span><b>{name}</b>
            <small>Niv. {c.level}{c.type === 'city' && ' · ' + CITY_RANKS[c.level - 1] + ' +' + c.income + '/s'}</small></span>
          </button>
          {c.progress !== null ? <span>{c.progress} %</span> : c.price ?
            <button title={BENEFIT[c.type] + ' · ' + c.price + ' · ' + c.seconds + ' s'}
              aria-label={'Améliorer ' + name + ' au niveau ' + (c.level + 1)}
              disabled={!c.canUpgrade} onClick={() => ctl.quickUpgrade(c.tile)}>
              ↑ {c.level + 1}
            </button> : <span>Max.</span>}
          {c.price && c.progress === null && <small>{c.price} · {c.seconds} s</small>}
        </div>;
      })}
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
  const rain = useUi(u => u.top.rainSeconds);
  const { relays, leader, ticks, relayDelay } = useUi((u) => u.res.strategy);
  if (status) return <div className="objectives panel" role="status">{status} <button onClick={() => ctl.quit()}>Menu</button></div>;
  return <div className="objectives panel">
    {relays.map((r, i) => <button key={i} style={{ color: r.color }} title={'Relais ' + 'ABC'[i] + ' · ' + r.name}
      onClick={() => ctl.renderer.focus(ctl.game.relays[i], 9)}>◇ {'ABC'[i]}</button>)}
    <span>{relayDelay ? `Activation dans ${clock(relayDelay)}` : leader ? leader + ' · ' + Math.ceil((HOLD_TICKS - ticks) / TPS) + ' s' : `Tenir 2 relais pendant ${HOLD_SECONDS} s`}</span>
    {rain > 0 && <span className="rain" title={`Progression terrestre réduite de ${RAIN_PENALTY} % dans le cercle bleu`}>
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M5 15a4 4 0 0 1 1-8 6 6 0 0 1 11.6 1A3.5 3.5 0 0 1 19 15M9 14l-2 5m7-5-3 7m7-4-1 2"/>
      </svg>Averse · −{RAIN_PENALTY} % · {rain} s</span>}
    <div className="objective-fill" style={{ width: ticks * 100 / HOLD_TICKS + '%' }} />
  </div>;
}
