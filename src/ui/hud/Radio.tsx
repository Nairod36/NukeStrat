import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TPS } from '../../game/constants';
import { RADIO_LIMIT, radioText } from '../../radio';
import type { MatchRadio, RadioLine } from '../matchRadio';
import { Icon } from '../MenuIcon';
import { clock } from '../snapshot';
import { deepEqual, useSelector } from '../store';
import { useCtl, useUi } from './context';
import './radio.css';

const replies = [
  ['À l’aide !', 'M12 3 2 21h20L12 3ZM12 10v4m0 3v.1'],
  ['J’arrive', 'M3 4 21 12 3 20l3-8zM6 12h9'],
  ['Trêve ?', 'M5 22V4c6-6 9 5 16-1v11c-7 6-10-5-16 1'],
  ['Reçu', 'M4 12l5 5L20 6'],
  ['Merci', 'M12 21 3 12C-2 5 7-1 12 6c5-7 14-1 9 6z'],
  ['Bien joué', 'M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 5 7m11-7h4q0 7-5 7m-5 2v6m-5 1h10'],
];

function Signal({ tile, color }: { tile: number; color: string }) {
  const ctl = useCtl();
  const marker = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = marker.current!;
    let frame: number;
    const place = () => {
      const pos = ctl.renderer.tileToScreen(tile);
      el.hidden = !pos;
      if (pos) el.style.transform = 'translate(' + pos.x + 'px,' + pos.y + 'px) translate(-50%,-50%)';
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [ctl, tile]);
  return <div className="radio-signal" ref={marker} style={{ color }} aria-hidden="true"/>;
}

function channel(line: RadioLine, me: number) {
  return line.to === 'all' ? 'Tous' : line.to === 'allies' ? 'Alliés' : line.from === me ? 'À' : 'Privé';
}

export function Radio({ radio }: { radio: MatchRadio }) {
  const ctl = useCtl();
  const g = ctl.game;
  const me = g.human.id;
  const state = useSelector(radio, s => s);
  const { mode, draft, to, tile, history, unread, pending, quiet } = state;
  const open = mode === 'open';
  const connected = useUi(s => !s.connection && !s.end && g.human.alive && g.phase !== 'ended');
  const contacts = useUi(() => open ? radio.ids.filter(id => radio.contact(id)).map(id => ({
    id, name: g.player(id)!.name, ally: g.areAllied(me, id),
  })) : [], deepEqual);
  const available = contacts.some(p => to === 'all' || (to === 'allies' ? p.ally : p.id === to));
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<RadioLine>();
  const [signal, setSignal] = useState<RadioLine>();
  const latest = history.at(-1);
  const pos = (t: number) => (t % g.w + 1) + ' · ' + (Math.floor(t / g.w) + 1);
  const name = (line: RadioLine) => {
    const who = g.player(line.from === me && typeof line.to === 'number' ? line.to : line.from)!;
    return <b style={{ color: who.cssColor }}><bdi>{who.id === me ? 'Vous' : who.name}</bdi></b>;
  };

  useEffect(() => {
    if (!latest || (radio.get().quiet && latest.from !== me)) return;
    if (radio.get().mode === 'closed') setPreview(latest);
    if (latest.tile !== undefined) setSignal(latest);
  }, [latest, me, radio]);

  useEffect(() => {
    if (!preview) return;
    const timer = window.setTimeout(() => setPreview(undefined), 4500);
    return () => clearTimeout(timer);
  }, [preview]);
  useEffect(() => {
    if (!signal) return;
    const timer = window.setTimeout(() => setSignal(undefined), 7000);
    return () => clearTimeout(timer);
  }, [signal]);

  useLayoutEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, latest]);
  useLayoutEffect(() => {
    if (mode === 'closed') return;
    setPreview(undefined);
    const outside = (e: PointerEvent) => {
      const target = e.target;
      // Le contrôleur consomme lui-même le premier clic sur la carte.
      if (target instanceof Element && !target.closest('#game, .radio-toggle, .radio-panel, .radio-pick')) radio.close();
    };
    const bar = document.getElementById('bottombar');
    const info = document.getElementById('topcenter');
    const position = () => {
      if (!panel.current || !trigger.current) return;
      const belowButton = Math.round(trigger.current.getBoundingClientRect().bottom + 10);
      const height = window.visualViewport?.height ?? window.innerHeight;
      const barTop = bar?.getBoundingClientRect().top;
      const bottom = barTop && barTop > belowButton + 155 ? Math.min(barTop, height) : height;
      // Garder le compte à rebours et les objectifs lisibles quand la hauteur le permet.
      const belowInfo = info && Math.round(info.getBoundingClientRect().bottom + 6);
      const top = belowInfo && bottom - belowInfo >= 360 ? belowInfo : belowButton;
      panel.current.style.top = top + 'px';
      panel.current.style.maxHeight = Math.max(100, bottom - top - 8) + 'px';
    };
    position();
    const observer = new ResizeObserver(position);
    if (bar) observer.observe(bar);
    if (info) observer.observe(info);
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', position);
    window.visualViewport?.addEventListener('resize', position);
    return () => {
      observer.disconnect();
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('resize', position);
    };
  }, [mode, radio]);

  const locate = (line: RadioLine) => {
    if (line.tile === undefined) return;
    ctl.renderer.focus(line.tile, 7);
    setSignal({ ...line });
    setPreview(undefined);
    radio.set({ unread: 0 });
    radio.close();
  };
  const toggle = () => {
    if (mode !== 'closed') return radio.close();
    ctl.hideCtx();
    radio.open();
  };
  const mute = quiet ? 'Réactiver les notifications radio' : 'Couper les notifications radio';
  const hud = document.getElementById('hud')!;
  return <>
    <button type="button" ref={trigger} className="radio-toggle" title="Radio de la partie (R)" disabled={!connected}
      aria-label={'Radio de la partie' + (unread ? ', ' + unread + ' non lus' : '')} aria-expanded={open} onClick={toggle}>
      <Icon name="radio" size={17}/> Radio{unread > 0 && <b>{unread > 9 ? '9+' : unread}</b>}
    </button>
    {connected && open && createPortal(
      <section className="radio-panel panel" ref={panel} aria-label="Radio de la partie">
        <header>
          <Icon name={to === 'all' ? 'globe' : to === 'allies' ? 'users' : 'lock'} size={17}/>
          <select aria-label="Destinataire" value={to} disabled={!!pending} onChange={e => {
            const v = e.currentTarget.value;
            radio.set({ to: v === 'all' || v === 'allies' ? v : Number(v), error: '' });
          }}>
            <option value="all">Tous les joueurs</option>
            <option value="allies" disabled={!contacts.some(p => p.ally)}>Alliés</option>
            {contacts.map(p => <option key={p.id} value={p.id}>Privé · {p.name}</option>)}
            {typeof to === 'number' && !available && <option value={to} disabled>Privé · indisponible</option>}
          </select>
          <button title={mute} aria-label={mute} aria-pressed={quiet} onClick={() => {
            radio.set({ quiet: !quiet, unread: 0 });
            setSignal(undefined);
          }}><Icon name={quiet ? 'silent' : 'bell'} size={17}/></button>
          <button aria-label="Fermer la radio" title="Fermer (Échap)" onClick={() => radio.close()}><Icon name="close" size={17}/></button>
        </header>
        <div className="radio-log" role="log" aria-label="Transmissions" ref={log}>
          {!history.length && <p>Choisissez une réponse rapide ou écrivez un message.</p>}
          {history.map(line => (
            <div className="radio-line" key={line.id}>
              <small>{clock(Math.floor(line.tick / TPS))}</small>
              <span className="radio-channel">{channel(line, me)}</span>
              {name(line)}
              <bdi>{line.text}</bdi>
              {line.tile !== undefined && <button title="Voir sur la carte" onClick={() => locate(line)}>
                <Icon name="pin" size={13}/>{pos(line.tile)}
              </button>}
            </div>
          ))}
        </div>
        <div className="radio-quick">
          {replies.map(([text, path]) => <button key={text} disabled={!!pending || !available} onClick={() => radio.send(text)}>
            <svg viewBox="0 0 24 24" aria-hidden="true" width="15" height="15" fill="none" stroke="currentColor"
              strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path}/></svg>{text}
          </button>)}
        </div>
        <form onSubmit={e => { e.preventDefault(); if (available) radio.send(); }}>
          {tile !== undefined ? <button type="button" className="radio-tile" title="Retirer le repère" aria-label="Retirer le repère"
            disabled={!!pending} onClick={() => radio.set({ tile: undefined })}>
            <Icon name="pin" size={15}/>{pos(tile)}<Icon name="close" size={13}/>
          </button> : <button type="button" title="Placer un repère sur la carte" aria-label="Placer un repère" disabled={!!pending || !available}
            onClick={() => radio.set({ mode: 'pick', error: '' })}><Icon name="pin"/></button>}
          <input type="text" aria-label="Message radio" autoComplete="off" enterKeyHint="send" maxLength={RADIO_LIMIT}
            placeholder={tile !== undefined ? 'Rendez-vous ici' : 'Votre message…'} value={draft} readOnly={!!pending}
            onChange={e => radio.set({ draft: e.currentTarget.value, error: '' })}/>
          <button type="submit" className="primary" aria-label="Envoyer" disabled={!available || !!pending || (!radioText(draft) && tile === undefined)}>
            <Icon name="arrow"/>
          </button>
        </form>
        {(!available || state.error) && <small role="status">{state.error || 'Aucun joueur disponible sur ce canal.'}</small>}
      </section>, hud)}
    {connected && mode === 'pick' && createPortal(
      <div className="radio-pick panel"><Icon name="pin" size={16}/>Choisissez un point sur la carte
        <button onClick={() => radio.open()}>Annuler</button>
      </div>, hud)}
    {connected && preview && mode === 'closed' && createPortal(
      <button className="radio-preview panel" aria-live="polite" onClick={() => {
        if (preview.tile !== undefined) return locate(preview);
        radio.open(typeof preview.to === 'number' && preview.from !== me ? preview.from : preview.to);
      }}>
        <Icon name={preview.tile !== undefined ? 'pin' : 'radio'} size={16}/>
        <small>{channel(preview, me)}</small>
        {name(preview)}
        <bdi>{preview.text}</bdi>
      </button>, document.getElementById('topcenter')!)}
    {connected && signal?.tile !== undefined && createPortal(
      <Signal tile={signal.tile} color={g.player(signal.from)!.cssColor}/>, hud)}
  </>;
}
