import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAP_TYPES, TPS } from '../../game/constants';
import { fmt } from '../../render/labels';
import { clock } from '../snapshot';
import { SEA, type Moment } from '../history';
import { Crest } from '../TitleScreen';
import type { EndInfo } from '../state';
import type { GameController } from '../controller';
import { useCtl, useUi } from './context';
import { ConquestResult } from './Conquests';
import './end.css';

/** Échantillons du relief et de l'occupation. Les anciennes côtes restent visibles après une inondation. */
function paint(canvas: HTMLCanvasElement, ctl: GameController, frame: Moment) {
  const { w, h, indices } = ctl.history;
  const { map, players, relays, w: worldW, h: worldH } = ctl.game;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const owners = frame.map;
  for (let i = 0; i < owners.length; i++) {
    const j = i * 4;
    const owner = owners[i];
    const elevation = map.elev[indices[i]];
    const left = i % w ? owners[i - 1] : owner;
    const above = i < w ? owner : owners[i - w];
    if (owner === SEA) {
      const coast = left !== SEA || above !== SEA || (i % w !== w - 1 && owners[i + 1] !== SEA)
        || (i + w < owners.length && owners[i + w] !== SEA);
      const depth = Math.max(0, 1 + elevation * 3);
      img.data[j] = coast ? 83 : 6 + depth * 6;
      img.data[j + 1] = coast ? 148 : 28 + depth * 35;
      img.data[j + 2] = coast ? 172 : 53 + depth * 42;
    } else {
      const color = players[owner]?.color;
      const ridge = i < w ? 0 : elevation - map.elev[indices[i - w]];
      const shade = .86 + Math.max(-.25, Math.min(.25, ridge * 1.4));
      const border = owner !== left || owner !== above;
      const edge = border ? 38 : 0;
      img.data[j] = (color?.[0] ?? 100) * shade + edge;
      img.data[j + 1] = (color?.[1] ?? 132) * shade + edge;
      img.data[j + 2] = (color?.[2] ?? 137) * shade + edge;
    }
    img.data[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  for (const [i, tile] of relays.entries()) {
    const x = (tile % worldW + .5) * w / worldW;
    const y = (Math.floor(tile / worldW) + .5) * h / worldH;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#091321';
    ctx.fillRect(-3.6, -3.6, 7.2, 7.2);
    ctx.fillStyle = '#fff2ca';
    ctx.fillRect(-2.8, -2.8, 5.6, 5.6);
    ctx.fillStyle = players[frame.relays[i]]?.cssColor ?? '#222c43';
    ctx.fillRect(-1.9, -1.9, 3.8, 3.8);
    ctx.restore();
  }
}

function Timeline({ frames }: { frames: Moment[] }) {
  const ctl = useCtl();
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = frames.length - 1;
  const [playing, setPlaying] = useState(() => last > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [index, setIndex] = useState(playing ? 0 : last);
  const frame = frames[index];
  useLayoutEffect(() => {
    if (canvas.current) paint(canvas.current, ctl, frame);
  }, [ctl, frame]);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => setIndex(i => Math.min(last, i + 1)), Math.min(300, 10000 / last));
    return () => clearInterval(timer);
  }, [playing, last]);
  useEffect(() => { if (index >= last) setPlaying(false); }, [index, last]);

  const elapsed = clock(Math.floor(frame.tick / TPS));
  return <section className="recap" aria-label="Évolution des territoires">
    <div className="recap-head">
      <span>Évolution des territoires</span>
      <time>{elapsed}</time>
    </div>
    <div className="recap-map">
      <canvas ref={canvas} width={ctl.history.w} height={ctl.history.h}
        aria-label={`Territoires à ${elapsed}, ${frame.nations} nations en jeu`}/>
    </div>
    <div className="recap-data">
      <span>{frame.nations} {frame.nations > 1 ? 'nations' : 'nation'} en jeu</span>
      <span>{frame.tiles.toLocaleString('fr-FR')} cases</span>
      <span>{fmt(frame.troops)} troupes</span>
    </div>
    {last > 0 && <div className="recap-track">
      <button type="button" onClick={() => {
        if (index === last) setIndex(0);
        setPlaying(!playing);
      }}>{playing ? 'Pause' : index === last ? 'Revoir' : 'Lire'}</button>
      <input type="range" min={0} max={last} value={index} aria-label="Parcourir la partie" aria-valuetext={elapsed}
        onChange={e => { setPlaying(false); setIndex(Number(e.target.value)); }}/>
      <button type="button" disabled={index === last} onClick={() => {setPlaying(false); setIndex(last);}}>Fin</button>
    </div>}
  </section>;
}

function Result({ end }: { end: EndInfo }) {
  const ctl = useCtl();
  const dialog = useRef<HTMLDialogElement>(null);
  // En cas d'élimination la simulation continue. Le résumé reste arrêté à la sortie du joueur.
  const summary = useMemo(() => {
    const g = ctl.game;
    const frames = ctl.history.frames.slice();
    return { frames, duration: clock(Math.floor(frames.at(-1)!.tick / TPS)), peak: g.human.peakTiles, conquests: g.human.conquests,
      finished: g.phase === 'ended', map: MAP_TYPES.find(m => m.type === g.opts.mapType)?.name };
  }, [ctl, end]);
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  const nation = ctl.game.human;
  return <dialog id="endscreen" className={end.win ? 'win' : 'lose'} ref={dialog} aria-labelledby="end-title"
    onCancel={e => { e.preventDefault(); ctl.dismissEnd(); }}>
    <div className="result-shell">
      <header>
        <span><Crest color={nation.cssColor}/> {nation.name}</span>
        <span>{summary.map} <b>·</b> {summary.duration}</span>
      </header>
      <div className="result-stage">
        <div className="outcome">
          <div className="result-kicker">{summary.finished ? 'Fin de partie' : 'Nation éliminée'}</div>
          <h1 id="end-title">{end.title}</h1>
          <p id="end-text">{end.text}</p>
          <div className="result-score"><strong>{summary.peak.toLocaleString('fr-FR')}</strong> cases au maximum</div>
          <ConquestResult entries={summary.conquests} />
        </div>
        <Timeline key={summary.duration + end.text} frames={summary.frames}/>
      </div>
      <footer>
        {!ctl.session && <button type="button" id="btn-restart" className="primary" onClick={() => ctl.restart()}>Rejouer</button>}
        <button type="button" id="btn-continue" onClick={() => ctl.dismissEnd()}>
          {summary.finished ? 'Examiner la carte' : 'Continuer à regarder'}
        </button>
        <button type="button" className={ctl.session ? 'primary' : ''} id="btn-end-menu" onClick={() => ctl.quit()}>Menu principal</button>
      </footer>
    </div>
  </dialog>;
}

export const EndScreen = memo(function EndScreen() {
  const end = useUi(s => s.end);
  return end ? <Result end={end}/> : null;
});
