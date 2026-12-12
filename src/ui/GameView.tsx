import { useEffect, useRef, useState } from 'react';
import { GameController } from './controller';
import type { GameOptions } from '../game/game';
import type { DevOptions } from './options';
import { PLAYER_COLORS } from '../game/constants';
import { ActionBar } from './hud/ActionBar';
import { CtlContext } from './hud/context';
import { CtxMenu, LogPanel, Toasts, Tooltip, ZoomBox } from './hud/Floating';
import { MarketPanel } from './hud/MarketPanel';
import { EndScreen, HelpOverlay, PauseMenu } from './hud/Overlays';
import { ResourcePanel } from './hud/ResourcePanel';
import { RightColumn } from './hud/RightColumn';
import { TopBar } from './hud/TopBar';
import { ModeBox, SpawnBox } from './hud/TopBox';

const css = (c: [number, number, number]) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

/**
 * La partie : un canvas plein écran (monté une fois, possédé par le moteur de rendu) et le HUD par-dessus.
 * Le contrôleur est créé dans un effet et détruit à son nettoyage ; création et destruction sont symétriques.
 */
export function GameView({ opts, dev }: { opts: GameOptions; dev: DevOptions }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ctl, setCtl] = useState<GameController | null>(null);

  useEffect(() => {
    const c = new GameController(canvas.current!, opts, dev);
    setCtl(c);
    return () => {
      c.dispose();
      setCtl(null);
    };
  }, [opts, dev]);

  // Une fois le HUD monté (marges de cadrage mesurables), la boucle démarre.
  useEffect(() => {
    ctl?.start();
  }, [ctl]);

  return (
    <>
      <canvas id="game" ref={canvas} />
      {ctl ? (
        <CtlContext.Provider value={ctl}>
          <div id="hud">
            <ResourcePanel />
            <div id="topcenter">
              <TopBar />
              <ModeBox />
              <SpawnBox />
            </div>
            <RightColumn />
            <LogPanel />
            <ZoomBox />
            <MarketPanel />
            <ActionBar color={css(PLAYER_COLORS[opts.colorIndex ?? 0] ?? PLAYER_COLORS[0]!)} />
          </div>
          <Tooltip />
          <CtxMenu />
          <Toasts />
          <PauseMenu />
          <HelpOverlay />
          <EndScreen />
        </CtlContext.Provider>
      ) : null}
    </>
  );
}
