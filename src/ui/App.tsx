import { sound } from './audio';
import { useCallback, useEffect, useState } from 'react';
import type { GameOptions } from '../game/game';
import { GameView } from './GameView';
import { Menu } from './Menu';
import type { DevOptions } from './options';

export interface Session { ws: WebSocket; pid: number; radio?: number[]; moderation?: boolean }

export interface Launch {
  session?: Session;
  opts: GameOptions;
  dev: DevOptions;
}

/** Menu ou partie. Quitter une partie recharge la page (voir GameController.quit), donc un seul sens ici. */
export function App({ initial }: { initial: Launch | null }) {
  useEffect(() => sound.mount(), []);
  const [launch, setLaunch] = useState<Launch | null>(initial);
  const start = useCallback((opts: GameOptions, session?: Session) => setLaunch({ opts, dev: {}, session }), []);
  return launch ? <GameView {...launch} /> : <Menu onStart={start}
    onTutorial={opts => setLaunch({ opts, dev: { tutorial: true } })} />;
}
