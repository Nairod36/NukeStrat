import { memo, type ReactNode } from 'react';
import { BUILDINGS, BUILDING_TYPES, NUKES, NUKE_TYPES, SILO_CAPACITY } from '../../game/constants';
import type { BuildingType, NukeType } from '../../game/constants';
import { fmt } from '../../render/labels';
import type { ActionInfo } from '../state';
import { BuildingArt } from '../BuildingArt';
import { useCtl, useUi } from './context';

const SHORT: Record<string, string> = {
  amd: 'SAM',
  shelter: 'Abri',
  battery: 'Batterie',
  oilwell: 'Pétrole',
  port: 'Port',
};

function Emblem({ type }: { type: NukeType }) {
  const hydrogen = type === 'strategic';
  const accent = hydrogen ? '#dba1ff' : '#ffc45a';
  return <svg viewBox="0 0 40 40" width="34" height="34" aria-hidden="true">
    <path d="M20 1 36 10V30L20 39 4 30V10Z" fill="#192635" stroke={accent} strokeWidth="2"/>
    <path d="M7 12 20 5 33 12M7 28 20 35 33 28" stroke={accent} opacity=".45" fill="none"/>
    <path d={hydrogen ? 'M14 11V29M26 11V29M14 20H26' : 'M13 29 19 11H21L27 29M15 23H25'}
      stroke={accent} strokeWidth="4" fill="none"/>
  </svg>;
}

function Cost({ credits, metal, uranium }: ActionInfo) {
  return <span className="cost">
    <svg viewBox="0 0 12 12" role="img" aria-label="Crédits">
      <circle cx="6" cy="6" r="5" fill="#ffca64"/><path d="M6 3 8 6 6 9 4 6Z" fill="#ad6b23"/>
    </svg>{fmt(credits)}
    {!!metal && <><svg viewBox="0 0 12 12" role="img" aria-label="Métal">
      <path d="M0 9 2 4H10L12 9Z" fill="#b0c7d9"/><path d="M2 4H10L9 6H2Z" fill="#f3fbff"/>
    </svg>{fmt(metal)}</>}
    {!!uranium && <><svg viewBox="0 0 12 12" role="img" aria-label="Uranium">
      <path d="M6 0 11 3 10 9 6 12 1 9 1 3Z" fill="#9adf83"/><path d="M6 0 5 5 1 3Z" fill="#eaffad"/>
    </svg>{fmt(uranium)}</>}
  </span>;
}

interface BtnProps {
  icon: ReactNode;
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
      aria-pressed={selected}
      title={info.disabled && info.why ? `${title}\n⛔ ${info.why}` : title}
      onClick={onPick}
    >
      <span className="key">{hotkey}</span>
      <span className="ico">
        {icon}
      </span>
      <span>{name}</span>
      <Cost {...info} />
    </button>
  );
});

const BuildButton = memo(function BuildButton({ type }: { type: BuildingType }) {
  const ctl = useCtl();
  const info = useUi((s) => s.actions.build[type]!);
  const selected = useUi((s) => s.mode.kind === 'build' && s.mode.type === type);
  const d = BUILDINGS[type];
  return (
    <ActionButton
      icon={<BuildingArt type={type} />}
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
      icon={<Emblem type={type} />}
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

export const ActionBar = memo(function ActionBar() {
  return (
    <div id="bottombar" className="panel">
      <div className="row tools">
        <Fleet />
        <Ratio />
        <Salvo />
      </div>
      <div className="row" id="actions">
        {BUILDING_TYPES.map((t) => (
          <BuildButton key={t} type={t} />
        ))}
        <div className="sep" />
        {NUKE_TYPES.map((n) => (
          <NukeButton key={n} type={n} />
        ))}
      </div>
    </div>
  );
});
