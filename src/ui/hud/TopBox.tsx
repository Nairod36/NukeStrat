import { memo } from 'react';
import { BUILDINGS, NUKES } from '../../game/constants';
import { useCtl, useUi } from './context';

/** Bandeau « Construire / Cible » avec la raison de l'impossibilité sous le curseur. */
export const ModeBox = memo(function ModeBox() {
  const mode = useUi((s) => s.mode);
  const salvo = useUi((s) => s.actions.salvo);
  const why = useUi((s) => s.modeWhy);
  if (mode.kind === 'none') return null;
  const what = mode.kind === 'build' ? `Construire : ${BUILDINGS[mode.type].name}` : `${NUKES[mode.type].name} ×${salvo} · rayon ${NUKES[mode.type].radius} cases`;
  return (
    <div id="modebox" className={why ? 'bad' : ''}>
      {what} — clic gauche pour valider, Maj pour enchaîner, clic droit / Échap pour annuler
      {why ? <div className="mode-why">⛔ {why}</div> : null}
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
          : `Cliquez sur le continent pour choisir votre point de départ — ${sp.secs} s`}
      </div>
      {sp.spawned && !ctl.session ? (
        <button id="btn-start" className="primary" onClick={() => ctl.startPlay()}>
          Commencer maintenant
        </button>
      ) : null}
    </div>
  );
});
