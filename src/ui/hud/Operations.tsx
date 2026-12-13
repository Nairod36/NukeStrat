import { useLayoutEffect, useRef } from 'react';
import type { ResSlice } from '../state';
import { useCtl, useUi } from './context';

type Operation = ResSlice['attacks'][number];
const icons = {
  attack: 'M3 3l3 1 8 8-2 2-8-8zM11 15l4-4m-2 2 3 3M3 15l5-5m2-2 5-5m-5 0h5v5',
  expand: 'M3 15 15 3M5 3h10v10',
  boat: 'M2 9l7-3 7 3-3 6H5zM6 7V3h6v4M9 6v7',
  incoming: 'M9 2 1 16h16zM9 7v4m0 2v.5',
};

function SymbolIcon({ kind }: { kind: Operation['kind'] }) {
  return <svg aria-hidden="true" width="13" height="13" viewBox="0 0 18 18" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={icons[kind]} />
  </svg>;
}
const titles = { attack: 'Attaque', expand: 'Expansion', boat: 'Flotte', incoming: 'Attaque subie' };

function description(op: Operation) {
  return (op.kind === 'expand' ? op.name : titles[op.kind] + ' · ' + op.name) + ' · ' + op.troops + ' troupes' + (op.pace == null ? '' : ' · ' + op.pace.toLocaleString('fr-FR') + ' cases/s');
}

function Counter({ op, compact = false }: { op: Operation; compact?: boolean }) {
  const ctl = useCtl();
  const ratio = useUi((s) => s.ratio);
  const label = `Contrer ${op.name} · ${op.troops} troupes ennemies · jusqu’à ${Math.round(ratio * 100)} % des troupes disponibles`;
  return <button type="button" className="counter" aria-label={label} title={label}
    onClick={() => ctl.order({ kind: 'counter', id: op.id, ratio }, 'Contre-attaque engagée')}>
    {compact && <span><SymbolIcon kind="incoming" />{op.troops}</span>}
    Contrer
  </button>;
}

function Retreat({ op, compact = false }: { op: Operation; compact?: boolean }) {
  const ctl = useCtl();
  if (op.returning) return <small>{op.eta} s</small>;
  const label = (op.kind === 'boat' ? 'Rappel · ' : 'Retraite · ') + description(op);
  return <button type="button" className="retreat" aria-label={label} title={label} onClick={() => ctl.retreat(op.id)}>
    {compact ? '↶' : op.kind === 'boat' ? 'Rappel' : 'Retraite'}
  </button>;
}

export function Operations({ closeDrawer }: { closeDrawer: () => void }) {
  const ctl = useCtl();
  const ops = useUi((s) => s.res.attacks);
  if (!ops.length) return null;
  return <div className="operations" aria-label="Opérations en cours">
    {ops.map((op) => (
      <div className={'operation ' + op.kind} key={op.id}>
        <button className="locate" title={'Centrer · ' + description(op)} onClick={() => { ctl.renderer.focus(op.tile, 9); if (op.kind === 'boat' && !op.returning) ctl.selectFleet(op.id); closeDrawer(); }}>
          <SymbolIcon kind={op.kind} /><span>{op.name}{op.pace != null && <small className="pace">{op.pace.toLocaleString('fr-FR')} cases/s</small>}</span>{op.kind === 'boat' && !op.returning && <small>{op.eta}s</small>}<b>{op.troops}</b>
        </button>
        {op.kind === 'incoming' ? <Counter op={op} /> : <Retreat op={op} />}
      </div>
    ))}
  </div>;
}

/** Le repère reste sur la cible de l'ordre tant que la caméra ne bouge pas. */
export function OperationMarkers() {
  const ctl = useCtl();
  const ops = useUi((s) => s.res.attacks);
  const active = useUi((s) => s.mode.kind === 'none' && s.res.strategy.active);
  const layer = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<number, { x: number; base: number; y: number }>());
  useLayoutEffect(() => {
    for (const id of slots.current.keys()) {
      if (!ops.some((op) => op.id === id)) slots.current.delete(id);
    }
    const root = layer.current;
    if (!root) return;
    let frame: number;
    const place = () => {
      const placed: { x: number; y: number; half: number }[] = [];
      const { left, right, top, bottom } = ctl.renderer.insets;
      const wide = window.innerWidth >= 1100;
      const floor = Math.max(top + 54, window.innerHeight - bottom);
      const boxes = ctl.renderer.markerBoxes;
      boxes.length = 0;
      ops.forEach((op, i) => {
        const marker = root.children[i] as HTMLElement;
        const point = ctl.renderer.tileToScreen(op.markerTile);
        marker.hidden = !point;
        if (!point) return;
        // Conserver les commandes entièrement visibles quand le front longe un panneau.
        const half = op.kind === 'boat' ? 70 : 56;
        const edge = window.innerWidth - right;
        const safe = wide && point.x >= left - 8 && point.x <= edge + 8;
        const x = Math.max((safe ? left : 0) + half,
          Math.min((safe ? edge : window.innerWidth) - half, Math.round(point.x)));
        const base = Math.max(top + 54, Math.min(floor, Math.round(point.y)));
        // Conserver le décalage même si une autre opération se termine durant le clic.
        const previous = slots.current.get(op.id);
        let y = previous?.x === x && previous.base === base ? previous.y : base;
        const step = base < (floor + top + 54) / 2 ? 48 : -48;
        const occupied = () => placed.some(p => Math.abs(p.x - x) < half + p.half && Math.abs(p.y - y) < 48);
        if (y < top + 54 || y > floor) y = base;
        while (occupied()) y += step;
        if (y < top + 54 || y > floor) {
          y = base;
          while (occupied()) y -= step;
        }
        // Sur un très petit écran, la liste des opérations reste disponible.
        if (y < top + 54 || y > floor) { marker.hidden = true; return; }
        placed.push({ x, y, half });
        boxes.push({ x, y: y - 28, w: half * 2, h: 44 });
        slots.current.set(op.id, { x, base, y });
        marker.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      });
      frame = requestAnimationFrame(place);
    };
    place();
    return () => { cancelAnimationFrame(frame); ctl.renderer.markerBoxes.length = 0; };
  }, [ctl, ops, active]);
  if (!active || !ops.length) return null;
  return <div ref={layer} className="operation-markers">
    {ops.map((op) => (
      <div key={op.id} className={'marker ' + op.kind}>
        {op.kind === 'incoming' ? <Counter op={op} compact /> : <>
          <span><SymbolIcon kind={op.kind} /> {op.troops}{op.kind === 'boat' && !op.returning ? ' · ' + op.eta + 's' : ''}</span>
          <Retreat op={op} compact />
        </>}
      </div>
    ))}
  </div>;
}
