import { memo, useEffect, useRef, useState } from 'react';
import { Icon } from './MenuIcon';

export type Page = 'home' | 'multi' | 'models' | 'help' | 'admin' | 'shop';

export function Crest({ color }: { color: string }) {
  return <svg className="crest" viewBox="0 0 64 72" aria-hidden="true">
    <defs>
      <linearGradient id="steel" x2="0" y2="1">
        <stop stopColor="#f4fbff"/><stop offset=".5" stopColor="#7b95b3"/><stop offset="1" stopColor="#e0e9fa"/>
      </linearGradient>
    </defs>
    <path d="M32 2 61 12 58 47 50 58 32 70 14 58 6 47 3 12Z" stroke="#010916" strokeWidth="2" fill="url(#steel)"/>
    <path d="M32 5 58 14 55 46 48 56 32 66 16 56 9 46 6 14Z" fill="#061528"/>
    <path d="M32 8 55 16 53 44 32 55 11 44 9 16Z M14 49 32 59 50 49 46 55 32 63 18 55Z" fill={color}/>
    <path d="M32 8 55 16 53 44 32 55Z" fill="#001434" opacity=".3"/>
    <g fill="#071729">
      <circle cx="32" cy="31" r="15" opacity=".45"/>
      <circle cx="32" cy="31" r="5"/>
    </g>
    <g fill="#f3f8ff">
      <circle cx="32" cy="31" r="3.6"/>
      {[0,120,240].map(a => <path key={a} transform={`rotate(${a} 32 31)`} d="M35 36.2 40.5 45.7A17 17 0 0 1 23.5 45.7L29 36.2A6 6 0 0 0 35 36.2Z"/>)}
    </g>
  </svg>;
}

export function ScreenMode() {
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sync = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  if (!document.fullscreenEnabled) return null;
  const label = full ? 'Quitter le plein écran' : 'Plein écran';
  return <button className="screen-mode" title={label} aria-label={label} aria-pressed={full} onClick={async () => {
    setFailed(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { setFailed(true); }
  }} onBlur={() => setFailed(false)}>
    <Icon name={full ? 'shrink' : 'expand'}/>
    {failed && <span role="alert">Plein écran indisponible</span>}
  </button>;
}

// Lettrage dessiné en deux blocs pour garder les mêmes découpes à toutes les tailles.
const Wordmark = memo(function Wordmark() {
  return <h1 className="wordmark" aria-label="NukeStrat">
    <svg viewBox="0 0 622 113" aria-hidden="true">
      <defs>
        <linearGradient id="ice" x2="0" y2="1">
          <stop stopColor="#fff"/><stop offset=".56" stopColor="#eef4fc"/><stop offset="1" stopColor="#a5bbd2"/>
        </linearGradient>
        <linearGradient id="flare" x2="0" y2="1">
          <stop stopColor="#ffdc71"/><stop offset=".48" stopColor="#ffa72b"/><stop offset="1" stopColor="#f26511"/>
        </linearGradient>
        <path id="nuke" d="M0 100V0H21L43 51V0H63V100H42L20 50V100Z
          M70 0H93V80H108V0H131V88L119 100H82L70 88Z
          M138 0H161V40L181 0H205L179 47L205 100H179L161 60V100H138Z
          M208 0H265V20H231V40H258V59H231V80H265V100H208Z"/>
        <path id="strat" fillRule="evenodd" d="M272 12L284 0H322L334 12V32H311V19H295V38L322 43L334 54V88L322 100H284L272 88V68H295V81H311V61L284 56L272 45Z
          M339 0H403V21H383V100H359V21H339Z
          M408 0H458L470 12V48L459 59L474 100H449L436 62H431V100H408Z M431 19V43H447V19Z
          M476 100L496 0H529L548 100H524L521 81H502L499 100Z M505 62H518L512 23Z
          M538 0H602V21H582V100H558V21H538Z"/>
        <filter id="scuffs" colorInterpolationFilters="sRGB">
          <feTurbulence baseFrequency=".48 .62" numOctaves="3" seed="52"/>
          <feColorMatrix values="0 0 0 0 .04  0 0 0 0 .08  0 0 0 0 .16  8 0 0 0 -5.15"/>
          <feComposite in2="SourceGraphic" operator="in"/>
        </filter>
      </defs>
      <g transform="translate(16 2) skewX(-8)">
        <use href="#nuke" y="5" fill="#41556d"/>
        <use href="#strat" y="5" fill="#883509"/>
        <use href="#nuke" fill="url(#ice)" stroke="#fff" strokeWidth="1.2"/>
        <use href="#strat" fill="url(#flare)" stroke="#ffb747" strokeWidth="1.2"/>
        <g filter="url(#scuffs)" opacity=".68"><use href="#nuke"/><use href="#strat"/></g>
      </g>
    </svg>
  </h1>;
});

export function TitleScreen({ solo, open, rooms, tutorial, shop }: {
  tutorial: () => void;
  solo: () => void; open: (tab: Page) => void; rooms: number;
  /** Boutique ouverte, ou aperçu pour l'équipe. */
  shop: boolean;
}) {
  const actions = useRef<HTMLElement>(null);
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open], .audio-panel')) return;
      const nav = actions.current;
      if (!nav || (document.activeElement !== document.body && !nav.contains(document.activeElement))) return;
      const list = [...nav.querySelectorAll('button')];
      const index = list.findIndex(el => el === document.activeElement);
      if (e.key === 'Enter' && index < 0 && !e.repeat) { e.preventDefault(); list[0].click(); return; }
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const direction = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      list[index < 0 ? 0 : (index + direction + list.length) % list.length].focus();
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, []);
  return <section className="title-screen">
    <Wordmark/>
    <div className="strap">Stratégie en temps réel</div>
    <nav ref={actions} aria-label="Menu principal" className="game-actions">
      <button className="mode solo" onClick={solo}>
        <svg className="symbol" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M6 3 29 16 6 29Z"/></svg>
        Jouer en solo <Icon name="forward" size={25}/>
      </button>
      <button className="mode multi" onClick={() => open('multi')}>
        <svg className="symbol" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
          <circle cx="16" cy="9" r="6"/><path d="M6 28V24C6 14 26 14 26 24V28Z"/>
          <path d="M9 15A4.6 4.6 0 1 1 8 7Q7 11 10 14ZM3.8 26H0V23Q0 17 8 17Q3.5 20 3.8 26ZM23 15A4.6 4.6 0 1 0 24 7Q25 11 22 14ZM28.2 26H32V23Q32 17 24 17Q28.5 20 28.2 26Z"/>
        </svg>
        Multijoueur {rooms > 0 && <span className="live-count" title="Salons publics">{rooms}</span>}
        <Icon name="forward" size={25}/>
      </button>
      <button className="extra learn" onClick={tutorial}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="21" height="21" aria-hidden="true">
          <path d="M3 9 12 4 21 9 12 14Z M6 11v5q6 5 12 0v-5M21 9v8"/>
        </svg>Tutoriel
      </button>
      <button className="extra" onClick={() => open('models')}><Icon name="city" size={23}/>Bâtiments</button>
      <button className="extra" onClick={() => open('help')}><Icon name="book" size={22}/>Guide</button>
      {shop && <button className="extra" onClick={() => open('shop')}><Icon name="bag" size={22}/>Boutique</button>}
    </nav>
  </section>;
}
