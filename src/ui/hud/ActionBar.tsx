import { memo } from 'react';
import { BUILDINGS, BUILDING_TYPES, NUKES, NUKE_TYPES, SILO_CAPACITY } from '../../game/constants';
import type { BuildingType, NukeType } from '../../game/constants';
import { buildingIconUrl, nukeIconUrl } from '../../render/icons';
import { fmt } from '../../render/labels';
import { Ico } from '../icons';
import { costStr } from '../snapshot';
import type { ActionInfo } from '../state';
import { useCtl, useUi } from './context';

const SHORT: Record<string, string> = {
  amd: 'SAM',
  shelter: 'Abri',
  battery: 'Batterie',
  oilwell: 'Pétrole',
  port: 'Port',
};

interface BtnProps {
  icon: string;
  name: string;
  hotkey: string;
  title: string;
  info: ActionInfo;
  selected: boolean;
  nuke?: boolean;
  onPick: () => void;
}

const ActionButton = memo(function ActionButton({ icon, name, hotkey, title, info, selected, nuke, onPick }: BtnProps) {
  return (
    <button
      className={'act' + (nuke ? ' nuke' : '') + (selected ? ' sel' : '')}
      disabled={info.disabled}
      title={info.disabled && info.why ? `${title}\n⛔ ${info.why}` : title}
      onClick={onPick}
    >
      <span className="key">{hotkey}</span>
      <span className="ico">
        <Ico src={icon} size={28} />
      </span>
      <span>{name}</span>
      <span className="cost">{costStr(info.credits, info.metal, info.uranium)}</span>
    </button>
  );
});

const BuildButton = memo(function BuildButton({ type, color }: { type: BuildingType; color: string }) {
  const ctl = useCtl();
  const info = useUi((s) => s.actions.build[type]!);
  const selected = useUi((s) => s.mode.kind === 'build' && s.mode.type === type);
  const d = BUILDINGS[type];
  return (
    <ActionButton
      icon={buildingIconUrl(type, color, 28)}
      name={SHORT[type] ?? d.name}
      hotkey={d.hotkey}
      title={d.desc}
      info={info}
      selected={selected}
      onPick={() => ctl.selectBuild(type)}
    />
  );
});

const NukeButton = memo(function NukeButton({ type }: { type: NukeType }) {
  const ctl = useCtl();
  const info = useUi((s) => s.actions.nuke[type]!);
  const selected = useUi((s) => s.mode.kind === 'nuke' && s.mode.type === type);
  const d = NUKES[type];
  return (
    <ActionButton
      icon={nukeIconUrl(type, 28)}
      name={d.name}
      hotkey={d.key.toUpperCase()}
      title={`Rayon de ${d.radius} cases. ${d.desc}`}
      info={info}
      selected={selected}
      nuke
      onPick={() => ctl.selectNuke(type)}
    />
  );
});

function Salvo() {
  const ctl = useCtl();
  const { salvo, stock } = useUi((s) => s.actions);
  if (!stock.capacity) return null;
  const choose = (count: number) => {
    ctl.setSalvo(count);
    // Sur mobile, rendre les deux boutons visibles même si la barre a défilé.
    const row = document.getElementById('actions');
    if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = row.scrollWidth;
  };
  return (
    <div className="salvo" role="group" aria-label="Missiles par salve">
      <span>Salve</span>
      {Array.from({ length: SILO_CAPACITY }, (_, i) => i + 1).map((count) => (
        <button key={count} aria-pressed={salvo === count}
          aria-label={count === 1 ? 'Un missile' : count + ' missiles'}
          onClick={() => choose(count)}>×{count}</button>
      ))}
      <strong title="Tirs disponibles dans vos silos">{stock.ready}/{stock.capacity}</strong>
      <span className="reload">{stock.reloadSeconds ? `+1 · ${stock.reloadSeconds}s` : ''}</span>
    </div>
  );
}

function Fleet() {
  const ctl = useCtl();
  const selected = useUi((s) => s.mode.kind === 'fleet');
  const active = useUi((s) => s.res.strategy.active);
  const count = useUi((s) => s.res.attacks.filter((a) => a.kind === 'boat').length);
  return <button className="fleet-btn" disabled={!active} aria-pressed={selected} title="Tracer une traversée (B)" onClick={() => ctl.selectFleet()}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M3 11l9-3 9 3-3 7H6zM7 10V5h10v5M12 5V2m0 7v9M3 21h18"/>
    </svg>Flotte {count || ''}<kbd>B</kbd>
  </button>;
}

function Ratio() {
  const ctl = useCtl();
  const ratio = useUi((s) => s.ratio);
  const pct = Math.round(ratio * 100);
  const sent = useUi((s) => Math.floor(s.res.available * s.ratio));
  return (
    <div className="ratio" title="Part des troupes disponibles à envoyer (↑ / ↓)">
      <span>Envoi · {fmt(sent)}</span>
      <input type="range" aria-label="Part des troupes disponibles" id="ratio" min={5} max={100} step={5} value={pct} onChange={(e) => ctl.setRatio(Number(e.target.value) / 100)} />
      <b id="ratio-val">{pct}%</b>
    </div>
  );
}

export const ActionBar = memo(function ActionBar({ color }: { color: string }) {
  return (
    <div id="bottombar" className="panel">
      <div className="row tools">
        <Fleet />
        <Ratio />
        <Salvo />
      </div>
      <div className="row" id="actions">
        {BUILDING_TYPES.map((t) => (
          <BuildButton key={t} type={t} color={color} />
        ))}
        <div className="sep" />
        {NUKE_TYPES.map((n) => (
          <NukeButton key={n} type={n} />
        ))}
      </div>
    </div>
  );
});
