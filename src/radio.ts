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
