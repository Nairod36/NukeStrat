import { memo, useEffect, useRef } from 'react';
import { useCtl, useUi } from './context';

/** Carte orientée au nord. Le cadre blanc suit aussi la rotation de la vue principale. */
export const MiniMap = memo(function MiniMap() {
  const { game: g, renderer } = useCtl();
  const spawning = useUi(s => s.spawn.active);
  const canvas = useRef<HTMLCanvasElement>(null);
  const W = 384, H = Math.round(W * g.h / g.w);
  useEffect(() => {
    const node = canvas.current!;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const pixels = ctx.createImageData(W, H);
    const scale = W / g.w;
    const draw = () => {
      if (document.hidden || g.phase !== 'play' || !node.clientWidth) return;
      const area = renderer.viewport();
      for (let y = 0; y < H; y++) {
        const row = Math.min(g.h - 1, Math.floor(y / scale)) * g.w;
        for (let x = 0; x < W; x++) {
          const i = row + Math.floor(x / scale), j = (y * W + x) * 4;
          const owner = g.players[g.owner[i]];
          const z = g.map.elev[i];
          const shade = z > 0 ? 116 + 65 * z : 0;
          const sea = g.map.coast[i] === 2 ? 48 : Math.max(0, 27 + z * 130);
          pixels.data[j] = owner ? owner.color[0] : z > 0 ? shade * 0.82 : 7;
          pixels.data[j + 1] = owner ? owner.color[1] : z > 0 ? shade : 32 + sea;
          pixels.data[j + 2] = owner ? owner.color[2] : z > 0 ? shade * 0.94 : 50 + sea;
          pixels.data[j + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
      ctx.beginPath();
      for (const p of area) ctx.lineTo(p.x * scale, p.z * scale);
      ctx.closePath();
      ctx.fillStyle = '#d7efff19';
      ctx.fill();
      ctx.strokeStyle = '#031727b3';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffffed';
      ctx.stroke();
      const storm = g.storm;
      if (storm) {
        ctx.beginPath();
        ctx.arc((storm.x + .5) * scale, (storm.y + .5) * scale, storm.radius * scale, 0, Math.PI * 2);
        ctx.fillStyle = '#aadfff42';
        ctx.fill();
        ctx.strokeStyle = '#adeaff';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const t of g.relays) {
        const x = t % g.w * scale, y = Math.floor(t / g.w) * scale;
        ctx.fillStyle = '#192c39';
        ctx.fillRect(x - 4, y - 4, 8, 8);
        ctx.fillStyle = '#ffde8d';
        ctx.fillRect(x - 2, y - 2, 4, 4);
      }
      for (const m of g.missiles) {
        if (m.target !== g.human.id || m.owner === g.human.id) continue;
        ctx.beginPath();
        ctx.arc(m.tx * scale, m.ty * scale, 9 + Math.sin(g.tick * 0.5) * 2, 0, Math.PI * 2);
        ctx.strokeStyle = '#ff7747';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    };
    draw();
    const timer = window.setInterval(draw, 180);
    return () => clearInterval(timer);
  }, [g, renderer, H]);
  return <section id="mini-map" className="panel mini-map" style={{ visibility: spawning ? 'hidden' : 'visible' }}>
    <div className="mini-head"><span>Monde</span><button type="button" onClick={() => renderer.fit()}>Vue globale · F</button></div>
    <canvas width={W} height={H} ref={canvas} title="Cliquer pour déplacer la vue" aria-label="Mini-carte des territoires" onClick={e => {
      const r = e.currentTarget.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) * g.w / r.width);
      const y = Math.floor((e.clientY - r.top) * g.h / r.height);
      if (x >= 0 && x < g.w && y >= 0 && y < g.h) renderer.focus(y * g.w + x);
    }} />
  </section>;
});
