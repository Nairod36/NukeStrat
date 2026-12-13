import { Objectives } from './hud/Strategy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GameController } from './controller';
import type { Launch } from './App';
import { ActionBar } from './hud/ActionBar';
import { CtlContext } from './hud/context';
import { CtxMenu, LogPanel, Toasts, Tooltip, ZoomBox } from './hud/Floating';
import { MarketPanel } from './hud/MarketPanel';
import { EndScreen } from './hud/EndScreen';
import { ConquestNotice } from './hud/Conquests';
import { HelpOverlay, PauseMenu } from './hud/Overlays';
import { Tutorial } from './hud/Tutorial';
import { SiteMarkers } from './hud/SiteMarkers';
import { OperationMarkers } from './hud/Operations';
import { ResourcePanel } from './hud/ResourcePanel';
import { MiniMap } from './hud/MiniMap';
import { RightColumn } from './hud/RightColumn';
import { TopBar } from './hud/TopBar';
import { Incoming, ModeBox, SpawnBox } from './hud/TopBox';

/**
 * La partie : un canvas plein écran (monté une fois, possédé par le moteur de rendu) et le HUD par-dessus.
 * Le contrôleur est créé dans un effet et détruit à son nettoyage ; création et destruction sont symétriques.
 */
export function GameView({ opts, dev, session }: Launch) {
  const [drawer, setDrawer] = useState<'left' | 'right' | ''>('');
  const closeDrawer = useCallback(() => setDrawer(''), []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ctl, setCtl] = useState<GameController | null>(null);

  useEffect(() => {
    const c = new GameController(canvas.current!, opts, dev, session);
    setCtl(c);
    return () => {
      c.dispose();
      setCtl(null);
    };
  }, [opts, dev, session]);

  // Une fois le HUD monté (marges de cadrage mesurables), la boucle démarre.
  useEffect(() => {
    ctl?.start();
  }, [ctl]);

  return (
    <>
      <canvas id="game" ref={canvas} />
      {ctl ? (
        <CtlContext.Provider value={ctl}>
          <div id="hud" data-drawer={drawer}>
            <div className="mobile-tabs">
              <button onClick={() => setDrawer(drawer === 'left' ? '' : 'left')}>Nation</button>
              <button onClick={() => setDrawer(drawer === 'right' ? '' : 'right')}>Classement</button>
            </div>
            <SiteMarkers />
            <OperationMarkers />
            <ResourcePanel closeDrawer={closeDrawer} />
            <div id="topcenter">
              <TopBar />
              <Objectives />
              <Incoming />
              <ModeBox />
              <SpawnBox />
              {ctl.tutorial && <Tutorial/>}
              <ConquestNotice />
            </div>
            <RightColumn closeDrawer={closeDrawer} />
            <MiniMap />
            <LogPanel />
            <ZoomBox />
            <MarketPanel />
            <ActionBar />
            <CtxMenu />
          </div>
          <Tooltip />
          <Toasts />
          <PauseMenu />
          <HelpOverlay />
          <EndScreen />
        </CtlContext.Provider>
      ) : null}
    </>
  );
}
