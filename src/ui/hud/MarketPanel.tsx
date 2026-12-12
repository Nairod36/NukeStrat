import { memo } from 'react';
import { MARKET, MARKET_FEE, MARKET_FEE_PORT } from '../../game/constants';
import type { MarketRes } from '../../game/constants';
import { miscIconUrl } from '../../render/icons';
import { Ico } from '../icons';
import type { MarketItem, TradeOption } from '../state';
import { useCtl, useUi } from './context';

const priceStr = (p: number): string => (p < 20 ? p.toFixed(2) : p.toFixed(1));

/** Courbe des cours : la ligne pointillée marque le prix de base. */
const Chart = memo(function Chart({ history, base, price }: { history: number[]; base: number; price: number }) {
  const W = 220;
  const H = 54;
  const pts = history.length ? [...history, price] : [base, price];
  const lo = Math.min(base * 0.55, ...pts);
  const hi = Math.max(base * 1.5, ...pts);
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * W;
  const y = (v: number) => H - 3 - ((v - lo) / (hi - lo)) * (H - 6);
  const line = pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const up = price >= base;
  return (
    <svg className="mk-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Évolution du cours">
      <line x1={0} x2={W} y1={y(base)} y2={y(base)} className="mk-base" />
      <polygon points={`0,${H} ${line} ${W},${H}`} className={'mk-area' + (up ? ' up' : ' down')} />
      <polyline points={line} className={'mk-line' + (up ? ' up' : ' down')} />
      <circle cx={x(pts.length - 1)} cy={y(price)} r={2.6} className={'mk-dot' + (up ? ' up' : ' down')} />
    </svg>
  );
});

function TradeButton({ res, o, sign, onTrade }: { res: MarketRes; o: TradeOption; sign: 1 | -1; onTrade: (res: MarketRes, qty: number) => void }) {
  const label = o.qty > 0 ? `${sign > 0 ? '+' : '−'}${o.qty}` : o.label;
  return (
    <button
      className={'mk-btn ' + (sign > 0 ? 'buy' : 'sell')}
      disabled={!o.ok}
      title={o.ok ? `${sign > 0 ? 'Acheter' : 'Vendre'} ${o.qty} ${MARKET[res].name} : ${sign > 0 ? 'coût' : 'gain'} exact ${o.money} 💰` : o.why}
      onClick={() => onTrade(res, sign * o.qty)}
    >
      <span className="mk-qty">
        {o.label === 'Max' ? 'Max ' : ''}
        {label}
      </span>
      <span className="mk-money">
        {o.qty > 0 ? `${sign > 0 ? '−' : '+'}${o.money} 💰` : '—'}
      </span>
    </button>
  );
}

const Item = memo(function Item({ it, onTrade }: { it: MarketItem; onTrade: (res: MarketRes, qty: number) => void }) {
  const delta = ((it.price - it.base) / it.base) * 100;
  const up = delta >= 0;
  return (
    <section className="mk-item">
      <header>
        <span className="mk-name">{it.res === 'metal' ? '⚙️' : '☢️'} {it.name}</span>
        <span className="mk-price">
          <b>{priceStr(it.price)}</b> 💰
          <span className={'mk-delta ' + (up ? 'up' : 'down')}>
            {up ? '▲' : '▼'} {Math.abs(delta).toFixed(0)} %
          </span>
        </span>
      </header>
      <Chart history={it.history} base={it.base} price={it.price} />
      <div className="mk-meta">
        <span>Base {it.base} 💰</span>
        <span>
          En stock <b>{it.owned}</b>
        </span>
      </div>
      <div className="mk-rows">
        <div className="mk-row">
          <span className="mk-lbl">Acheter</span>
          {it.buy.map((o) => (
            <TradeButton key={o.label} res={it.res} o={o} sign={1} onTrade={onTrade} />
          ))}
        </div>
        <div className="mk-row">
          <span className="mk-lbl">Vendre</span>
          {it.sell.map((o) => (
            <TradeButton key={o.label} res={it.res} o={o} sign={-1} onTrade={onTrade} />
          ))}
        </div>
      </div>
    </section>
  );
});

export const MarketPanel = memo(function MarketPanel() {
  const ctl = useCtl();
  const market = useUi((s) => (s.marketOpen ? s.market : null));
  if (!market) return null;
  return (
    <div id="market" className="panel" role="dialog" aria-label="Marché mondial">
      <div className="mk-head">
        <Ico src={miscIconUrl('market', 22)} size={22} />
        <h3>Marché mondial</h3>
        <span className="mk-credits" title="Vos crédits">
          {market.credits} 💰
        </span>
        <button className="mk-close" title="Fermer (M)" onClick={() => ctl.setMarket(false)}>
          ✕
        </button>
      </div>
      <div className="mk-items">
        {market.items.map((it) => (
          <Item key={it.res} it={it} onTrade={(r, q) => ctl.trade(r, q)} />
        ))}
      </div>
      <div className={'mk-fee' + (market.hasPort ? ' port' : '')}>
        Taxe sur chaque échange : <b>{Math.round(market.fee * 100)} %</b>{' '}
        {market.hasPort
          ? `(réduite par votre port, au lieu de ${Math.round(MARKET_FEE * 100)} %)`
          : `— un port en service la ramène à ${Math.round(MARKET_FEE_PORT * 100)} %`}
        . Les prix annoncés incluent la taxe et le glissement du cours.
      </div>
    </div>
  );
});
