import { useCallback, useState } from 'react';
import type { GameOptions } from '../game/game';
import { GameView } from './GameView';
import { Menu } from './Menu';
import type { DevOptions } from './options';

export interface Launch {
  opts: GameOptions;
  dev: DevOptions;
}

/** Menu ou partie. Quitter une partie recharge la page (voir GameController.quit), donc un seul sens ici. */
export function App({ initial }: { initial: Launch | null }) {
  const [launch, setLaunch] = useState<Launch | null>(initial);
  const start = useCallback((opts: GameOptions) => setLaunch({ opts, dev: {} }), []);
  return launch ? <GameView opts={launch.opts} dev={launch.dev} /> : <Menu onStart={start} />;
}
