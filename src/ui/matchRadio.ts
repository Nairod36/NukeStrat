import { radioText, readTransmission } from '../radio';
import type { Audience, Block, RadioError, RadioMessage, Report, ReportAck, ReportReason, Transmission } from '../radio';
import type { Game } from '../game/game';
import { Store } from './store';

export type RadioLine = RadioMessage & { id: number };
export interface ReportDraft { target: number; reason: ReportReason | ''; note: string; block: boolean; pending: boolean; error: string }
interface RadioState {
  mode: 'closed' | 'open' | 'pick';
  /** Messages ou liste des joueurs, avec leurs actions de modération. */
  view: 'log' | 'players';
  to: Audience;
  tile?: number;
  draft: string;
  quiet: boolean;
  unread: number;
  history: RadioLine[];
  pending: 'quick' | 'text' | null;
  error: string;
  blocked: number[];
  reported: number[];
  report: ReportDraft | null;
  notice: string;
}

/** Noms des nations bloquées sur cet appareil, retrouvés d'une partie à l'autre. */
export const BLOCKED_KEY = 'nukestrat.radio.blocked';
const BLOCKED_MAX = 200;
function storage(): Storage | undefined {
  try { return globalThis.localStorage; } catch { return undefined; }
}
export function blockedNames(): string[] {
  try {
    const list: unknown = JSON.parse(storage()?.getItem(BLOCKED_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((n): n is string => typeof n === 'string').slice(-BLOCKED_MAX) : [];
  } catch { return []; }
}
function saveBlocked(names: string[]) {
  try { storage()?.setItem(BLOCKED_KEY, JSON.stringify([...new Set(names)].slice(-BLOCKED_MAX))); } catch { /* Facultatif. */ }
}

/** État éphémère de la partie, indépendant de l'historique de simulation. */
export class MatchRadio extends Store<RadioState> {
  private seq = 0;

  constructor(private game: Game, private socket: Pick<WebSocket, 'readyState' | 'send'>, readonly ids: number[], readonly moderation = false) {
    super({
      mode: 'closed', view: 'log', to: 'all', draft: '', quiet: false, unread: 0, history: [], pending: null, error: '',
      blocked: [], reported: [], report: null, notice: '',
    });
    // Rebloquer dès le départ les nations bloquées lors des parties précédentes.
    const names = new Set(blockedNames());
    for (const id of this.people()) if (names.has(this.game.player(id)!.name)) this.block(id, true, false);
  }

  /** Autres joueurs humains équipés de la radio, y compris éliminés : ils restent signalables. */
  people() {
    return this.ids.filter(id => id !== this.game.human.id && !!this.game.player(id) && !this.game.player(id)!.isBot);
  }

  isBlocked(id: number) {
    return this.get().blocked.includes(id);
  }

  contact(id: number) {
    const player = this.game.player(id);
    return id !== this.game.human.id && this.ids.includes(id) && !!player?.alive && !player.isBot && !this.isBlocked(id);
  }

  open(to: Audience = this.get().to) {
    this.set({ mode: 'open', view: 'log', to, unread: 0, error: '' });
  }

  close() {
    this.set({ mode: 'closed', error: '', report: null, notice: '' });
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

  /** Le serveur cesse de relayer ses messages. Sans serveur compatible, le filtrage reste local. */
  block(id: number, on: boolean, remember = true) {
    if (!this.people().includes(id)) return;
    const s = this.get();
    const blocked = on ? [...new Set([...s.blocked, id])] : s.blocked.filter(b => b !== id);
    this.set({
      blocked,
      to: on && s.to === id ? 'all' : s.to,
      // Retirer aussi ses messages déjà affichés.
      history: on ? s.history.filter(l => l.from !== id) : s.history,
      notice: remember ? (on ? 'Joueur bloqué. Vous ne recevrez plus ses messages.' : 'Joueur débloqué.') : s.notice,
    });
    if (this.moderation && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ kind: 'block', target: id, on } satisfies Block));
    }
    if (remember) {
      const name = this.game.player(id)!.name;
      const names = blockedNames().filter(n => n !== name);
      saveBlocked(on ? [...names, name] : names);
    }
  }

  startReport(target: number) {
    if (!this.moderation || !this.people().includes(target) || this.get().reported.includes(target)) return;
    this.set({ view: 'players', notice: '', report: { target, reason: '', note: '', block: !this.isBlocked(target), pending: false, error: '' } });
  }

  editReport(change: Partial<Pick<ReportDraft, 'reason' | 'note' | 'block'>>) {
    const report = this.get().report;
    if (report && !report.pending) this.set({ report: { ...report, ...change, error: '' } });
  }

  submitReport() {
    const report = this.get().report;
    if (!report || report.pending || !report.reason) return;
    if (this.socket.readyState !== WebSocket.OPEN) {
      return this.set({ report: { ...report, error: 'Connexion perdue. Le signalement n’a pas pu être envoyé.' } });
    }
    this.set({ report: { ...report, pending: true, error: '' } });
    const msg: Report = { kind: 'report', target: report.target, reason: report.reason, note: radioText(report.note) };
    this.socket.send(JSON.stringify(msg));
  }

  acknowledge(ack: ReportAck) {
    const report = this.get().report;
    if (!report || report.target !== ack.target) return;
    if (!ack.ok) {
      this.set({ report: { ...report, pending: false, error: typeof ack.reason === 'string' ? ack.reason : 'Signalement refusé.' } });
      return;
    }
    this.set({ reported: [...this.get().reported, report.target], report: null });
    if (report.block && !this.isBlocked(report.target)) this.block(report.target, true);
    this.set({ notice: 'Signalement envoyé à l’équipe de modération. Merci.' + (report.block ? ' Le joueur est bloqué.' : '') });
  }

  receive(msg: RadioMessage | RadioError) {
    if (msg.kind === 'radioError') {
      this.set({ error: msg.reason, pending: null });
      return;
    }
    const tx = readTransmission(msg, this.game.N);
    if (!tx || !this.ids.includes(msg.from) || !Number.isSafeInteger(msg.tick) || this.isBlocked(msg.from)) return;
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
