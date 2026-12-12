import { Fragment, memo, useEffect, useLayoutEffect, useRef } from 'react';
import { Ico } from '../icons';
import type { CtxItem, TileInfo } from '../state';
import { useCtl, useUi } from './context';

const TipRows = ({ rows }: { rows: TileInfo['rows'] }) => (
  <>
    {rows.map((r, i) => (
      <Fragment key={i}>
        <br />
        {r.img ? <Ico src={r.img} size={16} /> : null}
        {r.emo ? `${r.emo} ` : null}
        {r.text}
      </Fragment>
    ))}
  </>
);

/** Description d'une tuile : infobulle et en-tête du menu contextuel. */
const TileBody = memo(function TileBody({ info }: { info: TileInfo }) {
  return (
    <>
      <b style={{ color: info.color }}>{info.title}</b> · {info.terrain}
      <TipRows rows={info.rows} />
      {info.badges.map((b, i) => (
        <Fragment key={i}>
          <br />
          <span className={`badge ${b.kind}`}>{b.text}</span>
        </Fragment>
      ))}
      {info.foot ? (
        <>
          <br />
          {info.foot}
        </>
      ) : null}
    </>
  );
});

/** Infobulle de la tuile survolée ; elle suit la souris sans re-rendre (position posée sur le nœud). */
export const Tooltip = memo(function Tooltip() {
  const ctl = useCtl();
  const tip = useUi((s) => s.tip);
  const ref = useRef<HTMLDivElement>(null);
  const place = () => {
    const el = ref.current;
    if (!el) return;
    el.style.left = Math.max(4, Math.min(ctl.mouse.x + 16, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(4, Math.min(ctl.mouse.y + 16, window.innerHeight - el.offsetHeight - 8)) + 'px';
  };
  useEffect(() => {
    window.addEventListener('mousemove', place);
    return () => window.removeEventListener('mousemove', place);
  });
  useLayoutEffect(place);
  if (!tip) return null;
  return (
    <div id="tooltip" ref={ref}>
      <TileBody info={tip} />
    </div>
  );
});

export const CtxMenu = memo(function CtxMenu() {
  const ctl = useCtl();
  const ctx = useUi((s) => s.ctx);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !ctx) return;
    el.style.left = Math.max(4, Math.min(ctx.x, window.innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(4, Math.min(ctx.y, window.innerHeight - el.offsetHeight - 8)) + 'px';
  }, [ctx]);
  useEffect(() => {
    if (!ctx) return;
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ctl.hideCtx();
    };
    window.addEventListener('mousedown', down);
    return () => window.removeEventListener('mousedown', down);
  }, [ctx, ctl]);
  if (!ctx) return null;
  return (
    <div id="ctxmenu" className="panel" ref={ref} onContextMenu={(e) => e.preventDefault()}>
      <div className="head">
        <TileBody info={ctx.info} />
      </div>
      {ctx.items.map((it: CtxItem, i) =>
        it.sep ? (
          <div className="ctx-sep" key={i} />
        ) : (
          <button
            key={i}
            className={it.danger ? 'danger' : ''}
            disabled={!it.ok}
            title={!it.ok && it.why ? it.why : undefined}
            onClick={() => ctl.runCtx(it)}
          >
            <span className="ctx-label">
              {it.icon.img ? <Ico src={it.icon.img} size={20} /> : <span className="ico-emo">{it.icon.emo}</span>}
              <span>{it.label}</span>
            </span>
            {!it.ok && it.why ? <small className="why">{it.why}</small> : <small>{it.sub}</small>}
          </button>
        ),
      )}
    </div>
  );
});

export const Toasts = memo(function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div id="toast">
      {toasts.map((t) => (
        <div key={t.id} className={'t' + (t.ok ? ' ok' : '')}>
          {t.text}
        </div>
      ))}
    </div>
  );
});

export const LogPanel = memo(function LogPanel() {
  const log = useUi((s) => s.log);
  return (
    <div id="log">
      {log.map((m) => (
        <div key={m.id} className={'msg' + (m.important ? ' important' : '')} style={{ color: m.color, opacity: m.fading ? 0 : undefined }}>
          {m.text}
        </div>
      ))}
    </div>
  );
});

/** Zoom, rotation et vue d'ensemble. La boussole remet le nord en haut. */
export const ZoomBox = memo(function ZoomBox() {
  const ctl = useCtl();
  const wideMap = useUi((s) => s.wideMap);
  return (
    <div id="zoombox" aria-label="Caméra">
      <button id="wide-map" type="button" title="Carte étendue (G)" aria-label="Carte étendue" aria-pressed={wideMap} onClick={() => ctl.toggleMap()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="17" height="17" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16" />
        </svg>
      </button>
      <button type="button" title="Ma nation (Espace)" aria-label="Ma nation" onClick={() => ctl.focusHome()}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="17" height="17" aria-hidden="true">
          <path d="M5 22V3m0 1c6-5 8 4 15-1v11c-8 5-9-5-15 0" />
        </svg>
      </button>
      <button type="button" title="Zoomer (+)" onClick={() => ctl.zoomIn()}>
        +
      </button>
      <button type="button" title="Dézoomer (−)" onClick={() => ctl.zoomOut()}>
        −
      </button>
      <button type="button" title="Vue d'ensemble (F ou 0)" onClick={() => ctl.fit()}>
        ⤢
      </button>
      <button type="button" id="compass" title="Nord en haut (N). Rotation : clic droit + glisser, Alt + glisser, Q / E" onClick={() => ctl.resetNorth()}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.6" />
          <path d="M12 3.5 15 12 12 10.6 9 12Z" fill="#ff6b5e" />
          <path d="M12 20.5 9 12 12 13.4 15 12Z" fill="currentColor" opacity="0.7" />
        </svg>
      </button>
    </div>
  );
});
