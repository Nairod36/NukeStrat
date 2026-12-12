import { createContext, useContext } from 'react';
import type { GameController } from '../controller';
import type { UiState } from '../state';
import { useSelector } from '../store';

/** Le contrôleur de la partie en cours, fourni par GameView à tout le HUD. */
export const CtlContext = createContext<GameController | null>(null);

export function useCtl(): GameController {
  const c = useContext(CtlContext);
  if (!c) throw new Error('useCtl hors de GameView');
  return c;
}

/** Lit une tranche de l'état d'interface ; le composant ne se re-rend que si elle change. */
export function useUi<T>(select: (s: UiState) => T, eq?: (a: T, b: T) => boolean): T {
  return useSelector(useCtl().store, select, eq);
}
