/**
 * 🧬 The modules where a player came out of a clone vat, the latest first.
 *
 * Dorkmo (2026-12-26): "If home vat doesn't have enough resources, they can choose
 * another vat from their history that does have resources". They have that choice from
 * the day on that a clone takes anything (cloneCost.ts); this is kept from before, so
 * that there is something to choose from by then.
 *
 * And when a station last gave them a clone in which module: who comes back there within
 * RETURN_MS has nothing taken again.
 *
 * Kept on this computer under the player's key, as their home is (playerHome.ts).
 * Pinned by vatHistory.test.ts.
 */
import { RETURN_MS } from './cloneCost';
import type { PlayerHome } from './playerHome';

const KEY = 'ssf-vats-used';
const PAID = 'ssf-clones-paid';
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

function paidIn(pub: string, now: number): Array<[string, number]> {
  try {
    const saved = JSON.parse(localStorage.getItem(PAID) ?? 'null') as { pub?: unknown; rooms?: unknown } | null;
    // (One of later than now is by a clock that was wrong then.)
    return saved?.pub === pub ? Object.entries(saved.rooms ?? {}).filter((room): room is [string, number] => typeof room[1] === 'number' && room[1] <= now && now - room[1] < RETURN_MS) : [];
  } catch {
    return [];
  }
}

/** When the station of this module last gave them a clone there, if that still counts. */
export const clonePaidAt = (pub: string, roomId: string, now = Date.now()): number | undefined => paidIn(pub, now).find(([id]) => id === roomId)?.[1];

/** It does now. */
export function noteClonePaid(pub: string, roomId: string, now = Date.now()): void {
  try {
    localStorage.setItem(PAID, JSON.stringify({ v: 1, pub, rooms: Object.fromEntries([...paidIn(pub, now), [roomId, now]]) }));
  } catch {
    /* privacy mode: it is taken again */
  }
}
