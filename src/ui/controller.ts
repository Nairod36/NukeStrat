import { flushSync } from 'react-dom';
import {
  ALLIANCE_SECONDS, BATTERY_RANGE, BUILDINGS, BUILDING_TYPES, MARKET, NUKES, NUKE_TYPES, Res, TERRAIN_NAMES, TICK_MS, TPS, TRAITOR_SECONDS,
} from '../game/constants';
import type { BuildingType, MarketRes, NukeType } from '../game/constants';
import { Game } from '../game/game';
import type { GameOptions, Result } from '../game/game';
import { buildingIconUrl, miscIconUrl, nukeIconUrl } from '../render/icons';
import type { RendererApi } from '../render/api';
import { Renderer, fmt } from '../render/renderer';
import { RESTART_KEY } from './options';
import type { DevOptions } from './options';
import {
  buildActions, buildBoard, buildDiplo, buildMarket, buildRes, buildSpawn, buildTop, clock, costStr,
} from './snapshot';
import type { CtxItem, EndInfo, Mode, Overlay, TileInfo, UiState } from './state';
import { Store, deepEqual, stable } from './store';

/** Facteur d'un cran de zoom (touches + / − et boutons flottants). */
export const ZOOM_STEP = 1.25;
/** Radians de rotation par pixel de souris, et par appui sur Q / E / ← / →. */
const ROTATE_YAW = 0.006;
const ROTATE_PITCH = 0.004;
const ROTATE_KEY = 0.12;
/** Distance (pixels) au-delà de laquelle un glisser devient un déplacement ou une rotation. */
const DRAG_PX = 6;
const ROTATE_PX = 4;

const GOLD = '#ffd24a';

/**
 * Contrôleur de la partie, hors React : possède le jeu et le moteur de rendu, fait tourner la boucle
 * (ticks à 10 TPS, une image par requestAnimationFrame), lit la souris et le clavier, et publie dans le store
 * un instantané du HUD quelques fois par seconde (et tout de suite après une action du joueur).
 */
/** Touches qui se répètent quand on les maintient. */
const REPEAT_KEYS = new Set(['KeyQ', 'KeyE', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);
const REPEAT_CHARS = new Set(['+', '=', '-', '_']);

export class GameController {
  readonly game: Game;
  readonly renderer: RendererApi;
  readonly store: Store<UiState>;
  /** Dernière position de la souris (pixels écran). */
  readonly mouse = { x: 0, y: 0 };

  private _speed = 1;
  private acc = 0;
  private last = performance.now();
  private lastHud = 0;
  private lastFrame = 0;
  private started = false;
  private disposed = false;
  private rafId = 0;
  private compassYaw = NaN;
  private timer = 0;
  private timeouts = new Set<number>();
  private notified = new Set<string>();
  private pausedSpeed = 1;
  private helpReturn: Overlay = 'none';
  private endShown = false;
  private defeatShown = false;
  private nextId = 1;
  private ratio = 0.4;
  private mode: Mode = { kind: 'none' };
  private drag = { down: false, dragging: false, rotating: false, button: 0, sx: 0, sy: 0, lx: 0, ly: 0 };
  private rightDown = false;
  private swallowClick = false;
  private cleanups: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: GameOptions,
    private dev: DevOptions = {},
  ) {
    this.game = new Game(opts);
    this.renderer = new Renderer(canvas, this.game);
    const g = this.game;
    this.store = new Store<UiState>({
      res: buildRes(g),
      top: buildTop(g),
      board: buildBoard(g),
      diplo: buildDiplo(g),
      spawn: buildSpawn(g),
      actions: buildActions(g),
      market: null,
      mode: this.mode,
      modeWhy: '',
      ratio: this.ratio,
      speed: this._speed,
      overlay: 'none',
      marketOpen: false,
      ctx: null,
      tip: null,
      toasts: [],
      log: [],
      end: null,
    });
    (window as unknown as { nukestrat?: GameController }).nukestrat = this;
  }

  // ───────────────────────── vie du contrôleur ─────────────────────────

  /** À appeler une fois le HUD monté (les marges de cadrage se mesurent dessus). */
  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.bindInput();
    this.resize();
    this.renderer.fit();
    if (this.dev.ff && this.dev.ff > 0) this.fastForward(this.dev.ff, !!this.dev.ai);
    if (this.dev.focus) this.focusHome();
    this.last = performance.now();
    this.renderNow(false);
    const loop = (t: number) => {
      if (this.disposed) return;
      this.frame(t);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    // Secours : requestAnimationFrame ne tourne pas dans un onglet ou une fenêtre hors écran.
    this.timer = window.setInterval(() => {
      const now = performance.now();
      if (now - this.lastFrame > 300) this.frame(now);
    }, 250);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearInterval(this.timer);
    for (const t of this.timeouts) window.clearTimeout(t);
    this.timeouts.clear();
    for (const fn of this.cleanups) fn();
    this.cleanups = [];
    this.renderer.dispose();
    const w = window as unknown as { nukestrat?: GameController };
    if (w.nukestrat === this) delete w.nukestrat;
  }

  private later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timeouts.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timeouts.add(id);
  }

  private set(patch: Partial<UiState>): void {
    if (!this.disposed) this.store.set(patch);
  }

  get speed(): number {
    return this._speed;
  }
  /** `nukestrat.speed = 0` fige la simulation (captures d'écran). */
  set speed(s: number) {
    this._speed = s;
    this.set({ speed: s });
  }

  // ───────────────────────── boucle ─────────────────────────

  /** Simule `ticks` d'un coup ; avec `ai`, la nation du joueur est jouée par l'IA pendant ce temps. */
  private fastForward(ticks: number, ai: boolean): void {
    const g = this.game;
    const h = g.human;
    const wasBot = h.isBot;
    if (ai) h.isBot = true;
    for (let i = 0; i < ticks && g.phase !== 'ended'; i++) {
      g.update();
      g.events.length = 0;
    }
    h.isBot = wasBot;
  }

  focusHome(): void {
    const h = this.game.human;
    if (h.labelTile >= 0) this.renderer.focus(h.labelTile, Math.max(this.renderer.zoom, 4));
  }

  /** Rendu et HUD immédiats, sans avancer la simulation (captures, sortie de pause). */
  renderNow(sync = true): void {
    this.drainEvents();
    this.updatePreview();
    this.renderer.draw(0);
    this.syncCompass();
    this.lastHud = performance.now();
    if (sync) flushSync(() => this.publish());
    else this.publish();
  }

  /** Tourne l'aiguille de la boussole avec la caméra, sans passer par React (une écriture seulement quand le lacet change). */
  private syncCompass(): void {
    const yaw = this.renderer.yaw;
    if (yaw === this.compassYaw) return;
    const el = document.querySelector<SVGElement>('#compass svg');
    if (!el) return;
    this.compassYaw = yaw;
    el.style.transform = `rotate(${yaw.toFixed(3)}rad)`;
  }

  frame(now: number): void {
    if (this.disposed) return;
    this.lastFrame = now;
    const dt = Math.max(0, Math.min(250, now - this.last));
    this.last = now;
    const g = this.game;
    if (this._speed > 0) {
      this.acc += dt * this._speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < 8 * this._speed) {
        g.update();
        this.acc -= TICK_MS;
        steps++;
      }
      if (this.acc > TICK_MS * 4) this.acc = 0;
    }
    this.drainEvents();
    this.updatePreview();
    this.renderer.draw(this._speed > 0 ? Math.min(1, this.acc / TICK_MS) : 0);
    this.syncCompass();
    if (now - this.lastHud > 200) {
      this.lastHud = now;
      this.publish();
    }
  }

  private drainEvents(): void {
    const g = this.game;
    const r = this.renderer;
    for (const e of g.events) {
      if (e.kind === 'explosion') r.addEffect('explosion', e.x, e.y, e.r, e.nuke);
      else if (e.kind === 'intercept') r.addEffect('intercept', e.x, e.y, 0);
      else if (e.kind === 'shot') r.addShot(e.x1, e.y1, e.x2, e.y2, e.sunk);
      else if (e.kind === 'income') {
        if (e.to === g.human.id) r.addFloat(e.x, e.y, '+' + fmt(e.amount), GOLD);
      } else if (e.kind === 'log') {
        if (e.to !== undefined && e.to !== g.human.id) continue;
        this.pushLog(e.text, e.color, e.important || e.to === g.human.id);
      }
    }
    g.events.length = 0;
    this.notifyRequests();
  }

  /** Toast à l'arrivée d'une demande d'alliance adressée au joueur (une fois par demande). */
  private notifyRequests(): void {
    const g = this.game;
    const me = g.human.id;
    const seen = new Set<string>();
    for (const r of g.allianceRequests) {
      if (r.to !== me) continue;
      const key = r.from + ':' + r.expires;
      seen.add(key);
      if (this.notified.has(key)) continue;
      const p = g.players[r.from];
      if (p) this.toast(`🤝 ${p.name} ${g.areAllied(me, r.from) ? "propose de prolonger l'alliance" : 'vous propose une alliance'}`, true);
    }
    this.notified = seen;
  }

  // ───────────────────────── publication du HUD ─────────────────────────

  /** Construit l'instantané et ne remplace que les tranches qui ont changé. */
  publish(): void {
    if (this.disposed) return;
    const g = this.game;
    const s = this.store.get();
    const patch: Partial<UiState> = {
      res: stable(s.res, buildRes(g)),
      top: stable(s.top, buildTop(g)),
      board: stable(s.board, buildBoard(g)),
      diplo: stable(s.diplo, buildDiplo(g)),
      spawn: stable(s.spawn, buildSpawn(g)),
      actions: stable(s.actions, buildActions(g)),
      market: s.marketOpen ? stable(s.market, buildMarket(g)) : s.market,
    };
    const tip = this.currentTip();
    if (!deepEqual(tip, s.tip)) patch.tip = tip;
    this.store.set(patch);
    this.checkEnd();
    this.updateInsets();
  }

  private checkEnd(): void {
    const g = this.game;
    const h = g.human;
    const me = h.id;
    const time = this.store.get().top.time;
    let end: EndInfo | null = null;
    if (g.phase === 'ended' && !this.endShown) {
      this.endShown = true;
      const win = g.winner === me;
      const w = g.players[g.winner];
      end = {
        win,
        title: win ? '🏆 Victoire' : '☠ Défaite',
        text: win
          ? `Vous êtes la dernière nation debout, après ${time}. ${h.nukesLaunched} bombe(s) lancée(s).`
          : `${w?.name ?? 'Un adversaire'} est la dernière nation debout.`,
      };
    } else if (!h.alive && !this.defeatShown && g.phase === 'play') {
      this.defeatShown = true;
      const killer = g.players[h.eliminatedBy];
      end = { win: false, title: '☠ Défaite', text: `Votre nation a été anéantie${killer ? ` par ${killer.name}` : ''} après ${time}.` };
    }
    if (end) {
      this.setMode({ kind: 'none' });
      this.set({ end });
    }
  }

  /** Après une action du joueur : état du HUD à jour tout de suite. */
  private refresh(): void {
    this.lastHud = performance.now();
    this.publish();
  }

  private pushLog(text: string, color?: string, important?: boolean): void {
    const id = this.nextId++;
    const imp = !!important;
    const log = [...this.store.get().log, { id, text, color, important: imp, fading: false }].slice(-8);
    this.set({ log });
    this.later(() => this.set({ log: this.store.get().log.map((m) => (m.id === id ? { ...m, fading: true } : m)) }), imp ? 14000 : 9000);
    this.later(() => this.set({ log: this.store.get().log.filter((m) => m.id !== id) }), imp ? 15000 : 10000);
  }

  toast(text: string, ok = false): void {
    const id = this.nextId++;
    this.set({ toasts: [...this.store.get().toasts, { id, text, ok }] });
    this.later(() => this.set({ toasts: this.store.get().toasts.filter((t) => t.id !== id) }), 2300);
  }

  private report(r: Result, okText?: string): void {
    if (!r.ok) this.toast(r.reason ?? 'Action impossible');
    else if (okText) this.toast(okText, true);
  }

  // ───────────────────────── fenêtre et cadrage ─────────────────────────

  private resize(): void {
    this.renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    this.updateInsets(true);
  }

  /** Marges de cadrage : la carte se centre entre les panneaux réellement affichés. */
  private updateInsets(force = false): void {
    const wide = window.innerWidth >= 1100;
    const rect = (id: string) => document.getElementById(id)?.getBoundingClientRect();
    const res = rect('res');
    const right = rect('rightcol');
    const bottom = rect('bottombar');
    const top = rect('topcenter');
    const next = {
      top: Math.round(Math.max(56, top ? top.bottom + 6 : 0)),
      right: wide && right && right.width > 0 ? Math.round(window.innerWidth - right.left + 8) : 0,
      bottom: Math.round(bottom && bottom.height > 0 ? window.innerHeight - bottom.top + 8 : 108),
      left: wide && res && res.width > 0 ? Math.round(res.right + 8) : 0,
    };
    const cur = this.renderer.insets;
    const same = Math.abs(cur.top - next.top) < 2 && Math.abs(cur.right - next.right) < 2 && Math.abs(cur.bottom - next.bottom) < 2 && Math.abs(cur.left - next.left) < 2;
    if (force || !same) this.renderer.insets = next;
  }

  // ───────────────────────── entrées ─────────────────────────

  private listen<K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void): void;
  private listen(target: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void;
  private listen(target: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void {
    target.addEventListener(type, fn as EventListener, opts);
    this.cleanups.push(() => target.removeEventListener(type, fn as EventListener, opts));
  }

  private bindInput(): void {
    const c = this.canvas;
    this.listen(window, 'resize', () => this.resize());
    this.listen(c, 'mousedown', (e: MouseEvent) => {
      // Le clic gauche qui ferme le menu contextuel ne fait que le fermer : pas d'attaque sur la tuile dessous.
      this.swallowClick = e.button === 0 && !!this.store.get().ctx;
      this.hideCtx();
      const d = this.drag;
      if (e.button === 2) {
        this.rightDown = true;
        d.down = true;
        d.button = 2;
        d.dragging = false;
        d.rotating = false;
        d.sx = d.lx = e.clientX;
        d.sy = d.ly = e.clientY;
        return;
      }
      if (e.button !== 0 && e.button !== 1) return;
      d.down = true;
      d.button = e.button;
      d.rotating = e.button === 0 && e.altKey;
      d.dragging = e.button === 1 && !d.rotating;
      d.sx = d.lx = e.clientX;
      d.sy = d.ly = e.clientY;
    });
    this.listen(window, 'mousemove', (e: MouseEvent) => {
      const d = this.drag;
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      if (d.down) {
        const far = Math.hypot(e.clientX - d.sx, e.clientY - d.sy);
        if (d.button === 2) {
          if (!d.rotating && far > ROTATE_PX) d.rotating = true;
        } else if (!d.dragging && !d.rotating && far > DRAG_PX) d.dragging = true;
        const dx = e.clientX - d.lx;
        const dy = e.clientY - d.ly;
        if (d.rotating) this.renderer.rotate(dx * ROTATE_YAW, dy * ROTATE_PITCH);
        else if (d.dragging) this.renderer.pan(dx, dy);
      }
      d.lx = e.clientX;
      d.ly = e.clientY;
      const tile = e.target === c ? this.renderer.screenToTile(e.clientX, e.clientY) : -1;
      if (tile !== this.renderer.hoverTile) this.renderer.hoverTile = tile;
      this.updateTip();
    });
    this.listen(window, 'mouseup', (e: MouseEvent) => {
      const d = this.drag;
      if (!d.down) return;
      d.down = false;
      if (d.button === 2) {
        if (!d.rotating && e.target === c) this.rightClick(e.clientX, e.clientY);
        d.rotating = false;
        // `contextmenu` arrive avant ou après mouseup selon le système : on le laisse passer avant de réarmer.
        this.later(() => (this.rightDown = false), 50);
        return;
      }
      if (!d.dragging && !d.rotating && !this.swallowClick && e.button === 0 && e.target === c) this.onClick(this.renderer.screenToTile(e.clientX, e.clientY), e.shiftKey);
      d.dragging = false;
      d.rotating = false;
      this.swallowClick = false;
    });
    this.listen(c, 'contextmenu', (e: MouseEvent) => {
      e.preventDefault();
      // Clic droit sans mousedown (Ctrl + clic au trackpad) : on ouvre directement.
      if (!this.rightDown) this.rightClick(e.clientX, e.clientY);
    });
    this.listen(c, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      this.onWheel(e);
    }, { passive: false });
    this.listen(c, 'mouseleave', () => {
      this.renderer.hoverTile = -1;
      if (this.store.get().tip) this.set({ tip: null });
    });
    this.listen(window, 'keydown', (e: KeyboardEvent) => this.onKey(e));
    // Fenêtre qui perd le focus pendant un glisser : on n'attend pas un mouseup qui ne viendra pas.
    this.listen(window, 'blur', () => {
      this.drag.down = false;
    });
  }

  /** Clic droit sans déplacement : annule l'action en cours, sinon ouvre le menu contextuel. */
  private rightClick(x: number, y: number): void {
    if (this.mode.kind !== 'none') {
      this.setMode({ kind: 'none' });
      return;
    }
    this.openCtx(this.renderer.screenToTile(x, y), x, y);
  }

  /**
   * Molette / pavé tactile. On normalise d'abord les deltas en pixels (deltaMode ligne ×16, page ×hauteur).
   * - ctrlKey : pincement au pavé tactile → zoom, plus rapide.
   * - Sans ctrl, un défilement surtout horizontal (pavé tactile) déplace la carte ; tout défilement vertical zoome.
   */
  private onWheel(e: WheelEvent): void {
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    if (e.ctrlKey) {
      this.renderer.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.01));
      return;
    }
    if (e.deltaMode === 0 && Math.abs(dx) > Math.abs(dy)) {
      this.renderer.pan(-dx, -dy);
      return;
    }
    this.renderer.zoomAt(e.clientX, e.clientY, Math.exp(-Math.max(-200, Math.min(200, dy)) * 0.003));
  }

  private onKey(e: KeyboardEvent): void {
    const target = e.target as HTMLElement;
    if (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range') return;
    // Touche maintenue : seuls le zoom, la rotation et la part de troupes se répètent (pas la pause, le marché ni les modes).
    if (e.repeat && !REPEAT_KEYS.has(e.code) && !REPEAT_CHARS.has(e.key)) return;
    const ov = this.store.get().overlay;
    if (e.code === 'Escape') {
      if (ov === 'help') return this.closeHelp();
      const busy = this.mode.kind !== 'none' || !!this.store.get().ctx || this.store.get().marketOpen;
      this.setMode({ kind: 'none' });
      this.hideCtx();
      if (this.store.get().marketOpen) this.setMarket(false);
      if (!busy) this.togglePause();
      return;
    }
    // Cmd/Ctrl + touche reste au navigateur (zoom de la page, recherche…).
    if (e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (ov === 'help') {
      if (k === 'h' || k === '?') this.closeHelp();
      return;
    }
    if (ov === 'pause') return;
    for (const t of BUILDING_TYPES) {
      if (BUILDINGS[t].key === e.code) {
        this.selectBuild(t);
        return;
      }
    }
    for (const n of NUKE_TYPES) {
      if (NUKES[n].key === k) {
        this.selectNuke(n);
        return;
      }
    }
    if (k === 'p') this.setSpeed(this._speed === 0 ? 1 : 0);
    else if (k === 'm') this.setMarket(!this.store.get().marketOpen);
    else if (k === 'h' || k === '?') this.openHelp();
    else if (k === ' ') {
      e.preventDefault();
      this.focusHome();
    } else if (k === 'f' || k === '0') this.renderer.fit();
    else if (k === '+' || k === '=') this.renderer.zoomBy(ZOOM_STEP);
    else if (k === '-' || k === '_') this.renderer.zoomBy(1 / ZOOM_STEP);
    else if (k === 'q' || e.code === 'ArrowLeft') {
      e.preventDefault();
      this.renderer.rotate(-ROTATE_KEY, 0);
    } else if (k === 'e' || e.code === 'ArrowRight') {
      e.preventDefault();
      this.renderer.rotate(ROTATE_KEY, 0);
    } else if (k === 'n') this.renderer.resetOrientation();
    else if (e.code === 'ArrowUp') {
      e.preventDefault();
      this.setRatio(this.ratio + 0.1);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      this.setRatio(this.ratio - 0.1);
    }
  }

  // ───────────────────────── commandes (appelées par les composants) ─────────────────────────

  zoomIn(): void {
    this.renderer.zoomBy(ZOOM_STEP);
  }
  zoomOut(): void {
    this.renderer.zoomBy(1 / ZOOM_STEP);
  }
  fit(): void {
    this.renderer.fit();
  }
  resetNorth(): void {
    this.renderer.resetOrientation();
  }

  setRatio(r: number): void {
    this.ratio = Math.max(0.05, Math.min(1, Math.round(r * 20) / 20));
    this.set({ ratio: this.ratio });
  }

  setSpeed(s: number): void {
    this._speed = s;
    this.set({ speed: s });
  }

  startPlay(): void {
    this.game.startPlay();
    this.refresh();
  }

  setMarket(open: boolean): void {
    if (open === this.store.get().marketOpen) return;
    this.set({ marketOpen: open, market: open ? buildMarket(this.game) : null });
  }

  trade(res: MarketRes, qty: number): void {
    const g = this.game;
    const r = g.marketTrade(g.human.id, res, qty);
    if (!r.ok) this.toast(r.reason ?? 'Échange impossible');
    else {
      const n = Math.abs(qty);
      this.toast(qty > 0 ? `Acheté ${n} ${MARKET[res].name} pour ${fmt(r.credits ?? 0)} 💰` : `Vendu ${n} ${MARKET[res].name} pour ${fmt(r.credits ?? 0)} 💰`, true);
    }
    this.refresh();
  }

  private overlayOpen(): boolean {
    return this.store.get().overlay !== 'none';
  }

  private setOverlay(o: Overlay): void {
    const was = this.overlayOpen();
    const now = o !== 'none';
    if (!was && now) {
      this.pausedSpeed = this._speed;
      this.setSpeed(0);
      this.setMode({ kind: 'none' });
      this.hideCtx();
      this.set({ tip: null });
    } else if (was && !now) {
      this.setSpeed(this.pausedSpeed);
    }
    this.set({ overlay: o });
  }

  /** Ouvre ou ferme le menu pause ; la simulation s'arrête pendant, puis reprend à sa vitesse. */
  togglePause(open = this.store.get().overlay !== 'pause'): void {
    this.setOverlay(open ? 'pause' : 'none');
  }

  openHelp(): void {
    this.helpReturn = this.store.get().overlay === 'pause' ? 'pause' : 'none';
    this.setOverlay('help');
  }

  closeHelp(): void {
    this.setOverlay(this.helpReturn);
  }

  dismissEnd(): void {
    this.set({ end: null });
  }

  /** Relance une partie avec les mêmes options (main.tsx les relit au chargement). */
  restart(): void {
    try {
      sessionStorage.setItem(RESTART_KEY, JSON.stringify(this.opts));
    } catch {
      // stockage indisponible : retour au menu principal
    }
    location.reload();
  }

  quit(): void {
    // Avec `?auto=1` (lien de test), un simple rechargement relancerait la partie au lieu d'ouvrir le menu.
    const url = new URL(location.href);
    if (url.searchParams.has('auto')) {
      url.searchParams.delete('auto');
      location.replace(url.toString());
    } else location.reload();
  }

  selectBuild(t: BuildingType): void {
    if (this.mode.kind === 'build' && this.mode.type === t) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'build', type: t });
  }

  selectNuke(n: NukeType): void {
    if (this.mode.kind === 'nuke' && this.mode.type === n) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'nuke', type: n });
  }

  private setMode(m: Mode): void {
    this.mode = m;
    if (m.kind === 'none') this.renderer.preview = { kind: 'none' };
    this.set({ mode: m, modeWhy: '' });
  }

  respondAlliance(from: number, accept: boolean): void {
    this.report(this.game.respondAlliance(this.game.human.id, from, accept));
    this.refresh();
  }

  requestAlliance(to: number): void {
    const p = this.game.players[to];
    this.report(this.game.requestAlliance(this.game.human.id, to), p ? `Demande d'alliance envoyée à ${p.name}` : undefined);
    this.refresh();
  }

  renewAlliance(to: number): void {
    const p = this.game.players[to];
    this.report(this.game.requestAlliance(this.game.human.id, to), p ? `Prolongation proposée à ${p.name}` : undefined);
    this.refresh();
  }

  breakAlliance(pid: number): void {
    this.report(this.game.breakAlliance(this.game.human.id, pid));
    this.refresh();
  }

  private onClick(tile: number, shift: boolean): void {
    const g = this.game;
    if (tile < 0) return;
    if (g.phase === 'spawn') {
      this.report(g.chooseSpawn(g.human.id, tile));
      this.refresh();
      return;
    }
    const me = g.human.id;
    const m = this.mode;
    if (m.kind === 'build') {
      const r = g.build(me, m.type, tile);
      this.report(r, r.ok ? `${BUILDINGS[m.type].name} en construction` : undefined);
      if (r.ok && !shift) this.setMode({ kind: 'none' });
      this.refresh();
      return;
    }
    if (m.kind === 'nuke') {
      const r = g.launchNuke(me, m.type, tile);
      this.report(r);
      if (r.ok && !shift) this.setMode({ kind: 'none' });
      this.refresh();
      return;
    }
    if (!g.isLand(tile)) return;
    const target = g.owner[tile];
    if (target === me) return;
    const troops = Math.floor(g.human.troops * this.ratio);
    const r = g.attackTile(me, tile, this.ratio);
    this.report(r, r.naval ? this.fleetText(target, troops) : undefined);
    this.refresh();
  }

  private fleetText(target: number, troops: number): string {
    const p = this.game.players[target];
    return `⛵ Flotte envoyée vers ${p ? p.name : 'les terres neutres'} (${fmt(troops)} soldats)`;
  }

  private sendFleet(tile: number): void {
    const g = this.game;
    const troops = Math.floor(g.human.troops * this.ratio);
    this.report(g.sendBoat(g.human.id, tile, this.ratio), this.fleetText(g.owner[tile], troops));
  }

  // ───────────────────────── menu contextuel, infobulle, aperçu ─────────────────────────

  hideCtx(): void {
    if (this.store.get().ctx) this.set({ ctx: null });
  }

  /** Les actions du menu contextuel se lancent ici : on ferme le menu puis on exécute. */
  runCtx(item: Extract<CtxItem, { sep?: false }>): void {
    this.hideCtx();
    item.run();
    this.refresh();
  }

  private openCtx(tile: number, sx: number, sy: number): void {
    const g = this.game;
    if (tile < 0) return this.hideCtx();
    const me = g.human.id;
    const items: CtxItem[] = [];
    const add = (icon: CtxItem extends infer T ? (T extends { icon: infer I } ? I : never) : never, label: string, sub: string, r: Result, run: () => void, danger = false) => {
      items.push({ icon, label, sub, ok: r.ok, why: !r.ok ? r.reason : undefined, danger, run });
    };
    const sep = () => {
      if (!items.length || items[items.length - 1]!.sep) return;
      items.push({ sep: true });
    };
    const emo = (e: string) => ({ emo: e });
    const img = (url: string) => ({ img: url });
    const color = g.human.cssColor;

    if (g.phase === 'spawn') {
      add(emo('📍'), 'Démarrer ici', '', { ok: g.isLand(tile) }, () => this.report(g.chooseSpawn(me, tile)));
    } else if (g.phase === 'play' && g.human.alive) {
      const o = g.owner[tile];
      const other = o && o !== me ? g.players[o] : null;
      if (g.isLand(tile) && o !== me) {
        const name = other ? other.name : 'les terres neutres';
        const troops = `${fmt(g.human.troops * this.ratio)} troupes`;
        if (g.areAllied(me, o)) {
          add(emo('⚔'), `Attaquer ${name}`, '', { ok: false, reason: "Allié : rompez d'abord l'alliance" }, () => {});
        } else {
          const border = g.hasLandBorder(me, o, tile);
          if (border) add(emo('⚔'), `${o ? 'Attaquer' : 'Coloniser'} ${name}`, troops, { ok: true }, () => this.report(g.attack(me, o, this.ratio)));
          const boat = g.canSendBoat(me, tile);
          if (boat.ok || !border) {
            add(img(miscIconUrl('boat', 20)), 'Débarquer ici', `${troops} par la mer`, { ok: boat.ok, reason: boat.reason }, () => this.sendFleet(tile));
          }
        }
      }
      // Diplomatie avec le propriétaire de la tuile
      if (other && other.alive) {
        sep();
        const ally = img(miscIconUrl('alliance', 20));
        const incoming = g.allianceRequests.some((r) => r.from === o && r.to === me);
        if (g.areAllied(me, o)) {
          const left = clock((g.allianceEnd(me, o) - g.tick) / TPS);
          if (incoming) {
            add(ally, 'Accepter la prolongation', `reste ${left}`, { ok: true }, () => this.report(g.respondAlliance(me, o, true)));
          } else if (g.canRenewAlliance(me, o)) {
            add(ally, "Prolonger l'alliance", `reste ${left}`, g.canRequestAlliance(me, o), () =>
              this.report(g.requestAlliance(me, o), `Prolongation proposée à ${other.name}`),
            );
          }
          add(emo('💔'), "Rompre l'alliance", `traître ${Math.round(TRAITOR_SECONDS / 60)} min`, { ok: true }, () => this.report(g.breakAlliance(me, o)), true);
        } else if (incoming) {
          add(ally, "Accepter l'alliance", `${Math.round(ALLIANCE_SECONDS / 60)} min`, { ok: true }, () => this.report(g.respondAlliance(me, o, true)));
          add(emo('✖'), "Refuser l'alliance", '', { ok: true }, () => this.report(g.respondAlliance(me, o, false)));
        } else {
          add(ally, 'Proposer une alliance', `${Math.round(ALLIANCE_SECONDS / 60)} min`, g.canRequestAlliance(me, o), () =>
            this.report(g.requestAlliance(me, o), `Demande d'alliance envoyée à ${other.name}`),
          );
        }
      }
      if (o === me) {
        for (const t of BUILDING_TYPES) {
          const c = g.buildCost(me, t);
          add(img(buildingIconUrl(t, color, 20)), BUILDINGS[t].name, costStr(c.credits, c.metal, 0), g.canBuild(me, t, tile), () =>
            this.report(g.build(me, t, tile), `${BUILDINGS[t].name} en construction`),
          );
        }
      }
      sep();
      for (const n of NUKE_TYPES) {
        const d = NUKES[n];
        add(img(nukeIconUrl(n, 20)), d.name, costStr(d.credits, d.metal, d.uranium), g.canLaunch(me, n, tile), () => this.report(g.launchNuke(me, n, tile)));
      }
    }
    this.set({ ctx: { x: sx, y: sy, info: this.tileInfo(tile), items }, tip: null });
  }

  /** Description structurée d'une tuile (infobulle et en-tête du menu contextuel). */
  private tileInfo(tile: number): TileInfo {
    const g = this.game;
    const o = g.owner[tile];
    const p = o ? g.players[o] : null;
    const rows: TileInfo['rows'] = [];
    const sr = g.map.surfRes[tile];
    if (sr === Res.Metal) rows.push({ emo: '⚙', text: 'Gisement de métal' });
    else if (sr === Res.Uranium) rows.push({ emo: '☢', text: "Gisement d'uranium" });
    else if (sr === Res.Oil) rows.push({ emo: '🛢', text: 'Gisement de pétrole' });
    if (g.rad[tile] > 0.03) rows.push({ emo: '☣', text: `Radiation ${Math.round(g.rad[tile] * 100)} %` });
    const sid = g.surfStruct[tile];
    if (sid >= 0) {
      const s = g.structById.get(sid);
      if (s) {
        const owner = g.players[s.owner];
        rows.push({ img: buildingIconUrl(s.type, owner?.cssColor, 16), text: `${BUILDINGS[s.type].name}${s.progress < 1 ? ` (${Math.round(s.progress * 100)} %)` : ''}` });
        if (s.type === 'silo') {
          const state = s.progress < 1 ? 'en construction' : s.cooldown > 0 ? `rechargement ${Math.ceil(s.cooldown / TPS)} s` : 'prêt';
          rows.push({ emo: '🚀', text: `Silo : ${state}` });
        } else if (s.type === 'battery' && s.progress >= 1) {
          rows.push({ emo: '🎯', text: `Portée : ${BATTERY_RANGE} tuiles` });
        }
      }
    }
    const badges: TileInfo['badges'] = [];
    let foot = '';
    if (p && p.id !== g.human.id) {
      if (g.areAllied(g.human.id, p.id)) badges.push({ kind: 'ally', text: `🤝 Allié (${clock((g.allianceEnd(g.human.id, p.id) - g.tick) / TPS)})` });
      if (g.isTraitor(p.id)) badges.push({ kind: 'traitor', text: `💔 Traître (${clock((p.traitorUntil - g.tick) / TPS)})` });
      foot = `Troupes : ${fmt(p.troops)} · ${((p.tiles / g.map.landTiles) * 100).toFixed(1)} % des terres`;
    }
    return {
      tile,
      title: p ? p.name : g.isLand(tile) ? 'Terres neutres' : 'Mer',
      color: p ? p.cssColor : '#ccc',
      terrain: TERRAIN_NAMES[g.map.terrain[tile]] ?? '',
      rows,
      badges,
      foot,
    };
  }

  private currentTip(): TileInfo | null {
    const tile = this.renderer.hoverTile;
    if (tile < 0 || this.drag.dragging || this.drag.rotating || this.store.get().ctx || this.overlayOpen()) return null;
    return this.tileInfo(tile);
  }

  private updateTip(): void {
    const tip = this.currentTip();
    if (!deepEqual(tip, this.store.get().tip)) this.set({ tip });
  }

  private updatePreview(): void {
    const g = this.game;
    const m = this.mode;
    const tile = this.renderer.hoverTile;
    const me = g.human.id;
    if (m.kind === 'none' || tile < 0) {
      this.renderer.preview = { kind: 'none' };
      if (this.store.get().modeWhy) this.set({ modeWhy: '' });
      return;
    }
    let why = '';
    if (m.kind === 'build') {
      const r = g.canBuild(me, m.type, tile);
      this.renderer.preview = { kind: 'build', tile, radius: BUILDINGS[m.type].radius ?? 0, ok: r.ok, type: m.type };
      why = r.ok ? '' : (r.reason ?? 'Impossible ici');
    } else {
      const r = g.canLaunch(me, m.type, tile);
      this.renderer.preview = { kind: 'nuke', tile, radius: NUKES[m.type].radius, ok: r.ok };
      why = r.ok ? '' : (r.reason ?? 'Impossible');
    }
    if (why !== this.store.get().modeWhy) this.set({ modeWhy: why });
  }
}
