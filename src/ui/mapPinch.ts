import type { RendererApi } from '../render/api';

/** Un pincement sur la carte agit sur la caméra. Sur une commande, il ne déplace ni la carte ni la page. */
export function bindMapPinch(canvas: HTMLCanvasElement, hud: HTMLElement | null, camera: Pick<RendererApi, 'zoomAt'>): () => void {
  const controller = new AbortController();
  const opts = { passive: false, signal: controller.signal };
  const prevent = (e: Event) => e.preventDefault();

  // Chrome et Firefox traduisent un pincement du pavé tactile en Ctrl + molette.
  // La molette sur le canvas est déjà traitée par GameController.onWheel.
  hud?.addEventListener('wheel', (e) => {
    if (e.ctrlKey) e.preventDefault();
  }, opts);
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) hud?.addEventListener(type, prevent, opts);

  let touchDistance = 0;
  let gestureScale = 0;
  const touch = (e: TouchEvent) => {
    // Safari tactile peut aussi émettre les événements gesture pour les mêmes doigts.
    gestureScale = 0;
    const fingers = e.targetTouches;
    if (fingers.length !== 2 || e.type === 'touchcancel') {
      touchDistance = 0;
      return;
    }
    if (e.cancelable) e.preventDefault();
    const [a, b] = fingers;
    const next = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    if (e.type === 'touchmove' && touchDistance > 0 && next > 0 && next !== touchDistance) {
      camera.zoomAt((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2, next / touchDistance);
    }
    touchDistance = next;
  };
  canvas.addEventListener('touchstart', touch, opts);
  canvas.addEventListener('touchmove', touch, opts);
  canvas.addEventListener('touchend', touch, opts);
  canvas.addEventListener('touchcancel', touch, opts);

  // Sur Mac, Safari fournit une échelle cumulée depuis le début du geste.
  canvas.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    gestureScale = touchDistance ? 0 : 1;
  }, opts);
  canvas.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    const g = e as Event & { scale: number; clientX?: number; clientY?: number };
    if (!gestureScale || !Number.isFinite(g.scale) || g.scale <= 0 || g.scale === gestureScale) return;
    camera.zoomAt(g.clientX ?? canvas.clientWidth / 2, g.clientY ?? canvas.clientHeight / 2, g.scale / gestureScale);
    gestureScale = g.scale;
  }, opts);
  canvas.addEventListener('gestureend', (e) => {
    e.preventDefault();
    gestureScale = 0;
  }, opts);
  return () => controller.abort();
}
