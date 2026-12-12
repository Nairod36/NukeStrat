import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Difficulty, MapType } from '../game/constants';
import { MAP_SIZES, MAP_SIZE_KEYS, MAP_TYPES, PLAYER_COLORS, SPAWN_MIN_LANDMASS } from '../game/constants';
import type { GameOptions } from '../game/game';
import { generateMap } from '../game/map';
import { renderMapPreview } from '../render/preview';
import { HelpBody } from './help';
import {
  MAX_BOTS, MIN_BOTS, NAME_KEY, SETTINGS_KEY, clampBots, loadSettings, parseSeed, randomSeed, savedName, sizeDims, store,
} from './options';
import type { SizeKey } from './options';

const DIFF: [Difficulty, string][] = [['easy', 'Facile'], ['normal', 'Normal'], ['hard', 'Difficile']];
const DIFF_NAMES: Record<Difficulty, string> = { easy: 'facile', normal: 'normal', hard: 'difficile' };
const css = (c: [number, number, number]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

function Seg<T extends string>({ id, label, items, value, onPick, title }: {
  id: string; label: string; items: [T, string, string?][]; value: T; onPick: (v: T) => void; title?: string;
}) {
  return (
    <div id={id} className="seg" role="radiogroup" aria-label={label} title={title}>
      {items.map(([v, text, tip]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} title={tip} onClick={() => onPick(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Aperçu et fond du menu : régénérés (avec un petit délai) quand la carte change. */
function useMapPreview(size: SizeKey, mapType: MapType, seed: number, delay: number) {
  const preview = useRef<HTMLCanvasElement>(null);
  const bg = useRef<HTMLCanvasElement>(null);
  const [stats, setStats] = useState('');
  useEffect(() => {
    const t = window.setTimeout(() => {
      const { width, height } = sizeDims(size);
      const map = generateMap(width, height, seed, mapType);
      if (preview.current) renderMapPreview(preview.current, map);
      if (bg.current) renderMapPreview(bg.current, map);
      const land = Math.round((map.landTiles / (width * height)) * 100);
      const big = map.landmassSize.filter((n) => n >= SPAWN_MIN_LANDMASS).length;
      const small = map.landmassSize.filter((n) => n > 0 && n < SPAWN_MIN_LANDMASS).length;
      const masses = big <= 1 && mapType === 'continents' ? '' : ` · ${big} ${big > 1 ? 'terres habitables' : 'terre habitable'}${small ? ` · ${small} îlot${small > 1 ? 's' : ''}` : ''}`;
      setStats(`${width} × ${height} · ${land} % de terres${masses}`);
    }, delay);
    return () => window.clearTimeout(t);
  }, [size, mapType, seed, delay]);
  return { preview, bg, stats };
}

export const Menu = memo(function Menu({ onStart }: { onStart: (o: GameOptions) => void }) {
  const [st, setSt] = useState(loadSettings);
  const [name, setName] = useState(() => savedName() || "République d'Atome");
  const [seed, setSeed] = useState(randomSeed);
  const [seedText, setSeedText] = useState(() => String(seed));
  const [delay, setDelay] = useState(0);
  const [tab, setTab] = useState<'new' | 'help'>('new');

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const { preview, bg, stats } = useMapPreview(st.size, st.mapType, seed, delay);

  const patch = useCallback((p: Partial<typeof st>) => {
    setDelay(0);
    setSt((s) => {
      const n = { ...s, ...p };
      n.bots = clampBots(n.bots, n.size);
      store(SETTINGS_KEY, JSON.stringify(n));
      return n;
    });
  }, []);

  const play = () => {
    const playerName = name.trim() || 'Vous';
    store(NAME_KEY, playerName);
    onStart({ ...sizeDims(st.size), seed, bots: clampBots(st.bots, st.size), difficulty: st.difficulty, playerName, mapType: st.mapType, colorIndex: st.colorIndex });
  };

  const maxBots = MAX_BOTS[st.size];
  const bots = Math.min(st.bots, maxBots);
  const mapDesc = MAP_TYPES.find((m) => m.type === st.mapType)?.desc ?? '';

  return (
    <div
      id="menu"
      className="overlay"
      style={{ ['--me' as string]: css(PLAYER_COLORS[st.colorIndex]!) }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && play()}
    >
      <canvas id="menu-bg" ref={bg} width={960} height={600} aria-hidden="true" />
      <div className="menu-veil" aria-hidden="true" />
      <div className="panel menu-shell">
        <header className="menu-head">
          <svg className="logo" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r="30" className="logo-disc" />
            <g className="logo-sign">
              <circle cx="32" cy="32" r="5.2" />
              <path id="logo-blade" d="M36.5 39.79 L44.5 53.65 A25 25 0 0 1 19.5 53.65 L27.5 39.79 A9 9 0 0 0 36.5 39.79 Z" />
              <use href="#logo-blade" transform="rotate(120 32 32)" />
              <use href="#logo-blade" transform="rotate(240 32 32)" />
            </g>
          </svg>
          <div className="menu-title">
            <h1>NUKE<span>STRAT</span></h1>
            <p className="tagline">Conquête, alliances, commerce et guerre atomique. Le dernier debout gagne.</p>
          </div>
          <nav className="tabs" id="menu-tabs">
            <button type="button" className={tab === 'new' ? 'on' : ''} onClick={() => setTab('new')}>Nouvelle partie</button>
            <button type="button" className={tab === 'help' ? 'on' : ''} onClick={() => setTab('help')}>Comment jouer</button>
          </nav>
        </header>

        <section id="tab-new" className={'tab' + (tab === 'new' ? '' : ' hidden')}>
          <div className="menu-cols">
            <div className="menu-col">
              <div className="field">
                <label htmlFor="opt-name">Votre nation</label>
                <input id="opt-name" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" spellCheck={false} />
              </div>
              <div className="field">
                <span className="lbl">Couleur</span>
                <div id="opt-color" className="swatches" role="radiogroup" aria-label="Couleur de la nation">
                  {PLAYER_COLORS.map((c, i) => (
                    <button
                      key={i}
                      type="button"
                      role="radio"
                      aria-checked={i === st.colorIndex}
                      aria-label={`Couleur ${i + 1}`}
                      className={'swatch-btn' + (i === st.colorIndex ? ' on' : '')}
                      style={{ ['--c' as string]: css(c) }}
                      onClick={() => patch({ colorIndex: i })}
                    />
                  ))}
                </div>
              </div>
              <div className="field">
                <label htmlFor="opt-bots">Adversaires <b id="opt-bots-val">{bots}</b></label>
                <input id="opt-bots" type="range" min={MIN_BOTS} max={maxBots} value={bots} onChange={(e) => patch({ bots: Number(e.target.value) })} />
              </div>
              <div className="field">
                <span className="lbl">Difficulté</span>
                <Seg id="opt-diff" label="Difficulté" items={DIFF} value={st.difficulty} onPick={(v) => patch({ difficulty: v })} />
              </div>
              <div className="field">
                <span className="lbl">Taille de la carte</span>
                <Seg
                  id="opt-size"
                  label="Taille de la carte"
                  items={MAP_SIZE_KEYS.map((k) => [k, MAP_SIZES[k].name, `${MAP_SIZES[k].w} × ${MAP_SIZES[k].h} — ${MAP_SIZES[k].desc}`])}
                  value={st.size}
                  onPick={(v) => patch({ size: v })}
                />
                <p className="size-desc muted">{MAP_SIZES[st.size].desc}</p>
              </div>
              <p className="menu-tip">
                <b>Nouveau</b> — construisez un <b>puits de pétrole</b> et un <b>port</b> pour le commerce, achetez et vendez sur le <b>marché mondial</b> (M),
                et faites pivoter la caméra avec le <b>clic droit</b>.
              </p>
            </div>

            <div className="menu-col">
              <div className="field">
                <span className="lbl">Carte</span>
                <div id="opt-map" className="mapcards" role="radiogroup" aria-label="Type de carte">
                  {MAP_TYPES.map((m) => (
                    <button
                      key={m.type}
                      type="button"
                      role="radio"
                      aria-checked={m.type === st.mapType}
                      className={'mapcard' + (m.type === st.mapType ? ' on' : '')}
                      data-v={m.type}
                      onClick={() => patch({ mapType: m.type })}
                    >
                      <span className="mc-ico">{m.icon}</span>
                      <span className="mc-name">{m.name}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="map-preview">
                <canvas id="map-preview" ref={preview} width={Math.round(420 * dpr)} height={Math.round((420 * dpr * 220) / 360)} />
                <div id="map-stats" className="map-stats">{stats}</div>
              </div>
              <p id="map-desc" className="map-desc">{mapDesc}</p>
              <div className="field seed-field">
                <label htmlFor="opt-seed">Graine</label>
                <div className="seed-row">
                  <input
                    id="opt-seed"
                    placeholder="nombre ou mot"
                    autoComplete="off"
                    spellCheck={false}
                    value={seedText}
                    onChange={(e) => {
                      setSeedText(e.target.value);
                      setDelay(200);
                      setSeed(e.target.value.trim() ? parseSeed(e.target.value) : randomSeed());
                    }}
                  />
                  <button
                    type="button"
                    id="btn-seed"
                    title="Tirer une nouvelle carte"
                    onClick={() => {
                      const s = randomSeed();
                      setDelay(0);
                      setSeed(s);
                      setSeedText(String(s));
                    }}
                  >
                    🎲 Autre carte
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="menu-foot">
            <span id="menu-summary" className="muted">{`Carte ${MAP_SIZES[st.size].name.toLowerCase()} · ${bots} adversaires · ${DIFF_NAMES[st.difficulty]}`}</span>
            <button type="button" id="btn-play" className="primary big" onClick={play}>Jouer</button>
          </div>
        </section>

        <section id="tab-help" className={'tab' + (tab === 'help' ? '' : ' hidden')}>
          <HelpBody />
        </section>
      </div>
    </div>
  );
});
