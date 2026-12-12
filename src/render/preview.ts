import type { GameMap } from '../game/map';
import { OCEAN_BG, surfaceColors } from './palette';

/**
 * Dessine un aperçu du terrain seul (même palette que le jeu) dans `canvas`,
 * centré et mis à l'échelle de sa taille actuelle (attributs width/height).
 */
export function renderMapPreview(canvas: HTMLCanvasElement, map: GameMap): void {
  drawPreview(canvas, map.w, map.h, surfaceColors(map));
}

export function drawPreview(canvas: HTMLCanvasElement, width: number, height: number, colors: Uint32Array) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const src = document.createElement('canvas');
  src.width = width;
  src.height = height;
  const sctx = src.getContext('2d')!;
  const img = sctx.createImageData(width, height);
  new Uint32Array(img.data.buffer).set(colors);
  sctx.putImageData(img, 0, 0);

  const W = canvas.width;
  const H = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = OCEAN_BG;
  ctx.fillRect(0, 0, W, H);
  // Couvre tout le cadre : les bords de carte sont de l'océan, on peut rogner.
  const s = Math.max(W / width, H / height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, (W - width * s) / 2, (H - height * s) / 2, width * s, height * s);
}
