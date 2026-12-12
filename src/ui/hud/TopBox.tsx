import { memo } from 'react';
import { BUILDINGS, NUKES } from '../../game/constants';
import { useCtl, useUi } from './context';

/** Bandeau « Construire / Cible » avec la raison de l'impossibilité sous le curseur. */
export const ModeBox = memo(function ModeBox() {
  const mode = useUi((s) => s.mode);
  const salvo = useUi((s) => s.actions.salvo);
  const why = useUi((s) => s.modeWhy);
  const seconds = useUi((s) => s.voyageSeconds);
  if (mode.kind === 'none') return null;
  const what = mode.kind === 'fleet' ? (mode.id ? 'Changer de destination' : 'Flotte · choisir une côte')
    : mode.kind === 'build' ? BUILDINGS[mode.type].name + (mode.type === 'amd' ? ' · rayon 24 cases' : '')
    : `${NUKES[mode.type].name} ×${salvo} · rayon ${NUKES[mode.type].radius} cases`;
  return (
    <div id="modebox" className={why ? 'bad' : ''}>
      <strong>{what}</strong> · clic pour valider · Échap pour annuler
      {(mode.kind === 'nuke' || mode.kind === 'build' && mode.type === 'amd') &&
        <div className="zone-key"><span>● SAM allié</span><span>● SAM adverse</span><span>◌ Recharge</span></div>}
      {seconds !== null && <div className="mode-why">Traversée · {seconds} s</div>}
      {why ? <div className="mode-why">{why}</div> : null}
    </div>
  );
});

export const SpawnBox = memo(function SpawnBox() {
  const ctl = useCtl();
  const sp = useUi((s) => s.spawn);
  if (!sp.active) return null;
  return (
    <div id="spawnbox" className="panel">
      <div id="spawn-text">
        {sp.spawned
          ? `Point de départ choisi. Début dans ${sp.secs} s (cliquez ailleurs pour changer).`
          : `Cliquez sur une terre pour choisir votre point de départ — ${sp.secs} s`}
      </div>
      {sp.spawned && !ctl.session ? (
        <button id="btn-start" className="primary" onClick={() => ctl.startPlay()}>
          Commencer maintenant
        </button>
      ) : null}
    </div>
  );
});
