import type { RendererApi } from '../render/api';

/** Seuil commun au doigt et à la souris, en pixels CSS. */
export const DRAG_PX = 6;

/** Un doigt déplace la carte, deux doigts zooment. Les panneaux gardent leur défilement. */
export function bindMapGestures(
  canvas: HTMLCanvasElement, hud: HTMLElement | null, camera: Pick<RendererApi, 'pan' | 'zoomAt'>,
  onNavigate: () => void,
): () => void {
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
  let anchor: { x: number; y: number } | null = null;
  let navigating = false;
  const navigate = (e: TouchEvent) => {
    if (e.cancelable) e.preventDefault();
    if (!navigating) onNavigate();
    navigating = true;
  };
  const touch = (e: TouchEvent) => {
    // Safari tactile peut aussi émettre les événements gesture pour les mêmes doigts.
    gestureScale = 0;
    const fingers = e.targetTouches;
    if (!fingers.length || e.type === 'touchcancel') {
      // Un glissement ou un pincement ne doit jamais produire un clic de jeu au relâchement.
      if (navigating && e.cancelable) e.preventDefault();
      navigating = false;
      anchor = null;
      touchDistance = 0;
      return;
    }
    if (fingers.length === 1) {
      touchDistance = 0;
      const { clientX: x, clientY: y } = fingers[0];
      if (e.type !== 'touchmove') {
        // Premier contact ou doigt restant après un pincement. Repartir de sa position actuelle.
        anchor = { x, y };
        return;
      }
      if (!anchor) return;
      const dx = x - anchor.x;
      const dy = y - anchor.y;
      if (!navigating && Math.hypot(dx, dy) <= DRAG_PX) return;
      navigate(e);
      camera.pan(dx, dy);
      anchor = { x, y };
      return;
    }
    navigate(e);
    anchor = null;
    if (fingers.length !== 2) {
      touchDistance = 0;
      return;
    }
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
    gestureScale = navigating ? 0 : 1;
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
