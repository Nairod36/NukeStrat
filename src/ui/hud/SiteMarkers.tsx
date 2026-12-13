import { useLayoutEffect, useRef } from 'react';
import { BUILDINGS } from '../../game/constants';
import { BENEFIT } from '../../game/upgrades';
import { useCtl, useUi } from './context';

/** Un fanion par bâtiment du joueur. Les gros boutons apparaissent uniquement en gestion. */
export function SiteMarkers() {
  const ctl = useCtl();
  const sites = useUi(s => s.res.strategy.sites);
  const open = useUi(s => s.manage && s.mode.kind === 'none' && s.res.strategy.active);
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = layer.current;
    if (!root || !sites.length) return;
    let frame: number;
    const project = () => {
      const zoom = ctl.renderer.zoom;
      const used: { x: number; y: number }[] = [];
      const detailed = open && zoom >= 5;
      for (let i = 0; i < sites.length; i++) {
        const el = root.children[i] as HTMLElement;
        const p = ctl.renderer.tileToScreen(sites[i].tile);
        if (!p) { el.hidden = true; continue; }
        const x = Math.round(p.x);
        const y = Math.round(p.y - Math.min(108, Math.max(6, zoom * 2.45)));
        // Un ordre d’expansion peut demeurer sur la première ville. Garder
        // le fanion en place et décaler seulement la commande dans ce cas.
        const lift = detailed ? [0, 34, 68].find(offset => {
          const cy = y - 25 - offset;
          return cy > 14 && !used.some(prev => Math.abs(x - prev.x) < 52 && Math.abs(cy - prev.y) < 32)
            && !ctl.renderer.markerBoxes.some(b => Math.abs(x - b.x) < b.w / 2 + 24 && Math.abs(cy - b.y) < b.h / 2 + 14);
        }) : undefined;
        const big = lift !== undefined;
        if (big) {
          used.push({ x, y: y - 25 - lift });
          el.style.setProperty('--lift', lift + 'px');
        }
        el.hidden = false;
        el.classList.toggle('detail', big);
        el.classList.toggle('far', zoom < 4);
        el.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
      }
      frame = requestAnimationFrame(project);
    };
    project();
    return () => cancelAnimationFrame(frame);
  }, [ctl, sites, open]);
  return <div ref={layer} className="site-markers" style={{ color: ctl.game.human.cssColor }}>
    {sites.map(s => {
      const name = BUILDINGS[s.type].name;
      const label = name + ' · niveau ' + s.level;
      return <div key={s.id} className={s.canUpgrade ? 'site ready' : 'site'}>
        {open && <button type="button" disabled={!s.canUpgrade} aria-label={'Améliorer sur la carte · ' + label}
          title={label + (s.price ? ' · ' + BENEFIT[s.type] + ' · ' + s.price : ' · Maximum')}
          onClick={() => ctl.quickUpgrade(s.tile)}>
          {s.progress !== null ? s.progress + ' %' : s.level + (s.canUpgrade ? ' ↑' : '')}
        </button>}
        <svg width="16" height="13" viewBox="0 0 16 13" aria-hidden="true">
          <path fill="currentColor" stroke="#071322" strokeWidth="2.5" d="M2 2h12L8 11Z"/>
          <path fill="none" stroke="white" strokeWidth="1.25" d="M2 2h12L8 11Z"/>
        </svg>
      </div>;
    })}
  </div>;
}
