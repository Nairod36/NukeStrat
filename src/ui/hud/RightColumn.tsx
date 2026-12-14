import { memo, useEffect, useRef, useState } from 'react';
import { AID_COOLDOWN_SECONDS, AID_SHARE, ALLIANCE_SECONDS, TRAITOR_SECONDS } from '../../game/constants';
import type { AidKind } from '../../game/constants';
import { fmt } from '../../render/renderer';
import { miscIconUrl } from '../../render/icons';
import { Ico } from '../icons';
import type { BoardRow, DiploCard } from '../state';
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

type DrawerProps = { closeDrawer: () => void };

const Line = memo(function Line({ row, closeDrawer }: DrawerProps & { row: BoardRow }) {
  const ctl = useCtl();
  return <button type="button" className={'lb-row' + (row.me ? ' me' : '') + (row.dead ? ' dead' : '')}
    disabled={row.dead || !row.placed}
    title={row.dead ? 'Nation éliminée' : !row.placed ? 'En attente du placement' : 'Centrer sur ' + row.name}
    onClick={() => { ctl.focusNation(row.id); closeDrawer(); }}>
    <span>{row.rank}</span>
    <span className="lb-cell">
      <span className="swatch" style={{ background: row.color }} />
      <span className="lb-name">{row.name}</span>
      <Badges row={row} />
    </span>
    <span>{row.pct}%</span><span>{row.troops}</span>
  </button>;
});

const Leaderboard = memo(function Leaderboard({ closeDrawer }: DrawerProps) {
  const board = useUi((s) => s.board);
  const me = board.find(r => r.me);
  const ctl = useCtl();
  return <div id="leaderboard" className="panel">
    <div className="panel-title">Classement
      <button type="button" disabled={!me?.placed || me.dead} title="Recentrer sur ma nation (Espace)"
        onClick={() => { ctl.focusHome(); closeDrawer(); }}>Moi · #{me?.rank}</button>
    </div>
    <div className="lb-list">
      {board.map(r => <Line key={r.id} row={r} closeDrawer={closeDrawer} />)}
    </div>
  </div>;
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

const AID_LABEL: Record<AidKind, string> = { troops: 'troupes', credits: 'crédits', metal: 'métal' };

/** Envoi d'une part de ses troupes ou de ses ressources à un allié, limité à un envoi par minute. */
function AidButtons({ c }: { c: DiploCard }) {
  const ctl = useCtl();
  const aid = c.aid;
  if (!aid) return null;
  const share = Math.round(AID_SHARE * 100);
  return (
    <div className="diplo-aid">
      <span>{aid.wait ? `Aide · prochain envoi dans ${aid.wait} s` : `Aide · ${share} % de votre stock, un envoi par ${AID_COOLDOWN_SECONDS} s`}</span>
      <div className="diplo-btns">
        {(['troops', 'credits', 'metal'] as const).map((k) => (
          <button key={k} className="ok" disabled={aid.wait > 0 || aid[k] < 1}
            title={k === 'troops' && aid.full ? `L'armée de ${c.name} est au complet` :
              `Envoyer ${fmt(aid[k])} ${AID_LABEL[k]} à ${c.name}`}
            onClick={() => ctl.aidAlly(c.pid, k)}>
            {fmt(aid[k])} {AID_LABEL[k]}
          </button>
        ))}
      </div>
    </div>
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
      {c.kind === 'ally' ? <AidButtons c={c} /> : null}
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

export const RightColumn = memo(function RightColumn({ closeDrawer }: DrawerProps) {
  return (
    <div id="rightcol">
      <Leaderboard closeDrawer={closeDrawer} />
      <Diplomacy />
    </div>
  );
});
