import { radioText, readTransmission } from '../radio';
import type { Audience, RadioError, RadioMessage, Transmission } from '../radio';
import type { Game } from '../game/game';
import { Store } from './store';

export type RadioLine = RadioMessage & { id: number };
interface RadioState {
  mode: 'closed' | 'open' | 'pick';
  to: Audience;
  tile?: number;
  draft: string;
  quiet: boolean;
  unread: number;
  history: RadioLine[];
  pending: 'quick' | 'text' | null;
  error: string;
}

/** État éphémère de la partie, indépendant de l'historique de simulation. */
export class MatchRadio extends Store<RadioState> {
  private seq = 0;

  constructor(private game: Game, private socket: Pick<WebSocket, 'readyState' | 'send'>, readonly ids: number[]) {
    super({ mode: 'closed', to: 'all', draft: '', quiet: false, unread: 0, history: [], pending: null, error: '' });
  }

  contact(id: number) {
    const player = this.game.player(id);
    return id !== this.game.human.id && this.ids.includes(id) && !!player?.alive && !player.isBot;
  }

  open(to: Audience = this.get().to) {
    this.set({ mode: 'open', to, unread: 0, error: '' });
  }

  close() {
    this.set({ mode: 'closed', error: '' });
  }

  send(quick?: string) {
    const { pending, to, draft, tile } = this.get();
    if (pending || this.socket.readyState !== WebSocket.OPEN) return;
    const text = quick ?? (radioText(draft) || (tile !== undefined ? 'Rendez-vous ici' : ''));
    if (!text) return;
    const tx: Transmission = { kind: 'radio', to, text, tile };
    this.set({ pending: quick ? 'quick' : 'text', error: '' });
    this.socket.send(JSON.stringify(tx));
  }

  receive(msg: RadioMessage | RadioError) {
    if (msg.kind === 'radioError') {
      this.set({ error: msg.reason, pending: null });
      return;
    }
    const tx = readTransmission(msg, this.game.N);
    if (!tx || !this.ids.includes(msg.from) || !Number.isSafeInteger(msg.tick)) return;
    const s = this.get();
    const own = msg.from === this.game.human.id;
    const line = { ...tx, from: msg.from, tick: msg.tick, id: ++this.seq };
    this.set({
      history: [...s.history.slice(-39), line],
      unread: !own && !s.quiet && s.mode !== 'open' ? s.unread + 1 : s.unread,
      ...(own && {
        mode: s.pending === 'quick' ? 'closed' : s.mode,
        draft: s.pending === 'text' ? '' : s.draft, tile: undefined, pending: null, error: '',
      }),
    });
  }
}
