import { TPS } from '../game/constants';
import { Game } from '../game/game';
import { advance, type execute, fingerprint, type Frame } from './protocol';

const OPENING_TICKS = 60 * TPS;
type LocalResult = ReturnType<typeof execute>;
type Outcome = 'ok' | 'recovered' | 'gap' | 'diverged';

/**
 * Le WebSocket livre les trames dans l'ordre. Seuls les ordres et les départs
 * changent la simulation déterministe. Garder ces trames pendant l'ouverture
 * permet une reprise locale bornée, sans refaire les actions ni les sons du joueur.
 */
export class Lockstep {
  private history = new Map<number, Frame>();
  private recoveringAllowed = true;

  private readonly pid: number;

  constructor(private readonly game: Game) {
    this.pid = game.human.id;
  }

  receive(frame: Frame, onLocal?: (result: LocalResult) => void): Outcome {
    const g = this.game;
    if (frame.tick !== g.tick + 1) return 'gap';
    if (frame.tick > OPENING_TICKS && this.recoveringAllowed) this.forget();
    if (this.recoveringAllowed && (frame.orders.length || frame.left.length)) {
      this.history.set(frame.tick, frame);
    }
    if (frame.hash === undefined) {
      advance(g, frame, onLocal);
      return 'ok';
    }

    // Sur une trame de contrôle, confirmer les actions seulement après vérification.
    const results: LocalResult[] = [];
    const collect = (result: LocalResult) => results.push(result);
    advance(g, frame, collect);
    const mismatch = frame.hash !== fingerprint(g);
    if (mismatch) {
      results.length = 0;
      if (!this.recoveringAllowed || !this.replay(frame.tick, frame.hash, collect)) return 'diverged';
    }
    for (const result of results) onLocal?.(result);
    return mismatch ? 'recovered' : 'ok';
  }

  private replay(until: number, expected: number, collect: (result: LocalResult) => void): boolean {
    const g = this.game;
    // Repartir de la graine et rejouer les seules trames confirmées par le serveur.
    // Ne jamais remplacer la simulation par une copie qui diverge encore.
    const replay = new Game(g.opts, this.pid);
    for (let tick = 1; tick <= until; tick++) {
      const input = this.history.get(tick);
      if (input) advance(replay, input, tick === until ? collect : undefined);
      else replay.update();
      if (tick !== until) replay.events.length = 0;
    }
    this.forget();
    if (fingerprint(replay) !== expected) return false;
    // Le moteur 3D conserve la référence de Game, tout comme le contrôleur.
    Object.assign(g, replay);
    return true;
  }

  private forget() {
    this.history.clear();
    this.recoveringAllowed = false;
  }
}
