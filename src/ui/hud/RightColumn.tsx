import { memo, useEffect, useRef, useState } from 'react';
import { ALLIANCE_SECONDS, TRAITOR_SECONDS } from '../../game/constants';
import { miscIconUrl } from '../../render/icons';
import { Ico } from '../icons';
import type { BoardRow, DiploCard } from '../state';
import { MiniMap } from './MiniMap';
import { useCtl, useUi } from './context';

const Badges = memo(function Badges({ row }: { row: BoardRow }) {
  return (
    <>
      {row.ally ? (
        <span className="badge ally" title={`Votre allié, encore ${row.ally}`}>
          🤝
        </span>
      ) : row.request ? (
        <span className="badge req" title="Vous propose une alliance">
          ✉
        </span>
      ) : null}
      {row.traitor ? (
        <span className="badge traitor" title="Traître : a rompu une alliance">
          💔
        </span>
      ) : null}
    </>
  );
});

const Line = memo(function Line({ row }: { row: BoardRow }) {
  return (
    <tr className={(row.me ? 'me ' : '') + (row.dead ? 'dead' : '')}>
      <td>{row.rank}</td>
      <td>
        <div className="lb-cell">
          <span className="swatch" style={{ background: row.color }} />
          <span className="lb-name">{row.name}</span>
          <Badges row={row} />
        </div>
      </td>
      <td>{row.pct}%</td>
      <td>{row.troops}</td>
    </tr>
  );
});

const Leaderboard = memo(function Leaderboard() {
  const board = useUi((s) => s.board);
  return (
    <div id="leaderboard" className="panel">
      <div className="panel-title">Classement</div>
      <table>
        <tbody>
          {board.map((r) => (
            <Line key={r.id} row={r} />
          ))}
        </tbody>
      </table>
    </div>
  );
});

/** Rupture en deux temps : un clic arme le bouton, le second confirme. */
function BreakButton({ pid }: { pid: number }) {
  const ctl = useCtl();
  const [armed, setArmed] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <button
      className={'no' + (armed ? ' armed' : '')}
      title={`Rompre fait de vous un traître pendant ${Math.round(TRAITOR_SECONDS / 60)} min : les autres nations refuseront vos alliances`}
      onClick={() => {
        if (!armed) {
          setArmed(true);
          timer.current = window.setTimeout(() => setArmed(false), 3000);
          return;
        }
        window.clearTimeout(timer.current);
        setArmed(false);
        ctl.breakAlliance(pid);
      }}
    >
      {armed ? 'Confirmer la trahison ?' : 'Rompre'}
    </button>
  );
}

const Card = memo(function Card({ c }: { c: DiploCard }) {
  const ctl = useCtl();
  const min = Math.round(ALLIANCE_SECONDS / 60);
  return (
    <div className={`diplo-card ${c.kind}${c.soon ? ' soon' : ''}`}>
      <div className="diplo-who">
        <span className="swatch" style={{ background: c.color }} />
        <b>{c.name}</b>
        <span className="diplo-timer">{c.timer}</span>
      </div>
      <div className="diplo-sub">{c.sub}</div>
      <div className="diplo-bar">
        <div style={{ width: `${c.pct}%` }} />
      </div>
      <div className="diplo-btns">
        {c.kind === 'req' ? (
          <>
            <button className="ok" title={`Alliance de ${min} min : ni attaque ni bombe entre vous`} onClick={() => ctl.respondAlliance(c.pid, true)}>
              Accepter
            </button>
            <button className="no" onClick={() => ctl.respondAlliance(c.pid, false)}>
              Refuser
            </button>
          </>
        ) : null}
        {c.kind === 'ally' ? (
          <>
            {c.renew === 'pending' ? (
              <button className="ok" disabled>
                Prolongation demandée…
              </button>
            ) : c.renew === 'can' ? (
              <button className="ok" title={`Propose ${min} min de plus`} onClick={() => ctl.renewAlliance(c.pid)}>
                Prolonger
              </button>
            ) : null}
            <BreakButton pid={c.pid} />
          </>
        ) : null}
      </div>
    </div>
  );
});

const Diplomacy = memo(function Diplomacy() {
  const cards = useUi((s) => s.diplo);
  if (!cards.length) return null;
  return (
    <div id="diplo" className="panel">
      <div className="diplo-title">
        <Ico src={miscIconUrl('alliance', 18)} size={18} />
        <span>Diplomatie</span>
      </div>
      {cards.map((c) => (
        <Card key={c.key} c={c} />
      ))}
    </div>
  );
});

export const RightColumn = memo(function RightColumn() {
  return (
    <div id="rightcol">
      <Leaderboard />
      <Diplomacy />
      <MiniMap />
    </div>
  );
});
