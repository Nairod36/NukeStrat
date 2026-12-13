/**
 * Contrats du rendu 3D (Three.js). Trois parties s'y tiennent :
 *  - renderer.ts : classe Renderer (scène, caméra, terrain, eau, territoires) qui implémente RendererApi ;
 *  - entities.ts : classe EntityLayer (bâtiments, navires, cargos, missiles, effets) qui implémente EntityLayerApi ;
 *  - l'interface (src/ui) n'utilise le moteur qu'à travers RendererApi.
 *
 * Repère monde : X = x de tuile, Z = y de tuile, Y vers le haut, 1 unité = 1 tuile.
 * Le centre de la tuile (x, y) est en (x + 0.5, heightAt(x + 0.5, y + 0.5), y + 0.5). La surface de l'eau est à Y = 0.
 * Les événements du jeu (explosion, shot, income…) donnent des tuiles entières : le rendu ajoute 0.5.
 */
import type * as THREE from 'three';
import type { Arc, BuildingType, NukeType } from '../game/constants';
import type { Game } from '../game/game';

export type Preview =
  | { kind: 'none' }
  | { kind: 'build'; tile: number; radius: number; ok: boolean; type: BuildingType }
  | { kind: 'nuke'; tile: number; radius: number; ok: boolean; arc: Arc; type: NukeType; count: number };

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Ce que l'interface connaît du moteur de rendu. */
export interface RendererApi {
  /** Repères interactifs de la carte, en pixels CSS depuis le coin supérieur gauche. */
  markerBoxes: { x: number; y: number; w: number; h: number }[];
  readonly canvas: HTMLCanvasElement;
  readonly game: Game;
  /** Aperçu de construction ou de frappe sous le curseur. */
  preview: Preview;
  selectedCruiser: number | null;
  seaPreview: number[] | null;
  /** Tuile survolée (−1 : aucune). */
  hoverTile: number;
  /** Marges de l'écran couvertes par l'interface (pixels CSS) : fit() et focus() cadrent dans le reste. */
  insets: Insets;
  /** Pixels CSS par tuile au point visé par la caméra (sert de « niveau de zoom »). */
  readonly zoom: number;
  /** Lacet de la caméra en radians (0 : nord en haut). L'aiguille d'une boussole tourne de `yaw` dans le sens horaire. */
  readonly yaw: number;

  resize(width: number, height: number, dpr: number): void;
  /** Dessine une image. `interp` ∈ [0, 1] : avancement entre deux ticks, pour lisser navires et missiles. */
  draw(interp: number): void;
  /** Libère les ressources GPU et les écouteurs (démontage du composant React). */
  dispose(): void;

  /** Limites au sol de la partie visible de la carte, hors des panneaux. */
  viewport(): { x: number; z: number }[];
  /** Centre d’une tuile en pixels CSS pour les repères du HUD. */
  tileToScreen(tile: number): { x: number; y: number } | null;
  /** Tuile sous le point écran (pixels CSS), −1 hors carte. */
  screenToTile(sx: number, sy: number, buildings?: boolean): number;
  /** Déplace la vue de (dx, dy) pixels écran : le sol suit le curseur. */
  pan(dx: number, dy: number): void;
  /** Zoom multiplicatif (> 1 : on s'approche) centré sur un point écran, ou sur le centre de la zone visible. */
  zoomAt(sx: number, sy: number, factor: number): void;
  zoomBy(factor: number): void;
  /** Tourne autour du point visé : lacet et tangage en radians (le tangage est borné par le moteur). */
  rotate(dYaw: number, dPitch: number): void;
  /** Remet le nord en haut et l'inclinaison par défaut. */
  resetOrientation(): void;
  /** Cadre toute la carte. */
  fit(): void;
  /** Centre la vue sur une tuile ; `zoom` : niveau de zoom minimal souhaité (pixels par tuile). */
  focus(tile: number, zoom?: number): void;

  /** Rafraîchir le monde après une reprise réseau sans déplacer la caméra. */
  resync(): void;
  clearImpactTrees(x: number, y: number, radius: number): void;
  addEffect(kind: 'explosion' | 'intercept', x: number, y: number, r: number, nuke?: NukeType, missile?: number): void;
  addShot(x1: number, y1: number, x2: number, y2: number, sunk: boolean): void;
  /** Texte flottant au-dessus d'une tuile (« +320 » à la livraison d'un cargo). */
  addFloat(x: number, y: number, text: string, color?: string): void;
}

/** Ce que renderer.ts met à la disposition de la couche des unités. */
export interface SceneCtx {
  readonly game: Game;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** Altitude monde (Y) du sol au point (x, y) en tuiles flottantes ; ≤ 0 dans l'eau (fond marin), 0 = surface de l'eau. */
  heightAt(x: number, y: number): number;
  /** Pixels CSS par tuile au point visé : sert à garder les unités lisibles en vue éloignée. */
  readonly zoom: number;
  /** Horloge du rendu en secondes, pour les animations. */
  readonly time: number;
  /** Direction vers le soleil (normalisée), la même que celle qui éclaire le terrain. */
  readonly sunDir: THREE.Vector3;
}

/** Couche des unités et des effets, créée par Renderer : `new EntityLayer(ctx)`. */
export interface EntityLayerApi {
  /** Avant chaque image : synchronise structures, navires, cargos et missiles avec `game`, anime les effets. `dt` en secondes. */
  update(interp: number, dt: number, preview: Preview): void;
  addEffect(kind: 'explosion' | 'intercept', x: number, y: number, r: number, nuke?: NukeType, missile?: number): void;
  addShot(x1: number, y1: number, x2: number, y2: number, sunk: boolean): void;
  addFloat(x: number, y: number, text: string, color?: string): void;
  dispose(): void;
}
