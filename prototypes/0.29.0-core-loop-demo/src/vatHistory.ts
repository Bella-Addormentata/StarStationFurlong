/**
 * 🧬 The modules where a player came out of a clone vat, the latest first.
 *
 * Dorkmo (2026-12-26): "If home vat doesn't have enough resources, they can choose
 * another vat from their history that does have resources". They have that choice from
 * the day on that a clone takes anything (cloneCost.ts); this is kept from before, so
 * that there is something to choose from by then.
 *
 * Kept on this computer under the player's key, as their home is (playerHome.ts).
 * Pinned by vatHistory.test.ts.
 */
import type { PlayerHome } from './playerHome';

const KEY = 'ssf-vats-used';
/** More than anybody looks through. */
const MAX = 24;

/** A module by its name, with the way in, as playerHome.ts has them. */
export interface VatUsed extends PlayerHome {
  /** When they last came out there, in ms. */
  at: number;
}

function readVat(raw: unknown): VatUsed | null {
  const { roomId, name, pass, at } = (raw ?? {}) as Partial<Record<keyof VatUsed, unknown>>;
  if (typeof roomId !== 'string' || !roomId || typeof at !== 'number' || !Number.isFinite(at)) return null;
  return { roomId, name: typeof name === 'string' ? name : '', pass: typeof pass === 'string' && pass ? pass : null, at };
}

export function vatsUsed(pub: string): VatUsed[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { pub?: unknown; vats?: unknown } | null;
    return saved?.pub === pub && Array.isArray(saved.vats) ? saved.vats.flatMap((vat) => readVat(vat) ?? []) : [];
  } catch {
    return [];
  }
}

/** They come out of one just now. What was known of the way there stays where this says
 *  nothing of it. */
export function noteVatUsed(pub: string, vat: VatUsed): void {
  const known = vatsUsed(pub);
  const was = known.find(({ roomId }) => roomId === vat.roomId);
  const vats = [{ ...vat, name: vat.name || (was?.name ?? ''), pass: vat.pass ?? was?.pass ?? null }, ...known.filter((one) => one !== was)];
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, pub, vats: vats.slice(0, MAX) }));
  } catch {
    /* privacy mode: there is none to choose from */
  }
}
