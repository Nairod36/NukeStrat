import type { BuildingType, NukeType } from '../game/constants';

/**
 * Icônes vectorielles (Canvas2D, aucun emoji ni image externe).
 * Toutes sont dessinées dans un carré unité centré sur (0,0) puis mises à l'échelle.
 */

export type IconColor = [number, number, number] | string;
export type MiscIcon = 'boat' | 'alliance' | 'cargo' | 'market';

export interface IconOpts {
  /** Opacité globale (1 par défaut). */
  alpha?: number;
  /** Sans badge de couleur : la silhouette seule. */
  glyphOnly?: boolean;
}

type Ctx = CanvasRenderingContext2D;
type Glyph = (c: Ctx, cut: string) => void;

const TAU = Math.PI * 2;
const DARK = 'rgba(8,12,18,0.95)';

function rgbOf(color: IconColor): [number, number, number] {
  if (typeof color !== 'string') return color;
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (m) {
    const n = parseInt(m[1], 16);
    return [n >> 16, (n >> 8) & 255, n & 255];
  }
  const s = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (s) return [parseInt(s[1] + s[1], 16), parseInt(s[2] + s[2], 16), parseInt(s[3] + s[3], 16)];
  const p = color.match(/[\d.]+/g);
  if (p && p.length >= 3) return [Number(p[0]), Number(p[1]), Number(p[2])];
  return [70, 90, 115];
}

const css = (c: [number, number, number], k = 1): string =>
  `rgb(${Math.min(255, Math.round(c[0] * k))},${Math.min(255, Math.round(c[1] * k))},${Math.min(255, Math.round(c[2] * k))})`;

/** Assombrit les couleurs trop claires pour que la silhouette blanche reste lisible. */
function badgeFill(color: IconColor): [number, number, number] {
  const c = rgbOf(color);
  const lum = 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const k = lum > 150 ? 150 / lum : 1;
  return [c[0] * k, c[1] * k, c[2] * k];
}

function noShadow(c: Ctx): void {
  c.shadowColor = 'transparent';
  c.shadowBlur = 0;
  c.shadowOffsetY = 0;
}

// ─────────── silhouettes des bâtiments ───────────

const GLYPHS: Record<BuildingType, Glyph> = {
  city(c, cut) {
    c.fillRect(-0.31, -0.02, 0.18, 0.31);
    c.fillRect(-0.1, -0.31, 0.2, 0.6);
    c.fillRect(0.13, -0.15, 0.18, 0.44);
    noShadow(c);
    c.fillStyle = cut;
    for (const y of [-0.22, -0.08, 0.06]) c.fillRect(-0.045, y, 0.09, 0.07);
    c.fillRect(0.185, -0.06, 0.07, 0.07);
    c.fillRect(0.185, 0.08, 0.07, 0.07);
    c.fillRect(-0.255, 0.07, 0.07, 0.07);
  },
  mine(c) {
    c.lineCap = 'round';
    c.lineWidth = 0.1;
    c.beginPath();
    c.moveTo(-0.25, 0.28);
    c.lineTo(0.13, -0.11);
    c.stroke();
    c.lineWidth = 0.115;
    c.beginPath();
    c.moveTo(-0.16, -0.27);
    c.quadraticCurveTo(0.25, -0.27, 0.28, 0.14);
    c.stroke();
  },
  bastion(c, cut) {
    c.beginPath();
    c.moveTo(-0.29, 0.29);
    c.lineTo(-0.29, -0.29);
    c.lineTo(-0.15, -0.29);
    c.lineTo(-0.15, -0.15);
    c.lineTo(-0.07, -0.15);
    c.lineTo(-0.07, -0.29);
    c.lineTo(0.07, -0.29);
    c.lineTo(0.07, -0.15);
    c.lineTo(0.15, -0.15);
    c.lineTo(0.15, -0.29);
    c.lineTo(0.29, -0.29);
    c.lineTo(0.29, 0.29);
    c.closePath();
    c.fill();
    noShadow(c);
    c.fillStyle = cut;
    c.beginPath();
    c.moveTo(-0.09, 0.29);
    c.lineTo(-0.09, 0.1);
    c.arc(0, 0.1, 0.09, Math.PI, 0);
    c.lineTo(0.09, 0.29);
    c.closePath();
    c.fill();
  },
  amd(c, cut) {
    c.beginPath();
    c.moveTo(0, -0.32);
    c.lineTo(0.28, -0.21);
    c.lineTo(0.28, 0);
    c.quadraticCurveTo(0.26, 0.22, 0, 0.33);
    c.quadraticCurveTo(-0.26, 0.22, -0.28, 0);
    c.lineTo(-0.28, -0.21);
    c.closePath();
    c.fill();
    noShadow(c);
    c.fillStyle = cut;
    c.fillRect(-0.045, -0.19, 0.09, 0.36);
    c.fillRect(-0.16, -0.085, 0.32, 0.09);
  },
  silo(c, cut) {
    c.beginPath();
    c.moveTo(0, -0.35);
    c.bezierCurveTo(0.15, -0.2, 0.14, -0.02, 0.13, 0.17);
    c.lineTo(-0.13, 0.17);
    c.bezierCurveTo(-0.14, -0.02, -0.15, -0.2, 0, -0.35);
    c.fill();
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(0.12 * s, 0);
      c.lineTo(0.29 * s, 0.27);
      c.lineTo(0.12 * s, 0.17);
      c.closePath();
      c.fill();
    }
    noShadow(c);
    c.fillStyle = '#ffb347';
    c.beginPath();
    c.moveTo(-0.08, 0.2);
    c.lineTo(0, 0.37);
    c.lineTo(0.08, 0.2);
    c.closePath();
    c.fill();
    c.fillStyle = cut;
    c.beginPath();
    c.arc(0, -0.1, 0.055, 0, TAU);
    c.fill();
  },
  shelter(c, cut) {
    // Dôme de béton avec porte blindée et trèfle de radiation.
    c.beginPath();
    c.arc(0, 0.2, 0.33, Math.PI, 0);
    c.closePath();
    c.fill();
    c.fillRect(-0.38, 0.2, 0.76, 0.1);
    noShadow(c);
    c.fillStyle = cut;
    c.beginPath();
    c.moveTo(-0.09, 0.2);
    c.lineTo(-0.09, 0.07);
    c.arc(0, 0.07, 0.09, Math.PI, 0);
    c.lineTo(0.09, 0.2);
    c.closePath();
    c.fill();
    c.beginPath();
    c.arc(0, -0.08, 0.035, 0, TAU);
    c.fill();
    for (let k = 0; k < 3; k++) {
      const a = -Math.PI / 2 + (k * TAU) / 3;
      c.beginPath();
      c.moveTo(0, -0.08);
      c.arc(0, -0.08, 0.15, a - 0.5, a + 0.5);
      c.closePath();
      c.fill();
    }
  },
  battery(c, cut) {
    // Canon sur affût, tube relevé vers la mer.
    c.beginPath();
    c.moveTo(-0.34, 0.3);
    c.lineTo(-0.26, 0.12);
    c.lineTo(0.2, 0.12);
    c.lineTo(0.3, 0.3);
    c.closePath();
    c.fill();
    c.save();
    c.translate(-0.04, 0.08);
    c.rotate(-0.55);
    c.fillRect(-0.06, -0.09, 0.5, 0.15);
    c.fillRect(0.4, -0.12, 0.08, 0.21);
    c.restore();
    c.beginPath();
    c.arc(-0.04, 0.1, 0.13, 0, TAU);
    c.fill();
    noShadow(c);
    c.fillStyle = cut;
    c.beginPath();
    c.arc(-0.04, 0.1, 0.045, 0, TAU);
    c.fill();
  },
  oilwell(c, cut) {
    // Chevalet de pompage : portique, balancier incliné, tête de cheval, contrepoids.
    c.beginPath();
    c.moveTo(-0.08, 0.3);
    c.lineTo(0.02, -0.08);
    c.lineTo(0.1, -0.08);
    c.lineTo(0.06, 0.3);
    c.closePath();
    c.fill();
    c.fillRect(-0.34, 0.27, 0.68, 0.06);
    c.save();
    c.translate(0.04, -0.1);
    c.rotate(-0.2);
    c.fillRect(-0.3, -0.05, 0.6, 0.1);
    c.beginPath();
    c.moveTo(-0.3, -0.12);
    c.quadraticCurveTo(-0.4, 0, -0.3, 0.16);
    c.lineTo(-0.2, 0.1);
    c.lineTo(-0.2, -0.09);
    c.closePath();
    c.fill();
    c.fillRect(0.2, -0.1, 0.13, 0.22);
    c.restore();
    c.fillRect(-0.3, 0.1, 0.04, 0.2);
    noShadow(c);
    c.fillStyle = cut;
    c.beginPath();
    c.arc(0.05, -0.1, 0.035, 0, TAU);
    c.fill();
  },
  port(c, cut) {
    // Ancre.
    c.lineCap = 'round';
    c.lineWidth = 0.075;
    c.beginPath();
    c.moveTo(0, -0.17);
    c.lineTo(0, 0.27);
    c.moveTo(-0.13, -0.06);
    c.lineTo(0.13, -0.06);
    c.stroke();
    c.beginPath();
    c.arc(0, -0.25, 0.07, 0, TAU);
    c.lineWidth = 0.055;
    c.stroke();
    c.lineWidth = 0.085;
    c.beginPath();
    c.arc(0, 0.06, 0.28, 0.2, Math.PI - 0.2);
    c.stroke();
    for (const s of [-1, 1]) {
      c.beginPath();
      c.moveTo(0.285 * s, 0.1);
      c.lineTo(0.18 * s, 0.1);
      c.lineTo(0.3 * s, 0.2);
      c.closePath();
      c.fill();
    }
    noShadow(c);
    c.fillStyle = cut;
    c.beginPath();
    c.arc(0, -0.25, 0.025, 0, TAU);
    c.fill();
  },
};

function badgePath(c: Ctx): void {
  c.beginPath();
  const s = 0.44;
  const r = 0.17;
  c.moveTo(-s + r, -s);
  c.arcTo(s, -s, s, s, r);
  c.arcTo(s, s, -s, s, r);
  c.arcTo(-s, s, -s, -s, r);
  c.arcTo(-s, -s, s, -s, r);
  c.closePath();
}

/**
 * Dessine un bâtiment : badge à la couleur du joueur (carré arrondi, liseré sombre, silhouette blanche. (x, y) = centre.
 */
export function drawBuildingIcon(
  ctx: Ctx, type: BuildingType, x: number, y: number, size: number, color: IconColor, opts: IconOpts = {},
): void {
  const fill = badgeFill(color);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  if (opts.alpha !== undefined) ctx.globalAlpha *= opts.alpha;
  ctx.lineJoin = 'round';
  if (!opts.glyphOnly) {
    badgePath(ctx);
    ctx.lineWidth = 0.1;
    ctx.strokeStyle = DARK;
    ctx.stroke();
    const grad = ctx.createLinearGradient(0, -0.45, 0, 0.45);
    grad.addColorStop(0, css(fill, 1.18));
    grad.addColorStop(1, css(fill, 0.82));
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 0.035;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.stroke();
  }
  // Ombre portée sous la silhouette : contraste garanti sur toute couleur.
  const t = ctx.getTransform();
  const px = Math.abs(t.a) || size;
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = px * 0.06;
  ctx.shadowOffsetY = px * 0.03;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.scale(0.92, 0.92);
  GLYPHS[type](ctx, opts.glyphOnly ? 'rgba(8,12,18,0.8)' : css(fill, 0.62));
  ctx.restore();
}

// ─────────── bombes ───────────

const NUKE_TINT: Record<NukeType, string> = {
  tactical: '#ffd166',
  strategic: '#ff8a5c',
};

const NUKE_GLYPHS: Record<NukeType, (c: Ctx) => void> = {
  tactical(c) {
    c.rotate(Math.PI / 4);
    c.beginPath();
    c.ellipse(0, 0.06, 0.14, 0.24, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(0, -0.1);
    c.lineTo(-0.16, -0.33);
    c.lineTo(0.16, -0.33);
    c.closePath();
    c.fill();
    c.fillRect(-0.03, -0.36, 0.06, 0.2);
  },
  strategic(c) {
    c.beginPath();
    c.ellipse(0, -0.13, 0.29, 0.17, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(-0.07, -0.02);
    c.quadraticCurveTo(-0.05, 0.16, -0.14, 0.31);
    c.lineTo(0.14, 0.31);
    c.quadraticCurveTo(0.05, 0.16, 0.07, -0.02);
    c.closePath();
    c.fill();
    c.beginPath();
    c.ellipse(0, 0.1, 0.17, 0.045, 0, 0, TAU);
    c.fill();
  },
};

const MISC_TINT: Record<MiscIcon, string> = {
  boat: '#e8f1f8',
  alliance: '#7ee0a1',
  cargo: '#ffd166',
  market: '#9be37f',
};

const MISC_GLYPHS: Record<MiscIcon, (c: Ctx) => void> = {
  boat(c) {
    c.beginPath();
    c.moveTo(-0.33, 0.09);
    c.lineTo(0.33, 0.09);
    c.lineTo(0.21, 0.28);
    c.lineTo(-0.21, 0.28);
    c.closePath();
    c.fill();
    c.fillRect(-0.025, -0.32, 0.05, 0.4);
    c.beginPath();
    c.moveTo(0.06, -0.3);
    c.lineTo(0.28, 0.02);
    c.lineTo(0.06, 0.02);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(-0.06, -0.2);
    c.lineTo(-0.22, 0.02);
    c.lineTo(-0.06, 0.02);
    c.closePath();
    c.fill();
  },
  alliance(c) {
    c.lineWidth = 0.095;
    c.beginPath();
    c.arc(-0.11, 0, 0.17, 0, TAU);
    c.stroke();
    c.beginPath();
    c.arc(0.11, 0, 0.17, 0, TAU);
    c.stroke();
  },
  cargo(c) {
    // Porte-conteneurs : coque, trois piles de conteneurs, passerelle.
    c.beginPath();
    c.moveTo(-0.36, 0.1);
    c.lineTo(0.36, 0.1);
    c.lineTo(0.26, 0.28);
    c.lineTo(-0.3, 0.28);
    c.closePath();
    c.fill();
    c.fillRect(-0.3, -0.04, 0.17, 0.11);
    c.fillRect(-0.3, -0.19, 0.17, 0.11);
    c.fillRect(-0.09, -0.04, 0.17, 0.11);
    c.fillRect(-0.09, -0.19, 0.17, 0.11);
    c.fillRect(-0.09, -0.34, 0.17, 0.11);
    c.fillRect(0.12, -0.2, 0.15, 0.27);
  },
  market(c) {
    // Courbe de cours montante sur trois barres.
    c.fillRect(-0.3, 0.06, 0.15, 0.22);
    c.fillRect(-0.075, -0.06, 0.15, 0.34);
    c.fillRect(0.15, -0.2, 0.15, 0.48);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.lineWidth = 0.06;
    c.beginPath();
    c.moveTo(-0.32, -0.08);
    c.lineTo(-0.06, -0.24);
    c.lineTo(0.1, -0.14);
    c.lineTo(0.3, -0.33);
    c.stroke();
    c.beginPath();
    c.moveTo(0.34, -0.37);
    c.lineTo(0.14, -0.35);
    c.lineTo(0.31, -0.18);
    c.closePath();
    c.fill();
  },
};

function drawRound(ctx: Ctx, x: number, y: number, size: number, tint: string, fill: string | null, glyph: (c: Ctx) => void): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.lineJoin = 'round';
  if (fill) {
    ctx.beginPath();
    ctx.arc(0, 0, 0.45, 0, TAU);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 0.07;
    ctx.strokeStyle = tint;
    ctx.stroke();
  }
  ctx.fillStyle = tint;
  ctx.strokeStyle = tint;
  ctx.scale(0.9, 0.9);
  glyph(ctx);
  ctx.restore();
}

/** Bombe : pastille sombre cerclée, silhouette teintée par type. */
export function drawNukeIcon(ctx: Ctx, type: NukeType, x: number, y: number, size: number): void {
  drawRound(ctx, x, y, size, NUKE_TINT[type], 'rgba(16,24,34,0.95)', NUKE_GLYPHS[type]);
}

/**
 * Bateau, alliance. Avec `badge`, la silhouette (blanche) est posée sur une
 * pastille de cette couleur (bateau d'un joueur sur la carte) ; sinon pastille sombre.
 */
export function drawMiscIcon(
  ctx: Ctx, kind: MiscIcon, x: number, y: number, size: number, opts: { badge?: IconColor; bare?: boolean } = {},
): void {
  if (opts.badge !== undefined) {
    const fill = badgeFill(opts.badge);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.beginPath();
    ctx.arc(0, 0, 0.45, 0, TAU);
    ctx.lineWidth = 0.1;
    ctx.strokeStyle = DARK;
    ctx.stroke();
    ctx.fillStyle = css(fill);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.scale(0.86, 0.86);
    MISC_GLYPHS[kind](ctx);
    ctx.restore();
    return;
  }
  drawRound(ctx, x, y, size, MISC_TINT[kind], opts.bare ? null : 'rgba(16,24,34,0.95)', MISC_GLYPHS[kind]);
}

// ─────────── sprites et data URL (mis en cache) ───────────

const sprites = new Map<string, HTMLCanvasElement>();
const urls = new Map<string, string>();

function offscreen(px: number, paint: (c: Ctx) => void): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = px;
  cv.height = px;
  paint(cv.getContext('2d')!);
  return cv;
}

/** Sprite carré de `px` pixels réels d'un bâtiment, pour un drawImage rapide sur la carte. */
export function buildingSprite(type: BuildingType, color: IconColor, px: number): HTMLCanvasElement {
  const key = `${type}|${typeof color === 'string' ? color : color.join(',')}|${px}`;
  let s = sprites.get(key);
  if (!s) {
    if (sprites.size > 600) sprites.clear();
    s = offscreen(px, (c) => drawBuildingIcon(c, type, px / 2, px / 2, px, color));
    sprites.set(key, s);
  }
  return s;
}

function cachedUrl(key: string, size: number, paint: (c: Ctx, px: number) => void): string {
  let u = urls.get(key);
  if (!u) {
    const px = Math.round(size * 2);
    u = offscreen(px, (c) => paint(c, px)).toDataURL('image/png');
    urls.set(key, u);
  }
  return u;
}

/** Data URL (PNG, 2× pour la netteté) d'un bâtiment, à afficher en `size` px CSS. */
export function buildingIconUrl(type: BuildingType, color = '#44566c', size = 28): string {
  return cachedUrl(`b|${type}|${color}|${size}`, size, (c, px) => drawBuildingIcon(c, type, px / 2, px / 2, px, color));
}

export function nukeIconUrl(type: NukeType, size = 28): string {
  return cachedUrl(`n|${type}|${size}`, size, (c, px) => drawNukeIcon(c, type, px / 2, px / 2, px));
}

export function miscIconUrl(kind: MiscIcon, size = 28): string {
  return cachedUrl(`m|${kind}|${size}`, size, (c, px) => drawMiscIcon(c, kind, px / 2, px / 2, px));
}
