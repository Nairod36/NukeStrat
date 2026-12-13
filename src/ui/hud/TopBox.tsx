import { memo } from 'react';
import { BUILDINGS, NUKES } from '../../game/constants';
import { useCtl, useUi } from './context';

/** Bandeau « Construire / Cible » avec la raison de l'impossibilité sous le curseur. */
export const ModeBox = memo(function ModeBox() {
  const ctl = useCtl();
  const mode = useUi((s) => s.mode);
  const touchAim = useUi((s) => s.touchAim);
  const salvo = useUi((s) => s.actions.salvo);
  const why = useUi((s) => s.modeWhy);
  const seconds = useUi((s) => s.voyageSeconds);
  if (mode.kind === 'none') return null;
  const what = mode.kind === 'fleet' ? (mode.cruiser ? 'Croiseur · choisir une position en mer' : mode.id ? 'Changer de destination' : 'Flotte · choisir une côte')
    : mode.kind === 'build' ? BUILDINGS[mode.type].name + (mode.type === 'amd' ? ' · rayon 24 · plafond 18' : '')
    : `${NUKES[mode.type].name} ×${salvo} · rayon ${NUKES[mode.type].radius} cases`;
  return (
    <div id="modebox" className={why ? 'bad' : ''}>
      {mode.kind === 'nuke' ? <div className={'arc-picker ' + mode.type}>
        <strong>{what}</strong>
        <button type="button" onClick={() => ctl.cycleArc()} aria-label={'Changer la parabole, actuellement ' + mode.arc}>
          <svg width="26" height="16" viewBox="0 0 26 16" aria-hidden="true">
            <path d={'M1 14 Q13 ' + (mode.arc === 'haute' ? -12 : mode.arc === 'basse' ? 5 : -4) + ' 25 14'}
              stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
          {mode.arc} <kbd>U</kbd>
        </button>
      </div> : <><strong>{what}</strong> · clic pour valider · Échap pour annuler</>}
      {(mode.kind === 'nuke' || mode.kind === 'build' && mode.type === 'amd') &&
        <div className="zone-key"><span>● SAM allié</span><span>● SAM adverse</span><span>◌ Recharge</span></div>}
      {mode.kind === 'nuke' && touchAim >= 0 && <div className="confirm-aim">
        <button type="button" onClick={() => ctl.selectNuke(mode.type)}>Annuler</button>
        <button type="button" className="primary" disabled={!!why} onClick={() => ctl.confirmTouchAim()}>Confirmer ×{salvo}</button>
      </div>}
      {seconds !== null && <div className="mode-why">{mode.kind === 'nuke' ? 'Premier impact prévu' : 'Traversée'} · {seconds.toLocaleString('fr-FR')} s</div>}
      {why ? <div className="mode-why">{why}</div> : null}
    </div>
  );
});

export const SpawnBox = memo(function SpawnBox() {
  const ctl = useCtl();
  const sp = useUi((s) => s.spawn);
  if (!sp.active || ctl.tutorial) return null;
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

export const Incoming = memo(function Incoming() {
  const ctl = useCtl();
  const { onMe, threat } = useUi((s) => s.top);
  if (!threat) return null;
  return <div className="incoming" role="alert">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 18v-6a7 7 0 0 1 14 0v6M2 21h20M12 0v3M2 4l3 3m17-3-3 3M9 13v-1a3 3 0 0 1 3-3"/>
    </svg>
    <div><strong>Alerte nucléaire · {threat.seconds} s</strong>
      <span>{threat.source} · {NUKES[threat.type].name}{onMe > 1 ? ' · ' + onMe + ' en approche' : ''}</span></div>
    <button type="button" onClick={() => ctl.renderer.focus(threat.tile, 7)}>Voir la cible</button>
  </div>;
});
