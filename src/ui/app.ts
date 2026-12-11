import {
  BUILDINGS, NUKES, NUKE_TYPES, Res, SURFACE_BUILDINGS, TERRAIN_NAMES, TICK_MS, TPS, UNDERGROUND_BUILDINGS,
  TUNNEL_COST_CREDITS, TUNNEL_COST_METAL, TUNNEL_MAX, VICTORY_SHARE,
} from '../game/constants';
import type { BuildingType, NukeType } from '../game/constants';
import { Game } from '../game/game';
import type { GameOptions, Result } from '../game/game';
import { Renderer, fmt } from '../render/renderer';

type Mode =
  | { kind: 'none' }
  | { kind: 'build'; type: BuildingType }
  | { kind: 'nuke'; type: NukeType }
  | { kind: 'tunnel' };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class App {
  game: Game;
  renderer: Renderer;
  canvas = $<HTMLCanvasElement>('game');
  mode: Mode = { kind: 'none' };
  ratio = 0.4;
  speed = 1;
  private acc = 0;
  private last = performance.now();
  private lastHud = 0;
  private mouse = { x: 0, y: 0, down: false, dragging: false, sx: 0, sy: 0, camX: 0, camY: 0 };
  private endShown = false;
  private defeatShown = false;
  private actionButtons = new Map<string, HTMLButtonElement>();

  constructor(opts: GameOptions) {
    this.game = new Game(opts);
    this.renderer = new Renderer(this.canvas, this.game);
    this.resize();
    this.renderer.fit();
    $('hud').classList.remove('hidden');
    this.buildActionBar();
    this.bindInput();
    requestAnimationFrame((t) => this.frame(t));
  }

  // ───────────────────────── boucle ─────────────────────────

  private frame(now: number): void {
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const g = this.game;
    if (this.speed > 0) {
      this.acc += dt * this.speed;
      let steps = 0;
      while (this.acc >= TICK_MS && steps < 8 * this.speed) {
        g.update();
        this.acc -= TICK_MS;
        steps++;
      }
      if (this.acc > TICK_MS * 4) this.acc = 0;
    }
    this.drainEvents();
    this.updatePreview();
    this.renderer.draw(this.speed > 0 ? Math.min(1, this.acc / TICK_MS) : 0);
    if (now - this.lastHud > 200) {
      this.lastHud = now;
      this.updateHud();
    }
    requestAnimationFrame((t) => this.frame(t));
  }

  private drainEvents(): void {
    const g = this.game;
    for (const e of g.events) {
      if (e.kind === 'explosion') this.renderer.addEffect('explosion', e.x, e.y, e.r, e.nuke);
      else if (e.kind === 'intercept') this.renderer.addEffect('intercept', e.x, e.y, 0);
      else if (e.kind === 'log') {
        if (e.to !== undefined && e.to !== g.human.id) continue;
        this.pushLog(e.text, e.color, e.important || e.to === g.human.id);
      }
    }
    g.events.length = 0;
  }

  private pushLog(text: string, color?: string, important?: boolean): void {
    const log = $('log');
    const div = document.createElement('div');
    div.className = 'msg' + (important ? ' important' : '');
    div.textContent = text;
    if (color) div.style.color = color;
    log.appendChild(div);
    while (log.children.length > 8) log.removeChild(log.firstChild!);
    setTimeout(() => (div.style.opacity = '0'), important ? 14000 : 9000);
    setTimeout(() => div.remove(), important ? 15000 : 10000);
  }

  toast(text: string, ok = false): void {
    const t = document.createElement('div');
    t.className = 't' + (ok ? ' ok' : '');
    t.textContent = text;
    $('toast').appendChild(t);
    setTimeout(() => t.remove(), 2300);
  }

  // ───────────────────────── entrées ─────────────────────────

  private resize(): void {
    this.renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
  }

  private bindInput(): void {
    const c = this.canvas;
    window.addEventListener('resize', () => this.resize());
    c.addEventListener('mousedown', (e) => {
      this.hideCtx();
      if (e.button !== 0 && e.button !== 1) return;
      const m = this.mouse;
      m.down = true;
      m.dragging = e.button === 1;
      m.sx = e.clientX;
      m.sy = e.clientY;
      m.camX = this.renderer.cam.x;
      m.camY = this.renderer.cam.y;
    });
    window.addEventListener('mousemove', (e) => {
      const m = this.mouse;
      m.x = e.clientX;
      m.y = e.clientY;
      if (m.down) {
        if (!m.dragging && Math.hypot(e.clientX - m.sx, e.clientY - m.sy) > 6) m.dragging = true;
        if (m.dragging) {
          this.renderer.cam.x = m.camX + (e.clientX - m.sx);
          this.renderer.cam.y = m.camY + (e.clientY - m.sy);
        }
      }
      this.renderer.hoverTile = e.target === c ? this.renderer.screenToTile(e.clientX, e.clientY) : -1;
      this.updateTooltip();
    });
    window.addEventListener('mouseup', (e) => {
      const m = this.mouse;
      if (!m.down) return;
      m.down = false;
      if (!m.dragging && e.button === 0 && e.target === c) this.onClick(this.renderer.screenToTile(e.clientX, e.clientY), e.shiftKey);
      m.dragging = false;
    });
    c.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.mode.kind !== 'none') {
        this.setMode({ kind: 'none' });
        return;
      }
      this.openCtx(this.renderer.screenToTile(e.clientX, e.clientY), e.clientX, e.clientY);
    });
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.renderer.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );
    c.addEventListener('mouseleave', () => {
      this.renderer.hoverTile = -1;
      $('tooltip').classList.add('hidden');
    });
    window.addEventListener('keydown', (e) => this.onKey(e));

    const ratio = $<HTMLInputElement>('ratio');
    ratio.addEventListener('input', () => {
      this.ratio = Number(ratio.value) / 100;
      $('ratio-val').textContent = ratio.value + '%';
    });
    $('btn-view').addEventListener('click', () => this.toggleView());
    for (const b of $('speed').querySelectorAll('button')) {
      b.addEventListener('click', () => this.setSpeed(Number((b as HTMLElement).dataset.speed)));
    }
    $('btn-start').addEventListener('click', () => this.game.startPlay());
    $('btn-continue').addEventListener('click', () => $('endscreen').classList.add('hidden'));
    $('btn-restart').addEventListener('click', () => location.reload());
  }

  private setSpeed(s: number): void {
    this.speed = s;
    for (const b of $('speed').querySelectorAll('button')) {
      b.classList.toggle('on', Number((b as HTMLElement).dataset.speed) === s);
    }
  }

  private onKey(e: KeyboardEvent): void {
    if ((e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'range') return;
    if (e.code === 'Tab') {
      e.preventDefault();
      this.toggleView();
      return;
    }
    if (e.code === 'Escape') {
      this.setMode({ kind: 'none' });
      this.hideCtx();
      return;
    }
    for (const t of [...SURFACE_BUILDINGS, ...UNDERGROUND_BUILDINGS]) {
      if (BUILDINGS[t].key === e.code) {
        this.selectBuild(t);
        return;
      }
    }
    if (e.code === 'Digit9') {
      this.selectTunnel();
      return;
    }
    const k = e.key.toLowerCase();
    for (const n of NUKE_TYPES) {
      if (NUKES[n].key === k) {
        this.selectNuke(n);
        return;
      }
    }
    if (k === 'p') this.setSpeed(this.speed === 0 ? 1 : 0);
    else if (k === ' ') {
      e.preventDefault();
      const h = this.game.human;
      if (h.labelTile >= 0) this.renderer.focus(h.labelTile, Math.max(this.renderer.cam.scale, 4));
    } else if (k === 'f') this.renderer.fit();
    else if (k === '+' || k === '=') this.adjustRatio(0.1);
    else if (k === '-') this.adjustRatio(-0.1);
  }

  private adjustRatio(d: number): void {
    this.ratio = Math.max(0.05, Math.min(1, Math.round((this.ratio + d) * 20) / 20));
    const pct = Math.round(this.ratio * 100);
    $<HTMLInputElement>('ratio').value = String(pct);
    $('ratio-val').textContent = pct + '%';
  }

  private toggleView(): void {
    this.setView(this.renderer.view === 'surface' ? 'underground' : 'surface');
  }

  private setView(v: 'surface' | 'underground'): void {
    this.renderer.setView(v);
    const b = $('btn-view');
    b.textContent = v === 'surface' ? '🌍 Surface' : '🕳️ Sous-sol';
    b.classList.toggle('under', v === 'underground');
  }

  private selectBuild(t: BuildingType): void {
    if (this.mode.kind === 'build' && this.mode.type === t) return this.setMode({ kind: 'none' });
    this.setView(BUILDINGS[t].layer);
    this.setMode({ kind: 'build', type: t });
  }

  private selectNuke(n: NukeType): void {
    if (this.mode.kind === 'nuke' && this.mode.type === n) return this.setMode({ kind: 'none' });
    this.setMode({ kind: 'nuke', type: n });
  }

  private selectTunnel(): void {
    if (this.mode.kind === 'tunnel') return this.setMode({ kind: 'none' });
    this.setView('underground');
    this.setMode({ kind: 'tunnel' });
  }

  private setMode(m: Mode): void {
    this.mode = m;
    const box = $('modebox');
    for (const [k, b] of this.actionButtons) {
      const sel =
        (m.kind === 'build' && k === 'b:' + m.type) || (m.kind === 'nuke' && k === 'n:' + m.type) || (m.kind === 'tunnel' && k === 'tunnel');
      b.classList.toggle('sel', sel);
    }
    if (m.kind === 'none') {
      box.classList.add('hidden');
      this.renderer.preview = { kind: 'none' };
      return;
    }
    box.classList.remove('hidden');
    const what =
      m.kind === 'build' ? `Construire : ${BUILDINGS[m.type].name}` : m.kind === 'nuke' ? `Cible pour : ${NUKES[m.type].name}` : 'Sortie du tunnel';
    box.textContent = `${what} — clic gauche pour valider, Maj pour enchaîner, clic droit / Échap pour annuler`;
  }

  private report(r: Result, okText?: string): void {
    if (!r.ok) this.toast(r.reason ?? 'Action impossible');
    else if (okText) this.toast(okText, true);
  }

  private exitNear(tile: number): number {
    const g = this.game;
    const x = tile % g.w;
    const y = (tile / g.w) | 0;
    for (const t of g.tunnels) {
      if (t.owner === g.human.id && t.done && Math.abs(t.tx - x) <= 2 && Math.abs(t.ty - y) <= 2) return t.id;
    }
    return -1;
  }

  private onClick(tile: number, shift: boolean): void {
    const g = this.game;
    if (tile < 0) return;
    if (g.phase === 'spawn') {
      this.report(g.chooseSpawn(g.human.id, tile));
      return;
    }
    const me = g.human.id;
    const m = this.mode;
    if (m.kind === 'build') {
      const r = g.build(me, m.type, tile);
      this.report(r, r.ok ? `${BUILDINGS[m.type].name} en construction` : undefined);
      if (r.ok && !shift) this.setMode({ kind: 'none' });
      return;
    }
    if (m.kind === 'nuke') {
      const r = g.launchNuke(me, m.type, tile);
      this.report(r);
      if (r.ok && !shift) this.setMode({ kind: 'none' });
      return;
    }
    if (m.kind === 'tunnel') {
      const r = g.digTunnel(me, tile);
      this.report(r, r.ok ? 'Creusement du tunnel lancé' : undefined);
      if (r.ok && !shift) this.setMode({ kind: 'none' });
      return;
    }
    const tid = this.exitNear(tile);
    if (tid >= 0) {
      this.report(g.tunnelAssault(me, tid, this.ratio));
      return;
    }
    if (!g.isLand(tile)) return;
    const target = g.owner[tile];
    if (target === me) return;
    this.report(g.attack(me, target, this.ratio));
  }

  // ───────────────────────── menu contextuel ─────────────────────────

  private hideCtx(): void {
    $('ctxmenu').classList.add('hidden');
  }

  private openCtx(tile: number, sx: number, sy: number): void {
    const g = this.game;
    const menu = $('ctxmenu');
    menu.innerHTML = '';
    if (tile < 0) return this.hideCtx();
    const me = g.human.id;
    const head = document.createElement('div');
    head.className = 'head';
    head.innerHTML = this.tileInfo(tile);
    menu.appendChild(head);

    const add = (label: string, sub: string, r: Result, fn: () => void) => {
      const b = document.createElement('button');
      b.innerHTML = `<span>${label}</span><small>${sub}</small>`;
      b.disabled = !r.ok;
      if (!r.ok && r.reason) b.title = r.reason;
      b.addEventListener('click', () => {
        fn();
        this.hideCtx();
      });
      menu.appendChild(b);
    };

    if (g.phase === 'spawn') {
      add('📍 Démarrer ici', '', { ok: g.isLand(tile) }, () => this.report(g.chooseSpawn(me, tile)));
    } else if (g.phase === 'play' && g.human.alive) {
      const tid = this.exitNear(tile);
      if (tid >= 0) add('⛏ Assaut souterrain', `${Math.round(this.ratio * 100)}% troupes`, { ok: true }, () => this.report(g.tunnelAssault(me, tid, this.ratio)));
      const o = g.owner[tile];
      if (g.isLand(tile) && o !== me) {
        const name = o ? esc(g.players[o]!.name) : 'terres neutres';
        add(`⚔ ${o ? 'Attaquer' : 'Coloniser'} ${name}`, `${fmt(g.human.troops * this.ratio)} troupes`, { ok: true }, () =>
          this.report(g.attack(me, o, this.ratio)),
        );
      }
      const layerTypes = this.renderer.view === 'surface' ? SURFACE_BUILDINGS : UNDERGROUND_BUILDINGS;
      if (o === me) {
        for (const t of layerTypes) {
          const c = g.buildCost(me, t);
          const r = g.canBuild(me, t, tile);
          add(`${BUILDINGS[t].icon} ${BUILDINGS[t].name}`, costStr(c.credits, c.metal, 0), r, () =>
            this.report(g.build(me, t, tile), `${BUILDINGS[t].name} en construction`),
          );
        }
      }
      if (this.renderer.view === 'underground') {
        const r = g.canDigTunnel(me, tile);
        const cost = r.length ? g.tunnelCost(r.length) : null;
        add('⛏ Creuser un tunnel ici', cost ? costStr(cost.credits, cost.metal, 0) : '', r, () =>
          this.report(g.digTunnel(me, tile), 'Creusement du tunnel lancé'),
        );
      }
      for (const n of NUKE_TYPES) {
        const d = NUKES[n];
        add(`${d.icon} ${d.name}`, costStr(d.credits, d.metal, d.uranium), g.canLaunch(me, n, tile), () => this.report(g.launchNuke(me, n, tile)));
      }
    }
    menu.classList.remove('hidden');
    $('tooltip').classList.add('hidden');
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.min(sx, window.innerWidth - rect.width - 8) + 'px';
    menu.style.top = Math.min(sy, window.innerHeight - rect.height - 8) + 'px';
  }

  private tileInfo(tile: number): string {
    const g = this.game;
    const o = g.owner[tile];
    const p = o ? g.players[o] : null;
    const terrain = TERRAIN_NAMES[g.map.terrain[tile]];
    const lines = [`<b style="color:${p ? p.cssColor : '#ccc'}">${p ? esc(p.name) : g.isLand(tile) ? 'Terres neutres' : 'Mer'}</b> · ${terrain}`];
    const sr = g.map.surfRes[tile];
    if (sr) lines.push(sr === Res.Metal ? '⚙ Gisement de métal' : '☢ Gisement d\'uranium');
    if (this.renderer.view === 'underground') {
      const dr = g.map.deepRes[tile];
      if (dr) lines.push(dr === Res.Metal ? '⚙ Filon profond de métal' : '☢ Filon profond d\'uranium');
    }
    if (g.rad[tile] > 0.03) lines.push(`☣ Radiation ${Math.round(g.rad[tile] * 100)} %`);
    const sid = this.renderer.view === 'underground' ? g.undStruct[tile] : g.surfStruct[tile];
    if (sid >= 0) {
      const s = g.structById.get(sid);
      if (s && (this.renderer.view === 'surface' || s.owner === g.human.id)) {
        lines.push(`${BUILDINGS[s.type].icon} ${BUILDINGS[s.type].name}${s.progress < 1 ? ` (${Math.round(s.progress * 100)} %)` : ''}`);
      }
    }
    if (p && p.id !== g.human.id) lines.push(`Troupes : ${fmt(p.troops)} · ${(p.tiles / g.map.landTiles * 100).toFixed(1)} % des terres`);
    return lines.join('<br>');
  }

  private updateTooltip(): void {
    const tip = $('tooltip');
    const tile = this.renderer.hoverTile;
    if (tile < 0 || this.mouse.dragging || !$('ctxmenu').classList.contains('hidden')) {
      tip.classList.add('hidden');
      return;
    }
    tip.innerHTML = this.tileInfo(tile);
    tip.classList.remove('hidden');
    tip.style.left = Math.min(this.mouse.x + 16, window.innerWidth - 290) + 'px';
    tip.style.top = Math.min(this.mouse.y + 16, window.innerHeight - 120) + 'px';
  }

  private updatePreview(): void {
    const g = this.game;
    const m = this.mode;
    const tile = this.renderer.hoverTile;
    const me = g.human.id;
    if (m.kind === 'none' || tile < 0) {
      this.renderer.preview = { kind: 'none' };
      return;
    }
    if (m.kind === 'build') {
      const d = BUILDINGS[m.type];
      this.renderer.preview = { kind: 'build', tile, radius: d.radius ?? 0, ok: g.canBuild(me, m.type, tile).ok, icon: d.icon };
    } else if (m.kind === 'nuke') {
      this.renderer.preview = { kind: 'nuke', tile, radius: NUKES[m.type].radius, ok: g.canLaunch(me, m.type, tile).ok };
    } else {
      const b = g.nearestBunker(me, tile);
      this.renderer.preview = { kind: 'tunnel', tile, from: b ? { x: b.x, y: b.y } : null, ok: g.canDigTunnel(me, tile).ok };
    }
  }

  // ───────────────────────── HUD ─────────────────────────

  private attacksHtml(): string {
    const g = this.game;
    const me = g.human.id;
    const rows: string[] = [];
    for (const a of g.attacks) {
      if (a.attacker === me) {
        const t = a.target ? g.players[a.target]!.name : 'Terres neutres';
        rows.push(`<div class="res-row"><span style="color:#7ee787">⚔ → ${esc(t)}</span><span>${fmt(a.troops)}</span></div>`);
      } else if (a.target === me) {
        rows.push(`<div class="res-row"><span style="color:#ff7b72">⚠ ← ${esc(g.players[a.attacker]!.name)}</span><span>${fmt(a.troops)}</span></div>`);
      }
    }
    return rows.length ? `<div class="bar" style="height:1px;margin:6px 0"></div>${rows.slice(0, 8).join('')}` : '';
  }

  private buildActionBar(): void {
    const bar = $('actions');
    bar.innerHTML = '';
    const mk = (key: string, icon: string, name: string, hotkey: string, title: string, onClick: () => void, cls = '') => {
      const b = document.createElement('button');
      b.className = 'act ' + cls;
      b.innerHTML = `<span class="key">${hotkey}</span><span class="ico">${icon}</span><span>${name}</span><span class="cost"></span>`;
      b.title = title;
      b.addEventListener('click', onClick);
      bar.appendChild(b);
      this.actionButtons.set(key, b);
    };
    const sep = () => {
      const s = document.createElement('div');
      s.className = 'sep';
      bar.appendChild(s);
    };
    for (const t of SURFACE_BUILDINGS) {
      const d = BUILDINGS[t];
      mk('b:' + t, d.icon, d.name.replace('Défense antimissile', 'Anti-missile').replace('Silo de surface', 'Silo'), d.hotkey, d.desc, () => this.selectBuild(t));
    }
    sep();
    for (const t of UNDERGROUND_BUILDINGS) {
      const d = BUILDINGS[t];
      mk('b:' + t, d.icon, d.name, d.hotkey, d.desc, () => this.selectBuild(t));
    }
    mk('tunnel', '🕳️', 'Tunnel', '9', `Creuse un tunnel depuis un bunker (max ${TUNNEL_MAX} tuiles), puis assaut surprise à la sortie.`, () =>
      this.selectTunnel(),
    );
    sep();
    for (const n of NUKE_TYPES) {
      const d = NUKES[n];
      mk('n:' + n, d.icon, d.name, d.key.toUpperCase(), d.desc, () => this.selectNuke(n), 'nuke');
    }
  }

  private updateHud(): void {
    const g = this.game;
    const h = g.human;
    const me = h.id;

    // Ressources
    const pctLand = (h.tiles / g.map.landTiles) * 100;
    $('res').innerHTML = `
      <div class="res-row"><span class="lbl">🪖 Troupes</span><span><b>${fmt(h.troops)}</b> / ${fmt(h.maxTroops)} <span class="inc">+${fmt(h.regen)}/s</span></span></div>
      <div class="bar"><div style="width:${Math.min(100, (h.troops / Math.max(1, h.maxTroops)) * 100)}%"></div></div>
      <div class="res-row"><span class="lbl">💰 Crédits</span><span><b>${fmt(h.credits)}</b> <span class="inc">+${h.incomeCredits.toFixed(0)}/s</span></span></div>
      <div class="res-row"><span class="lbl">⚙️ Métal</span><span><b>${fmt(h.metal)}</b> <span class="inc">+${h.incomeMetal.toFixed(1)}/s</span></span></div>
      <div class="res-row"><span class="lbl">☢️ Uranium</span><span><b>${fmt(h.uranium)}</b> <span class="inc">+${h.incomeUranium.toFixed(2)}/s</span></span></div>
      <div class="res-row"><span class="lbl">🗺️ Territoire</span><span><b>${pctLand.toFixed(1)} %</b> <span class="lbl">/ ${VICTORY_SHARE * 100} %</span></span></div>
      <div class="res-row"><span class="lbl">🛖 Abri</span><span>${Math.round(g.shelterFactor(me) * 100)} % · croissance ${Math.round(g.growthFactor(h) * 100)} %</span></div>
      ${this.attacksHtml()}`;

    // Barre du haut
    const secs = Math.floor(g.tick / TPS);
    const time = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    const winterPct = Math.min(100, g.winter * 3.5 / 0.7);
    const myMissiles = g.missiles.filter((m) => g.owner[m.ty * g.w + m.tx] === me && m.owner !== me).length;
    $('topbar').innerHTML = `<span>⏱ ${time}</span>
      <span class="winter" title="L'hiver nucléaire réduit croissance et revenus de tous. Les bunkers l'atténuent.">❄ Hiver nucléaire <span class="bar"><div style="width:${winterPct}%"></div></span> ${Math.round(Math.min(70, g.winter * 3.5))} %</span>
      <span>🚀 ${g.missiles.length} en vol${myMissiles ? ` · <b style="color:#ff7043">${myMissiles} sur vous !</b>` : ''}</span>`;

    // Classement
    const ranked = g.players.filter((p) => p !== null).sort((a, b) => b!.tiles - a!.tiles) as NonNullable<(typeof g.players)[number]>[];
    let rows = '';
    ranked.forEach((p, i) => {
      if (i >= 10 && p.id !== me) return;
      rows += `<tr class="${p.id === me ? 'me' : ''} ${p.alive ? '' : 'dead'}"><td>${i + 1}</td><td><span class="swatch" style="background:${p.cssColor}"></span>${esc(p.name)}</td><td>${((p.tiles / g.map.landTiles) * 100).toFixed(1)}%</td><td>${fmt(p.troops)}</td></tr>`;
    });
    $('leaderboard').innerHTML = `<table>${rows}</table>`;

    // Spawn
    const sb = $('spawnbox');
    if (g.phase === 'spawn') {
      sb.classList.remove('hidden');
      $('spawn-text').textContent = h.spawned
        ? `Point de départ choisi. Début dans ${Math.ceil(g.spawnTicks / TPS)} s (cliquez ailleurs pour changer).`
        : `Cliquez sur le continent pour choisir votre point de départ — ${Math.ceil(g.spawnTicks / TPS)} s`;
      $('btn-start').classList.toggle('hidden', !h.spawned);
    } else sb.classList.add('hidden');

    // Tunnels
    const myTunnels = g.tunnels.filter((t) => t.owner === me);
    const tp = $('tunnels');
    if (myTunnels.length) {
      tp.classList.remove('hidden');
      tp.innerHTML = '<b>⛏ Vos tunnels</b>';
      for (const t of myTunnels) {
        const row = document.createElement('div');
        row.className = 't-row';
        const target = g.players[g.owner[t.ty * g.w + t.tx]];
        const label = `→ ${target ? target.name : 'neutre'}`;
        if (t.done) {
          row.innerHTML = `<span>${esc(label)}</span>`;
          const b = document.createElement('button');
          b.textContent = `Assaut (${Math.round(this.ratio * 100)} %)`;
          b.addEventListener('click', () => this.report(g.tunnelAssault(me, t.id, this.ratio)));
          row.appendChild(b);
          const f = document.createElement('button');
          f.textContent = '👁';
          f.title = 'Centrer la vue';
          f.addEventListener('click', () => this.renderer.focus(t.ty * g.w + t.tx, Math.max(4, this.renderer.cam.scale)));
          row.appendChild(f);
        } else {
          row.innerHTML = `<span>${esc(label)}</span><span>${Math.round((t.progress / t.length) * 100)} %</span>`;
        }
        tp.appendChild(row);
      }
    } else tp.classList.add('hidden');

    // Boutons d'action
    for (const t of [...SURFACE_BUILDINGS, ...UNDERGROUND_BUILDINGS]) {
      const b = this.actionButtons.get('b:' + t)!;
      const c = g.buildCost(me, t);
      b.querySelector('.cost')!.textContent = costStr(c.credits, c.metal, 0);
      b.disabled = g.phase !== 'play' || h.credits < c.credits || h.metal < c.metal;
    }
    const tb = this.actionButtons.get('tunnel')!;
    tb.disabled = g.phase !== 'play' || g.builtCount(me, 'bunker') === 0;
    tb.querySelector('.cost')!.textContent = tb.disabled ? 'bunker requis' : `${TUNNEL_COST_CREDITS}💰${TUNNEL_COST_METAL}⚙️/case`;
    const silo = g.hasSilo(me);
    for (const n of NUKE_TYPES) {
      const d = NUKES[n];
      const b = this.actionButtons.get('n:' + n)!;
      b.querySelector('.cost')!.textContent = costStr(d.credits, d.metal, d.uranium);
      b.disabled = g.phase !== 'play' || !silo || h.credits < d.credits || h.metal < d.metal || h.uranium < d.uranium;
      b.title = silo ? d.desc : d.desc + ' (Silo requis)';
    }

    // Fin de partie
    if (g.phase === 'ended' && !this.endShown) {
      this.endShown = true;
      const win = g.winner === me;
      const w = g.players[g.winner];
      $('end-title').textContent = win ? '🏆 Victoire' : '☠ Défaite';
      $('end-text').textContent = win
        ? `Votre nation domine le monde après ${time}. ${h.nukesLaunched} bombe(s) lancée(s).`
        : `${w?.name ?? 'Un adversaire'} domine le monde.`;
      $('endscreen').classList.remove('hidden');
    } else if (!h.alive && !this.defeatShown && g.phase === 'play') {
      this.defeatShown = true;
      const killer = g.players[h.eliminatedBy];
      $('end-title').textContent = '☠ Défaite';
      $('end-text').textContent = `Votre nation a été anéantie${killer ? ` par ${killer.name}` : ''} après ${time}.`;
      $('endscreen').classList.remove('hidden');
    }
  }
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function costStr(c: number, m: number, u: number): string {
  const parts = [`${fmt(c)}💰`];
  if (m) parts.push(`${fmt(m)}⚙️`);
  if (u) parts.push(`${fmt(u)}☢️`);
  return parts.join(' ');
}
