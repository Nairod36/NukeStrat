// Échanges facultatifs hors simulation. Un ancien client ou serveur peut jouer sans la radio.
export type Audience = 'all' | 'allies' | number;
export type Transmission = { kind: 'radio'; to: Audience; text: string; tile?: number };
export type RadioMessage = Transmission & { from: number; tick: number };
export type RadioError = { kind: 'radioError'; reason: string };
export const RADIO_LIMIT = 140;

export function radioText(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** Reconstruire le message sans recopier les champs fournis par le client (notamment l'identité). */
export function readTransmission(value: unknown, cells: number): Transmission | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, to, text, tile } = value as Transmission;
  if (kind !== 'radio' || typeof text !== 'string' || text.length > RADIO_LIMIT) return null;
  if (to !== 'all' && to !== 'allies' && (!Number.isSafeInteger(to) || to < 1)) return null;
  if (tile !== undefined && (!Number.isInteger(tile) || tile < 0 || tile >= cells)) return null;
  const clean = radioText(text);
  if (!clean) return null;
  return { kind, to, text: clean, tile };
}

// Modération. Le serveur annonce `moderation: true` au départ : un client récent n'envoie
// jamais ces messages à un ancien serveur, qui les prendrait pour des ordres invalides.
export type Block = { kind: 'block'; target: number; on: boolean };
export const REPORT_REASONS = {
  abuse: 'Insultes ou harcèlement',
  hate: 'Propos haineux ou discriminatoires',
  sexual: 'Contenu sexuel',
  spam: 'Spam ou publicité',
  cheat: 'Triche ou abus du jeu',
  other: 'Autre',
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;
export type Report = { kind: 'report'; target: number; reason: ReportReason; note: string };
export type ReportAck = { kind: 'reportAck'; target: number; ok: boolean; reason?: string };
export const NOTE_LIMIT = 280;
/** Messages du joueur signalé joints au dossier, uniquement ceux adressés à l'auteur du signalement. */
export const EVIDENCE_LIMIT = 20;

/** Dossier transmis au service de profils. Les preuves viennent du serveur, jamais du client. */
export interface ReportRecord {
  version: string;
  reason: ReportReason;
  note: string;
  reporter: string;
  target: string;
  tick: number;
  players: number;
  evidence: { tick: number; channel: 'all' | 'allies' | 'private'; text: string }[];
}

const isPlayer = (id: unknown, players: number): id is number => Number.isInteger(id) && (id as number) >= 1 && (id as number) <= players;

export function readBlock(value: unknown, players: number): Block | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, target, on } = value as Block;
  if (kind !== 'block' || !isPlayer(target, players) || typeof on !== 'boolean') return null;
  return { kind, target, on };
}

export function readReport(value: unknown, players: number): Report | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, target, reason, note = '' } = value as Report;
  if (kind !== 'report' || !isPlayer(target, players) || typeof reason !== 'string' || !Object.hasOwn(REPORT_REASONS, reason)) return null;
  if (typeof note !== 'string' || note.length > NOTE_LIMIT) return null;
  return { kind, target, reason, note: radioText(note) };
}
