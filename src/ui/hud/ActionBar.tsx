import { memo } from 'react';
import { BUILDINGS, BUILDING_TYPES, NUKES, NUKE_TYPES } from '../../game/constants';
import type { BuildingType, NukeType } from '../../game/constants';
import { buildingIconUrl, nukeIconUrl } from '../../render/icons';
import { fmt } from '../../render/labels';
import { Ico } from '../icons';
import { costStr } from '../snapshot';
import type { ActionInfo } from '../state';
import { useCtl, useUi } from './context';

const SHORT: Record<string, string> = {
  amd: 'Anti-missile',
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
      title={info.why === 'Silo requis' ? `${d.desc} (Silo requis)` : d.desc}
      info={info}
      selected={selected}
      nuke
      onPick={() => ctl.selectNuke(type)}
    />
  );
});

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
        <Ratio />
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
