import { fmt } from '../../render/labels';
import { Operations } from './Operations';
import { ConquestLog } from './Conquests';
import { Strategy } from './Strategy';
import { memo, useState } from 'react';
import { useUi } from './context';
import type { ResSlice } from '../state';

const Row = memo(function Row({ label, value, extra }: { label: string; value: string; extra?: string }) {
  return (
    <div className="res-row">
      <span className="lbl">{label}</span>
      <span>
        <b>{value}</b> {extra ? <span className="inc">{extra}</span> : null}
      </span>
    </div>
  );
});

const IncomeLine = ({ icon, label, value, note }: { icon: string; label: string; value: number; note?: string }) => (
  <div className={'inc-line' + (value > 0 ? '' : ' zero')}>
    <span>
      {icon} {label}
      {note ? <small>{note}</small> : null}
    </span>
    <b>+{value.toFixed(1)}/s</b>
  </div>
);

/** Ventilation des crédits par seconde : au survol de la ligne, ou épinglée par un clic. */
const IncomeBreakdown = memo(function IncomeBreakdown({ inc, pinned }: { inc: ResSlice['income']; pinned: boolean }) {
  return (
    <div className={'income-pop panel' + (pinned ? ' pinned' : '')} role="tooltip">
      <div className="income-title">Revenus de crédits</div>
      <IncomeLine icon="🗺️" label="Territoire" value={inc.territory} />
      <IncomeLine icon="🌲" label="Forêts" value={inc.forests} />
      <IncomeLine icon="🏙️" label="Villes" value={inc.cities} />
      <IncomeLine icon="🛢️" label="Pétrole" value={inc.oil} note={inc.wells ? ` ${inc.wells} puits` : ' aucun puits'} />
      <IncomeLine icon="⚓" label="Commerce" value={inc.trade} note={inc.ports ? ` ${inc.ports} port${inc.ports > 1 ? 's' : ''}` : ' aucun port'} />
      <div className="inc-line total">
        <span>Total</span>
        <b>+{inc.total.toFixed(1)}/s</b>
      </div>
      <div className="inc-foot">🚢 {inc.cargos} cargo{inc.cargos > 1 ? 's' : ''} en mer</div>
    </div>
  );
});

function Credits() {
  const credits = useUi((s) => s.res.credits);
  const inc = useUi((s) => s.res.incCredits);
  const income = useUi((s) => s.res.income);
  const [pinned, setPinned] = useState(false);
  return (
    <div
      className={'res-credits' + (pinned ? ' pinned' : '')}
      onClick={() => setPinned((p) => !p)}
      title="Détail des revenus (survol ou clic)"
    >
      <Row label="Crédits" value={credits} extra={`+${inc}/s ⓘ`} />
      <IncomeBreakdown inc={income} pinned={pinned} />
    </div>
  );
}

function Troops() {
  const r = useUi((s) => s.res);
  return (
    <>
      <div className="res-row">
        <span className="lbl">Effectif</span>
        <span>
          <b>{r.troops}</b> / {r.maxTroops} <span className="inc">+{r.regen}/s</span>
        </span>
      </div>
      <div className="bar">
        <div style={{ width: `${r.troopsPct}%` }} />
      </div>
      <div className="force-split">
        <span>Disponibles <b>{fmt(r.available)}</b></span>
        <span>Engagées <b>{r.deployed}</b></span>
      </div>
    </>
  );
}

function Stocks() {
  const metal = useUi((s) => s.res.metal);
  const incMetal = useUi((s) => s.res.incMetal);
  const uranium = useUi((s) => s.res.uranium);
  const incUranium = useUi((s) => s.res.incUranium);
  return (
    <>
      <Row label="Métal" value={metal} extra={`+${incMetal}/s`} />
      <Row label="Uranium" value={uranium} extra={`+${incUranium}/s`} />
    </>
  );
}

function Territory() {
  const land = useUi((s) => s.res.land);
  const nations = useUi((s) => s.res.nations);
  const shelter = useUi((s) => s.res.shelter);
  const growth = useUi((s) => s.res.growth);
  return (
    <>
      <Row label="Territoire" value={`${land} %`} />
      <Row label="Nations restantes" value={String(nations)} />
      <div className="res-row">
        <span className="lbl">Abri</span>
        <span>
          {shelter} % · croissance {growth} %
        </span>
      </div>
    </>
  );
}

export const ResourcePanel = memo(function ResourcePanel({ closeDrawer }: { closeDrawer: () => void }) {
  return (
    <div id="res" className="panel">
      <div className="panel-title">Votre nation</div>
      <Troops />
      <Operations closeDrawer={closeDrawer} />
      <Credits />
      <Stocks />
      <ConquestLog />
      <Territory />
      <Strategy closeDrawer={closeDrawer} />
    </div>
  );
});
