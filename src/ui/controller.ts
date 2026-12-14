import type { RadioError, RadioMessage, ReportAck } from '../radio';
import { MatchRadio } from './matchRadio';
import { MatchHistory } from './history';
import { HOLD_SECONDS } from '../game/strategy';
import { CRUISER } from '../game/navy';
import { sound } from './audio';
import type { Session } from './App';
import { Lockstep } from '../net/lockstep';
import { execute, fingerprint } from '../net/protocol';
import type { Command, Message } from '../net/protocol';
import { BENEFIT, CITY_RANKS, cityCapacity, cityIncome, maxLevel, upgradeCost } from '../game/upgrades';
import { flushSync } from 'react-dom';
import {
  ARCS, BOAT_MIN_TROOPS, BOAT_SPEED, Terrain, samCharges, samRadius, samHeight, ALLIANCE_SECONDS, batteryRange, BUILDINGS, BUILDING_TYPES, MARKET, NUKES, NUKE_TYPES, Res, SILO_CAPACITY, TERRAIN_COST, TERRAIN_NAMES, TICK_MS, TPS, TRAITOR_SECONDS, validSalvo,
} from '../game/constants';
import type { AidKind, Arc, BuildingType, MarketRes, NukeType } from '../game/constants';
import { Game } from '../game/game';
import type { GameOptions, Result } from '../game/game';
import { buildingIconUrl, miscIconUrl, nukeIconUrl } from '../render/icons';
import type { RendererApi } from '../render/api';
import { Renderer, fmt } from '../render/renderer';
import { bindMapGestures, DRAG_PX } from './mapGestures';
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
  readonly history: MatchHistory;
  readonly radio?: MatchRadio;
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
  private touch = false;
  private mode: Mode = { kind: 'none' };
  private drag = { down: false, dragging: false, rotating: false, button: 0, sx: 0, sy: 0, lx: 0, ly: 0 };
  private rightDown = false;
  private swallowClick = false;
  private cleanups: (() => void)[] = [];

  private pending: ((r: ReturnType<typeof execute>) => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private opts: GameOptions,
    private dev: DevOptions = {},
    readonly session?: Session,
  ) {
    this.game = new Game(opts, session?.pid);
    this.history = new MatchHistory(this.game);
    if (session?.radio) this.radio = new MatchRadio(this.game, session.ws, session.radio, session.moderation === true);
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
      touchAim: -1,
      voyageSeconds: null,
      wideMap: false,
      manage: false,
      ratio: this.ratio,
      speed: this._speed,
      connection: session ? 'Chargement des joueurs…' : '',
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
    if (this.session) this.connect(this.session.ws);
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
    this.session?.ws.close();
    sound.scene(false, false);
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

  get tutorial(): boolean { return !!this.dev.tutorial && !this.session; }
  tutorialStartTiles = 0;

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
      this.history.record();
      for (const e of g.events) if (e.kind === 'explosion') this.renderer.clearImpactTrees(e.x, e.y, e.r);
      g.events.length = 0;
    }
    h.isBot = wasBot;
  }

  focusHome(): void {
    this.focusNation(this.game.human.id);
  }

  focusNation(id: number): void {
    const g = this.game;
    const p = g.player(id);
    if (!p?.alive || !p.spawned || !p.tiles) return;
    // Le centre d'une nation peut avoir changé de propriétaire depuis la dernière seconde.
    const tile = g.owner[p.labelTile] === id ? p.labelTile : g.owner.indexOf(id);
    if (tile >= 0) this.renderer.focus(tile, Math.max(this.renderer.zoom, 8));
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
    if (this.session) this.acc += dt;
    else if (this._speed > 0 && !(this.tutorial && g.phase === 'spawn')) {
      this.acc += dt * this._speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < 8 * this._speed) {
        g.update();
        this.history.record();
        this.acc -= TICK_MS;
        steps++;
      }
      if (this.acc > TICK_MS * 4) this.acc = 0;
    }
    this.drainEvents();
    if (!this.store.get().end) {
      this.updatePreview();
      this.renderer.draw(this._speed > 0 ? Math.min(1, this.acc / TICK_MS) : 0);
      this.syncCompass();
    }
    if (now - this.lastHud > 200) {
      this.lastHud = now;
      this.publish();
    }
  }

  private drainEvents(): void {
    const g = this.game;
    const r = this.renderer;
    let impacts: Set<string> | undefined;
    for (const e of g.events) {
      if (e.kind === 'launch' || e.kind === 'response') {
        if (e.owner === g.human.id) sound.play(e.kind === 'launch' && e.nuke === 'strategic' ? 'launchH' : e.kind);
        else if (e.target === g.human.id) sound.play(e.kind === 'launch' ? 'alert' : 'response');
      } else if (e.kind === 'frontLoss') {
        if (e.lost && (e.attacker === g.human.id || e.owner === g.human.id))
          r.addFloat(e.tile % g.w, Math.floor(e.tile / g.w), '−' + fmt(e.lost) + ' au front', '#ffb58c');
      } else if (e.kind === 'arrival' && e.owner === g.human.id) sound.play('arrival');
      else if (e.kind === 'complete' && e.owner === g.human.id) {
        sound.play('complete');
        r.addFloat(e.tile % g.w, Math.floor(e.tile / g.w), 'Niv. ' + e.level, '#8af6d6');
      } else if (e.kind === 'explosion') {
        // Les dégâts sont individuels, un seul nuage suffit pour les impacts simultanés au même endroit.
        const key = e.x + ',' + e.y + ',' + e.nuke;
        impacts ??= new Set();
        if (impacts.has(key)) continue;
        impacts.add(key);
        sound.play(e.nuke === 'strategic' ? 'impactH' : 'impact');
        r.addEffect('explosion', e.x, e.y, e.r, e.nuke, e.missile);
      } else if (e.kind === 'intercept') {
        sound.play('intercept');
        r.addEffect('intercept', e.x, e.y, 0, undefined, e.missile);
      } else if (e.kind === 'shot') r.addShot(e.x1, e.y1, e.x2, e.y2, e.sunk);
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
      actions: stable(s.actions, buildActions(g, s.actions.salvo)),
      market: s.marketOpen ? stable(s.market, buildMarket(g)) : s.market,
    };
    const tip = this.currentTip();
    if (!deepEqual(tip, s.tip)) patch.tip = tip;
    this.store.set(patch);
    sound.scene(this._speed === 0 || g.phase === 'ended', !!patch.top?.onMe || !!patch.res?.attacks.some((a) => a.kind === 'incoming'));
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
        title: win ? 'Victoire' : 'Défaite',
        text: g.relayWin ? (w?.name ?? 'Une nation') + ` a tenu le réseau pendant ${HOLD_SECONDS} secondes.` : win
          ? `Votre nation est la dernière en jeu.`
          : `${w?.name ?? 'Un adversaire'} est la dernière nation debout.`,
      };
    } else if (!h.alive && !this.defeatShown && g.phase === 'play') {
      this.defeatShown = true;
      const killer = g.players[h.eliminatedBy];
      end = { win: false, title: 'Défaite', text: `Votre nation a été anéantie${killer ? ` par ${killer.name}` : ''} après ${time}.` };
    }
    if (end) {
      this.history.record(true);
      sound.play(end.win ? 'win' : 'loss');
      this.setMode({ kind: 'none' });
      this.radio?.close();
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
    // La mini-carte garde sa place pendant le placement pour éviter un saut au départ.
    const mini = rect('mini-map');
    const mapInset = mini && window.innerWidth >= 640 && window.innerHeight > 550
      ? Math.round(window.innerWidth - mini.left + 8) : 0;
    const bottom = rect('bottombar');
    // Ouvrir une visée ou un aperçu de traversée ne doit pas décaler la case sous le pointeur.
    const top = document.querySelector('#topcenter .objectives')?.getBoundingClientRect() ?? rect('topcenter');
    const next = {
      top: Math.round(Math.max(56, top ? top.bottom + 6 : 0)),
      right: wide && right && right.width > 0 ? Math.round(window.innerWidth - right.left + 8) : mapInset,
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
    this.listen(c, 'pointerdown', (e: PointerEvent) => { this.touch = e.pointerType === 'touch'; });
    this.listen(c, 'mousedown', (e: MouseEvent) => {
      // Le clic gauche qui ferme le menu contextuel ne fait que le fermer : pas d'attaque sur la tuile dessous.
      const dismissRadio = this.radio?.get().mode === 'open';
      this.swallowClick = e.button === 0 && (!!this.store.get().ctx || dismissRadio);
      if (dismissRadio) this.radio?.close();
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
      const tile = e.target === c ? this.renderer.screenToTile(e.clientX, e.clientY, this.mode.kind === 'none') : -1;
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
      if (!d.dragging && !d.rotating && !this.swallowClick && e.button === 0 && e.target === c) this.onClick(this.renderer.screenToTile(e.clientX, e.clientY, this.mode.kind === 'none'), e.shiftKey);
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
    const clearHover = () => {
      this.renderer.hoverTile = -1;
      if (this.store.get().tip) this.set({ tip: null });
    };
    this.cleanups.push(bindMapGestures(c, document.getElementById('hud'), this.renderer, () => {
      this.hideCtx();
      if (this.radio?.get().mode === 'open') this.radio.close();
      clearHover();
    }));
    this.listen(c, 'mouseleave', clearHover);
    this.listen(window, 'keydown', (e: KeyboardEvent) => this.onKey(e));
    // Fenêtre qui perd le focus pendant un glisser : on n'attend pas un mouseup qui ne viendra pas.
    this.listen(window, 'blur', () => {
      this.drag.down = false;
    });
  }

  /** Clic droit sans déplacement : annule l'action en cours, sinon ouvre le menu contextuel. */
  private rightClick(x: number, y: number): void {
    if (this.radio?.get().mode === 'pick') return this.radio.open();
    if (this.mode.kind !== 'none') {
      this.setMode({ kind: 'none' });
      return;
    }
    this.openCtx(this.renderer.screenToTile(x, y, true), x, y);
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
    if (this.store.get().end || e.isComposing) return;
    if (this.radio && this.radio.get().mode !== 'closed' && e.key === 'Escape') {
      e.preventDefault();
      return this.radio.get().mode === 'pick' ? this.radio.open() : this.radio.close();
    }
    const target = e.target as HTMLElement;
    if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA') return;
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
      if (!busy && this.store.get().manage) this.toggleSites();
      else if (!busy) this.togglePause();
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
    if (this.radio && !e.altKey && k === 'r' && !this.store.get().connection) {
      e.preventDefault();
      if (!this.game.human.alive || this.game.phase === 'ended') return;
      if (this.radio.get().mode !== 'closed') return this.radio.close();
      const owner = this.game.owner[this.renderer.hoverTile];
      this.hideCtx();
      return this.radio.open(this.radio.contact(owner) ? owner : undefined);
    }
    if (this.radio && this.radio.get().mode !== 'closed') return;
    if (k === 'u' && !e.altKey && this.mode.kind === 'nuke') {
      e.preventDefault();
      return this.cycleArc();
    }
    if (k === 'u' && !e.altKey && this.mode.kind === 'none' && this.game.phase === 'play') {
      const tile = this.store.get().ctx?.info.tile ?? this.renderer.hoverTile;
      if (tile >= 0) this.quickUpgrade(tile);
      return;
    }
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
    if (k === 'i' && this.game.phase === 'play') this.toggleSites();
    else if (k === 'g') this.toggleMap();
    else if (k === 'b') this.selectFleet();
    else if (k === 'p') this.setSpeed(this._speed === 0 ? 1 : 0);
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
  toggleMap(): void {
    flushSync(() => this.set({ wideMap: !this.store.get().wideMap }));
    this.updateInsets(true);
    this.renderer.fit();
  }

  resetNorth(): void {
    this.renderer.resetOrientation();
  }

  setRatio(r: number): void {
    this.routeTile = -1;
    this.ratio = Math.max(0.05, Math.min(1, Math.round(r * 20) / 20));
    this.set({ ratio: this.ratio });
  }

  private connect(ws: WebSocket): void {
    const sync = new Lockstep(this.game);
    let failed = false;
    const stop = (reason: string) => {
      if (failed || this.disposed) return;
      failed = true;
      this.radio?.close();
      this.set({ connection: reason });
      ws.close();
    };
    ws.onclose = () => {
      if (this.game.phase !== 'ended') stop('Connexion perdue. L’IA reprend votre nation.');
    };
    ws.onmessage = ({ data }) => {
      const msg: Message | RadioMessage | RadioError | ReportAck = JSON.parse(data);
      if (msg.kind === 'radio' || msg.kind === 'radioError') return this.radio?.receive(msg);
      if (msg.kind === 'reportAck') return this.radio?.acknowledge(msg);
      if (msg.kind === 'error') return stop(msg.reason);
      if (failed || msg.kind !== 'frame') return;
      const g = this.game;
      const result = sync.receive(msg, (r) => this.pending.shift()?.(r));
      if (result === 'gap') return stop('Synchronisation interrompue au tour ' + msg.tick + '.');
      if (result === 'diverged') return stop('Désynchronisation au tour ' + msg.tick + '. Actualisez le jeu avant de relancer une partie.');
      if (result === 'recovered') {
        this.history.reset();
        this.renderer.resync();
        this.routeTile = -1;
        this.toast('Partie resynchronisée', true);
      }
      this.history.record();
      this.acc = 0;
      if (this.store.get().connection) this.set({ connection: '' });
      this.drainEvents();
      if (msg.orders.length || result === 'recovered' || g.phase === 'ended') this.refresh();
    };
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ kind: 'ready', hash: fingerprint(this.game) }));
    else stop('Connexion au salon perdue.');
  }

  order(cmd: Command, success?: string, callback?: (r: ReturnType<typeof execute>) => void): void {
    const done = (r: ReturnType<typeof execute>) => {
      this.report(r, success);
      if (!r.ok) sound.play('fail');
      else if (r.naval || cmd.kind === 'sail' || cmd.kind === 'cruiser' || cmd.kind === 'boat' || cmd.kind === 'redirect') sound.play('sail');
      else if (cmd.kind === 'attack' || cmd.kind === 'counter') sound.play('march');
      else if (cmd.kind === 'trade') sound.play('trade');
      else if (cmd.kind === 'build' || cmd.kind === 'upgrade') sound.play('build');
      if (r.ok) callback?.(r);
    };
    if (this.session) {
      if (this.game.phase === 'ended') return;
      if (this.session.ws.readyState !== WebSocket.OPEN || this.store.get().connection) return;
      this.pending.push(done);
      this.session.ws.send(JSON.stringify(cmd));
    } else {
      done(execute(this.game, this.game.human.id, cmd));
      this.refresh();
    }
  }

  setSpeed(s: number): void {
    if (!this.session) this.speed = s;
  }

  startPlay(): void {
    if (this.session || this.game.phase !== 'spawn') return;
    this.game.startPlay();
    if (this.tutorial) {
      this.tutorialStartTiles = this.game.human.tiles;
      this.game.human.credits += 1800;
      this.game.human.metal += 60;
      this.focusHome();
    }
    this.refresh();
  }

  setMarket(open: boolean): void {
    if (open === this.store.get().marketOpen) return;
    this.set({ marketOpen: open, market: open ? buildMarket(this.game) : null });
  }

  trade(res: MarketRes, qty: number): void {
    this.order({ kind: 'trade', res, qty }, undefined, (r) => {
      this.toast((qty > 0 ? 'Acheté ' : 'Vendu ') + Math.abs(qty) + ' ' + MARKET[res].name + ' pour ' + fmt(r.credits ?? 0) + ' crédits', true);
    });
  }

  private overlayOpen(): boolean {
    return this.store.get().overlay !== 'none';
  }

  private setOverlay(o: Overlay): void {
    const was = this.overlayOpen();
    const now = o !== 'none';
    if (!was && now) {
      this.radio?.close();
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

  selectFleet(id?: number): void {
    if (this.game.phase !== 'play' || !this.game.human.alive) return;
    if (this.mode.kind === 'fleet' && this.mode.id === id) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'fleet', id });
  }

  selectBuild(t: BuildingType): void {
    if (this.mode.kind === 'build' && this.mode.type === t) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'build', type: t });
  }

  setSalvo(count: number): void {
    if (!validSalvo(count)) return;
    this.hideCtx();
    this.set({ actions: buildActions(this.game, count) });
    this.updatePreview();
  }

  private arc: Arc = 'standard';

  cycleArc(): void {
    if (this.mode.kind !== 'nuke') return;
    this.arc = ARCS[(ARCS.indexOf(this.arc) + 1) % ARCS.length];
    this.mode = { ...this.mode, arc: this.arc };
    this.set({ mode: this.mode });
    sound.play('arc');
    this.updatePreview();
  }

  confirmTouchAim(): void {
    const { touchAim: tile, actions } = this.store.get();
    const m = this.mode;
    if (m.kind !== 'nuke' || tile < 0) return;
    this.order({ kind: 'launch', type: m.type, tile, count: actions.salvo, arc: m.arc }, undefined, () => {
      this.renderer.hoverTile = -1;
      this.setMode({ kind: 'none' });
    });
  }

  selectNuke(n: NukeType): void {
    if (this.mode.kind === 'nuke' && this.mode.type === n) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'nuke', type: n, arc: this.arc });
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.renderer.selectedCruiser = m.kind === 'fleet' ? m.cruiser ?? null : null;
    this.routeTile = -1;
    this.renderer.seaPreview = null;
    if (m.kind === 'none') this.renderer.preview = { kind: 'none' };
    this.set({ mode: m, touchAim: -1, modeWhy: '', voyageSeconds: null, tip: null });
  }

  respondAlliance(other: number, accept: boolean): void {
    this.order({ kind: 'respond', other, accept });
  }

  requestAlliance(other: number): void {
    this.order({ kind: 'request', other }, 'Demande envoyée');
  }

  renewAlliance(other: number): void {
    this.order({ kind: 'request', other }, 'Prolongation proposée');
  }

  breakAlliance(other: number): void {
    this.order({ kind: 'break', other });
  }

  aidAlly(other: number, res: AidKind): void {
    this.order({ kind: 'aid', other, res });
  }

  toggleSites(): void {
    this.set({ manage: !this.store.get().manage });
  }

  quickUpgrade(tile: number): void {
    const g = this.game;
    const site = g.structById.get(g.surfStruct[tile]);
    if (!site || site.owner !== g.human.id) return;
    const check = g.canUpgrade(site.owner, site.id);
    if (!check.ok) return this.report(check);
    this.hideCtx();
    this.order({ kind: 'upgrade', id: site.id }, BUILDINGS[site.type].name + ' · niveau ' + (site.level + 1) + ' en chantier');
  }

  private onClick(tile: number, shift: boolean): void {
    if (this.radio?.get().mode === 'pick') {
      if (tile >= 0) this.radio.set({ mode: 'open', tile, unread: 0 });
      return;
    }
    const g = this.game;
    if (tile < 0) return;
    if (g.phase === 'spawn') return this.order({ kind: 'spawn', tile });
    const m = this.mode;
    const clear = () => { if (!shift && m === this.mode) this.setMode({ kind: 'none' }); };
    if (m.kind === 'fleet') {
      if (m.cruiser) return this.order({ kind: 'sail', id: m.cruiser, tile }, 'Cap confirmé', () => this.setMode({ kind: 'none' }));
      if (m.id !== undefined) return this.order({ kind: 'redirect', id: m.id, tile }, 'Nouveau cap', () => this.setMode({ kind: 'none' }));
      return this.order({ kind: 'boat', tile, ratio: this.ratio }, 'Flotte en route', clear);
    }
    if (m.kind === 'build') return this.order({ kind: 'build', type: m.type, tile }, BUILDINGS[m.type].name + ' en construction', clear);
    if (m.kind === 'nuke') {
      if (this.touch) {
        this.set({ touchAim: tile });
        this.updatePreview();
        return;
      }
      const count = this.store.get().actions.salvo;
      return this.order({ kind: 'launch', type: m.type, tile, count, arc: m.arc }, undefined, () => {
        if (!shift) this.renderer.hoverTile = -1;
        clear();
      });
    }
    const target = g.owner[tile];
    if (target === g.human.id) {
      if (shift && g.surfStruct[tile] >= 0) return this.quickUpgrade(tile);
      if (g.surfStruct[tile] >= 0) this.openCtx(tile, this.mouse.x, this.mouse.y);
      return;
    }
    if (!g.isLand(tile)) {
      let nearest = 16;
      let id: number | undefined;
      let cruiser: number | undefined;
      for (const boat of [...g.cruisers, ...g.boats]) {
        if (boat.owner !== g.human.id || ('returning' in boat && boat.returning)) continue;
        const pos = g.boatPos(boat);
        const point = this.renderer.tileToScreen(Math.round(pos.y) * g.w + Math.round(pos.x));
        if (!point) continue;
        const d = Math.hypot(point.x - this.mouse.x, point.y - this.mouse.y);
        if (d < nearest) { nearest = d; id = boat.id; cruiser = 'port' in boat ? id : undefined; }
      }
      if (cruiser) return this.setMode({ kind: 'fleet', cruiser });
      if (id !== undefined) this.selectFleet(id);
      return;
    }
    const troops = Math.floor(g.human.troops * this.ratio);
    this.order({ kind: 'attack', tile, ratio: this.ratio }, undefined, (r) => {
      if (r.naval) this.toast(this.fleetText(target, troops), true);
    });
  }

  retreat(id: number): void {
    const boat = this.game.boats.some((b) => b.id === id);
    this.order({ kind: 'retreat', id }, boat ? 'La flotte fait demi-tour' : 'Retraite · les survivants sont de nouveau disponibles');
  }

  private fleetText(target: number, troops: number): string {
    const p = this.game.players[target];
    return `⛵ Flotte envoyée vers ${p ? p.name : 'les terres neutres'} (${fmt(troops)} soldats)`;
  }

  private sendFleet(tile: number): void {
    const g = this.game;
    const troops = Math.floor(g.human.troops * this.ratio);
    this.order({ kind: 'boat', tile, ratio: this.ratio }, this.fleetText(g.owner[tile], troops));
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
      add(emo('📍'), 'Démarrer ici', '', { ok: g.isLand(tile) }, () => this.order({ kind: 'spawn', tile }));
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
          if (border) add(emo('⚔'), `${o ? 'Attaquer' : 'Coloniser'} ${name}`, troops, { ok: true }, () => this.order({ kind: 'attack', tile, ratio: this.ratio }));
          const active = g.attacks.find((a) => a.attacker === me && a.target === o);
          if (active) add(emo('↶'), o ? 'Battre en retraite' : 'Arrêter l’expansion',
            fmt(active.troops) + ' engagées', { ok: true }, () => this.retreat(active.id));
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
            add(ally, 'Accepter la prolongation', `reste ${left}`, { ok: true }, () => this.respondAlliance(o, true));
          } else if (g.canRenewAlliance(me, o)) {
            add(ally, "Prolonger l'alliance", `reste ${left}`, g.canRequestAlliance(me, o), () =>
              this.order({ kind: 'request', other: o }, `Prolongation proposée à ${other.name}`),
            );
          }
          add(emo('💔'), "Rompre l'alliance", `traître ${Math.round(TRAITOR_SECONDS / 60)} min`, { ok: true }, () => this.breakAlliance(o), true);
        } else if (incoming) {
          add(ally, "Accepter l'alliance", `${Math.round(ALLIANCE_SECONDS / 60)} min`, { ok: true }, () => this.respondAlliance(o, true));
          add(emo('✖'), "Refuser l'alliance", '', { ok: true }, () => this.respondAlliance(o, false));
        } else {
          add(ally, 'Proposer une alliance', `${Math.round(ALLIANCE_SECONDS / 60)} min`, g.canRequestAlliance(me, o), () =>
            this.order({ kind: 'request', other: o }, `Demande d'alliance envoyée à ${other.name}`),
          );
        }
      }
      const site = g.structById.get(g.surfStruct[tile]);
      if (site && o === me) {
        if (site.type === 'port' && site.progress >= 1) {
          const ship = g.cruisers.find(c => c.port === site.id && c.owner === me);
          if (ship) add(emo('⚓'), 'Déplacer le croiseur', ship.hp + '/' + CRUISER.hp + ' PV', { ok: true }, () =>
            this.setMode({ kind: 'fleet', cruiser: ship.id }));
          else add(emo('⚓'), 'Créer un croiseur', costStr(CRUISER.credits, CRUISER.metal, 0), g.canCommission(me, site.id), () =>
            this.order({ kind: 'cruiser', id: site.id }, 'Croiseur en service', () => {
              const c = g.cruisers.find(c => c.port === site.id && c.owner === me);
              if (c) this.setMode({ kind: 'fleet', cruiser: c.id });
            }));
        }
        if (site.level < maxLevel(site.type)) {
          const cost = upgradeCost(site);
          add(emo('↑'), 'Améliorer au niveau ' + (site.level + 1), costStr(cost.credits, cost.metal, 0), g.canUpgrade(me, site.id),
            () => this.order({ kind: 'upgrade', id: site.id }, 'Amélioration lancée'));
        }
        add(emo('⌖'), 'Inspecter en 3D', 'Zoom', { ok: true }, () => this.renderer.focus(tile, 55));
      } else if (o === me) {
        for (const t of BUILDING_TYPES) {
          const c = g.buildCost(me, t);
          add(img(buildingIconUrl(t, color, 20)), BUILDINGS[t].name, costStr(c.credits, c.metal, 0), g.canBuild(me, t, tile), () =>
            this.order({ kind: 'build', type: t, tile }, `${BUILDINGS[t].name} en construction`),
          );
        }
      }
      sep();
      for (const n of NUKE_TYPES) {
        const d = NUKES[n];
        const { salvo: count, nuke } = this.store.get().actions;
        const cost = nuke[n];
        add(img(nukeIconUrl(n, 20)), count > 1 ? d.name + ' ×' + count : d.name,
          costStr(cost.credits, cost.metal, cost.uranium), g.canLaunch(me, n, tile, count),
          () => this.order({ kind: 'launch', type: n, tile, count, arc: this.arc }));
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
    const relay = g.relays.indexOf(tile);
    if (relay >= 0) rows.push({ emo: '◇', text: 'Relais ' + 'ABC'[relay] });
    if (!g.isLand(tile)) for (const ship of g.cruisers) {
      const pos = g.boatPos(ship);
      if (Math.hypot(pos.x - tile % g.w, pos.y - Math.floor(tile / g.w)) <= 2.5)
        rows.push({ text: 'Croiseur · ' + g.players[ship.owner]!.name + ' · ' + ship.hp + '/' + CRUISER.hp + ' PV' +
          (ship.owner === g.human.id ? ' · Cliquer pour déplacer' : '') });
    }
    if (g.enclaves.owner[tile]) rows.push({ text: 'Enclave · coût de conquête réduit de 55 %' });
    if (g.scars[tile] > 80) rows.push({ emo: '◉', text: 'Cratère' });
    if (g.map.terrain[tile] === Terrain.Mountains)
      rows.push({ text: 'Coût de conquête × ' + TERRAIN_COST[Terrain.Mountains].toLocaleString('fr-FR') + ' par rapport à la plaine' });
    if (g.map.terrain[tile] === Terrain.Forest && g.rad[tile] <= 0.3 && !g.scars[tile] && g.surfStruct[tile] < 0)
      rows.push({ text: !g.hasTrees(tile) ? 'Parcelle rasée · les arbres repoussent' :
        g.felled[tile] ? 'Forêt éclaircie par la coupe · encore productive' : 'Forêt productive · crédits, bois et chantiers accélérés' });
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
        rows.push({ img: buildingIconUrl(s.type, owner?.cssColor, 16), text: `${BUILDINGS[s.type].name} · niv. ${s.level}${s.progress < 1 ? ` (${Math.round(s.progress * 100)} %)` : ''}` });
        if (s.upgrade !== null) rows.push({ emo: '↑', text: 'Amélioration · ' + Math.floor(s.upgrade * 100) + ' %' });
        else if (s.owner === g.human.id && s.level < maxLevel(s.type) && s.progress >= 1) {
          const cost = upgradeCost(s);
          rows.push({ emo: '↑', text: BENEFIT[s.type] + ' · ' + cost.seconds + ' s de base' });
          rows.push({ text: costStr(cost.credits, cost.metal, 0) + ' · U ou Maj + clic pour améliorer' });
        }
        if (s.type === 'city') {
          rows.push({ text: CITY_RANKS[s.level - 1] + ' · +' + cityIncome(s.level) + ' crédits/s de base · +' + fmt(cityCapacity(s.level)) + ' places' });
        } else if (s.type === 'amd' && s.progress >= 1) {
          rows.push({ text: 'Rayon ' + samRadius(s.level) + ' · plafond ' + samHeight(s.level) + ' · ' + s.siloStock + '/' + samCharges(s.level) + ' charges'
            + (s.cooldown ? ' · suivante dans ' + Math.ceil(s.cooldown / TPS) + ' s' : '') });
        } else if (s.type === 'silo') {
          const next = s.cooldown ? ` · +1 dans ${Math.ceil(s.cooldown / TPS)} s` : '';
          const state = s.progress < 1 ? 'en construction' : `${s.siloStock}/${SILO_CAPACITY} tirs${next}`;
          rows.push({ emo: '🚀', text: `Silo : ${state}` });
        } else if (s.type === 'port' && s.progress >= 1 && s.owner === g.human.id) {
          const c = g.cruisers.find(v => v.port === s.id && v.owner === s.owner);
          rows.push({ text: c ? 'Déplacer le croiseur · ' + c.hp + '/' + CRUISER.hp + ' PV' : 'Cliquer pour créer un croiseur' });
        } else if (s.type === 'battery' && s.progress >= 1) {
          rows.push({ emo: '🎯', text: 'Portée ' + batteryRange(s.level) + ' cases · ' + (s.cooldown ? (s.cooldown / TPS).toFixed(1) + ' s' : 'prête') });
        }
      }
    }
    const badges: TileInfo['badges'] = [];
    let foot = '';
    if (p && p.id !== g.human.id) {
      if (g.areAllied(g.human.id, p.id)) badges.push({ kind: 'ally', text: `🤝 Allié (${clock((g.allianceEnd(g.human.id, p.id) - g.tick) / TPS)})` });
      if (g.isTraitor(p.id)) badges.push({ kind: 'traitor', text: `💔 Traître (${clock((p.traitorUntil - g.tick) / TPS)})` });
      foot = `Total ${fmt(g.totalTroops(o))} · Défense ${fmt(p.troops)} · ${((p.tiles / g.map.landTiles) * 100).toFixed(1)} % des terres`;
    }
    if (g.phase === 'play' && g.human.alive && this.mode.kind === 'none' && g.isLand(tile) && o !== g.human.id && !g.areAllied(g.human.id, o)) {
      const active = g.attacks.find((a) => a.attacker === g.human.id && a.target === o);
      const sent = Math.floor(g.human.troops * this.ratio);
      rows.push({ text: `Envoi ${fmt(sent)} · Restent en défense ${fmt(g.human.troops - sent)}` });
      if (active) rows.push({ text: `${fmt(active.troops)} au front · Clic droit pour la retraite` });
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
    if (this.radio && this.radio.get().mode !== 'closed') return null;
    if (this.mode.kind === 'nuke' || this.mode.kind === 'fleet' || tile < 0 || this.drag.dragging || this.drag.rotating || this.store.get().ctx || this.overlayOpen()) return null;
    return this.tileInfo(tile);
  }

  private updateTip(): void {
    const tip = this.currentTip();
    if (!deepEqual(tip, this.store.get().tip)) this.set({ tip });
  }

  private routeTile = -1;
  private routeTick = -1;
  private lastRouteCheck = 0;

  private updatePreview(): void {
    const g = this.game;
    const m = this.mode;
    if (m.kind !== 'none' && this.renderer.hoverTile >= 0)
      this.renderer.hoverTile = this.renderer.screenToTile(this.mouse.x, this.mouse.y);
    const pinned = this.store.get().touchAim;
    const tile = m.kind === 'nuke' && pinned >= 0 ? pinned : this.renderer.hoverTile;
    const me = g.human.id;
    if (m.kind === 'fleet' && m.cruiser && !g.cruisers.some(c => c.id === m.cruiser && c.owner === me)) return this.setMode({ kind: 'none' });
    if (m.kind === 'fleet' && m.id !== undefined && !g.boats.some((b) => b.id === m.id && !b.returning)) return this.setMode({ kind: 'none' });
    if (m.kind === 'none' || tile < 0) {
      this.routeTile = -1;
      this.renderer.seaPreview = null;
      // Garder les portées visibles dès la sélection (y compris sur écran tactile).
      this.renderer.preview = m.kind === 'nuke' ? { ...m, count: this.store.get().actions.salvo, tile: -1, radius: NUKES[m.type].radius, ok: false }
        : m.kind === 'build' ? { kind: 'build', type: m.type, tile: -1, radius: BUILDINGS[m.type].radius ?? 0, ok: false }
        : { kind: 'none' };
      if (this.store.get().modeWhy || this.store.get().voyageSeconds) this.set({ modeWhy: '', voyageSeconds: null });
      return;
    }
    let why = '';
    let voyageSeconds = null;
    if (m.kind === 'fleet') {
      this.renderer.preview = { kind: 'none' };
      if (m.cruiser) {
        this.renderer.seaPreview = null;
        const reason = g.isLand(tile) ? 'Choisissez une case en mer' : '';
        if (this.store.get().modeWhy !== reason) this.set({ modeWhy: reason });
        return;
      }
      // Limiter la recherche de chemin pendant les mouvements rapides du curseur.
      const now = performance.now();
      if (this.routeTile === tile && g.tick - this.routeTick < 5) return;
      if (this.routeTile >= 0 && now - this.lastRouteCheck < 80) return;
      this.routeTile = tile;
      this.routeTick = g.tick;
      this.lastRouteCheck = now;
      const route = g.canSendBoat(me, tile, m.id);
      if (route.path && (m.id || Math.floor(g.human.troops * this.ratio) >= BOAT_MIN_TROOPS)) {
        this.renderer.seaPreview = route.path;
        voyageSeconds = Math.max(1, Math.ceil((route.path.length - 1) / BOAT_SPEED));
      } else {
        this.renderer.seaPreview = null;
        why = route.reason ?? 'Minimum ' + BOAT_MIN_TROOPS + ' troupes';
      }
    } else if (m.kind === 'build') {
      const r = g.canBuild(me, m.type, tile);
      this.renderer.preview = { kind: 'build', tile, radius: BUILDINGS[m.type].radius ?? 0, ok: r.ok, type: m.type };
      why = r.ok ? '' : (r.reason ?? 'Impossible ici');
    } else {
      const r = g.canLaunch(me, m.type, tile, this.store.get().actions.salvo);
      this.renderer.preview = { ...m, count: this.store.get().actions.salvo, tile, radius: NUKES[m.type].radius, ok: r.ok };
      why = r.ok ? '' : (r.reason ?? 'Impossible');
      if (r.ok) {
        const [site] = g.salvoSources(me, tile, this.store.get().actions.salvo);
        const distance = Math.hypot(tile % g.w - site.x, Math.floor(tile / g.w) - site.y);
        voyageSeconds = Math.max(1, Math.ceil(distance * TPS / NUKES[m.type].speed)) / TPS;
      }
    }
    const state = this.store.get();
    if (why !== state.modeWhy || voyageSeconds !== state.voyageSeconds) this.set({ modeWhy: why, voyageSeconds });
  }
}
