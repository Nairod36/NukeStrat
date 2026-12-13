import { memo, useEffect, useState } from 'react';
import { TPS } from '../../game/constants';
import type { Conquest } from '../../game/player';
import { sound } from '../audio';
import { clock } from '../snapshot';
import { useCtl, useUi } from './context';

type Entries = readonly Conquest[];
type Loot = Pick<Conquest, 'credits' | 'metal' | 'uranium'>;

export function totalLoot(entries: Entries): Loot {
  return entries.reduce((sum, entry) => ({
    credits: sum.credits + entry.credits,
    metal: sum.metal + entry.metal,
    uranium: sum.uranium + entry.uranium,
  }), { credits: 0, metal: 0, uranium: 0 });
}

const units = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });

function gain(amount: number) {
  return amount < .01 ? '< 0,01' : '+' + units.format(amount);
}

export function LootAmounts({ loot }: { loot: Loot }) {
  const { credits, metal, uranium } = loot;
  return <div className="loot-amounts">
    {credits > 0 && <span><b>{gain(credits)}</b> {credits === 1 ? 'crédit' : 'crédits'}</span>}
    {metal > 0 && <span><b>{gain(metal)}</b> métal</span>}
    {uranium > 0 && <span><b>{gain(uranium)}</b> uranium</span>}
    {!credits && !metal && !uranium && <span>Aucune ressource récupérée</span>}
  </div>;
}

function Nation({ entry }: { entry: Conquest }) {
  const nation = useCtl().game.players[entry.nation]!;
  return <span className="loot-nation"><i style={{ backgroundColor: nation.cssColor }} /><bdi>{nation.name}</bdi></span>;
}

/** Six secondes réelles, indépendantes de la vitesse du jeu. Les conquêtes rapprochées se cumulent. */
export const ConquestNotice = memo(function ConquestNotice() {
  const entries = useUi(s => s.res.conquests);
  const ended = useUi(s => !!s.end);
  const [seen, setSeen] = useState(entries.length);
  useEffect(() => {
    if (ended || entries.length < seen) {
      setSeen(entries.length);
      return;
    }
    if (seen === entries.length) return;
    const last = entries.at(-1)!;
    if (last.credits || last.metal || last.uranium) sound.play('trade');
    const timer = window.setTimeout(() => setSeen(entries.length), 6000);
    return () => window.clearTimeout(timer);
  }, [entries, seen, ended]);

  if (ended || entries.length <= seen) return null;
  const fresh = entries.slice(seen);
  return <div className="loot-notice" role="status" aria-atomic="true">
    <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      <path d="M5 21V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0M2 21h6"/>
    </svg>
    <div>
      <div className="loot-title">{fresh.length === 1
        ? <><strong>Conquête</strong><Nation entry={fresh[0]}/></>
        : <strong>{fresh.length} nations conquises</strong>}</div>
      <LootAmounts loot={totalLoot(fresh)} />
    </div>
  </div>;
});

export const ConquestLog = memo(function ConquestLog() {
  const entries = useUi(s => s.res.conquests);
  if (!entries.length) return null;
  const total = totalLoot(entries);
  return <details className="loot-log">
    <summary>
      <span>Butin · {entries.length}</span>
      <b>{total.credits ? gain(total.credits) + (total.credits === 1 ? ' crédit' : ' crédits') : 'Détail'}</b>
    </summary>
    <div className="loot-records">
      {entries.length > 1 && <div><strong>Total reçu</strong><LootAmounts loot={total}/></div>}
      {entries.slice().reverse().map(entry => <div key={entry.nation}>
        <div className="loot-title"><Nation entry={entry}/><time>{clock(Math.floor(entry.tick / TPS))}</time></div>
        <LootAmounts loot={entry}/>
      </div>)}
    </div>
  </details>;
});

/** La dernière conquête peut déclencher le bilan avant même la première image de la bannière. */
export function ConquestResult({ entries }: { entries: Entries }) {
  const last = entries.at(-1);
  if (!last) return null;
  return <section className="loot-result" aria-label="Butin des conquêtes">
    <div className="loot-title"><strong>Butin</strong><Nation entry={last}/></div>
    <LootAmounts loot={last}/>
    {entries.length > 1 && <>
      <strong>Total des {entries.length} conquêtes</strong>
      <LootAmounts loot={totalLoot(entries)}/>
    </>}
  </section>;
}
