/**
 * 👁️ What the player's own game saw of the goods that are listed: when they stand in the room that a
 * listing names, it looks into the seller's crates and cans there, and notes how much there is of
 * it that nobody has bought (dealHere.ts). The place of a crate is the seller's word until then.
 *
 * It looks for all listings that MARKET shows of that room, and, while the board isn't open, for
 * those that the player looked at before they went there. The notes stay on this computer. (Passed
 * on to others, they would be one more thing that anybody can lie about.)
 *
 * Pinned by marketMarks.test.ts.
 */

import type { Cargo } from './cargo';
import { isCan, type Crate } from './crates';
import { crates } from './cratesDoc';
import { roomStateHere } from './croupier';
import { leftHere } from './dealHere';
import { getIdentityPub } from './keypair';
import { GOODS, listingKey, type GoodKind, type Listing } from './market';
import type { Mark } from './marketList';
import { buildRoomId } from './moduleBuildDoc';
import { isStock } from './stall';

/** Of a listing, what it takes to look for it. */
type Sought = Pick<Listing, 'seller' | 'id' | 'good' | 'until'> & { room: string };
interface Note extends Sought {
  /** When the player looked at the listing last, or their game at the goods. */
  noted: number;
  /** The player looked at the listing themselves. */
  isPicked: boolean;
  mark: Mark | null;
}

const STORE_KEY = 'ssf-market-seen';
/** So many of them are kept for after a reload: those that the player looked at, then the last ones. */
const MOST = 100;
/** One that says the same is written again after so long. */
const AGAIN_MS = 60_000;

let notes: Map<string, Note> | null = null;

const isNote = (value: unknown): value is Note => {
  const { seller, id, good, until, room, noted, isPicked, mark } = (value ?? {}) as Partial<Note>;
  return [seller, id, room].every((text) => typeof text === 'string') && GOODS.some(({ kind }) => kind === good)
    && typeof isPicked === 'boolean' && [until, noted].every(Number.isFinite) && (mark === null || (Number.isFinite(mark?.at) && Number.isFinite(mark?.units)));
};

function read(): Map<string, Note> {
  if (notes) return notes;
  let kept: unknown = null;
  try {
    kept = JSON.parse(globalThis.localStorage.getItem(STORE_KEY) ?? '[]');
  } catch {
    /* none are kept */
  }
  notes = new Map((Array.isArray(kept) ? kept.filter(isNote) : []).map((note) => [listingKey(note), note]));
  return notes;
}

function write(all: Iterable<Note>, now: number): void {
  notes = new Map([...all].filter(({ until }) => until > now).map((note) => [listingKey(note), note]));
  const last = [...notes.values()].sort((one, other) => Number(other.isPicked) - Number(one.isPicked) || other.noted - one.noted).slice(0, MOST);
  try {
    globalThis.localStorage.setItem(STORE_KEY, JSON.stringify(last));
  } catch {
    /* this session only */
  }
}

const sought = ({ seller, id, good, until, place }: Listing): Sought => ({ seller, id, good, until, room: place.room });

/** The player looks at this listing: their game looks for the goods once they are there. */
export function noteLooked(listing: Listing, now = Date.now()): void {
  if (listing.side !== 'sell') return;
  write([...read().values(), { ...sought(listing), noted: now, isPicked: true, mark: markOf(listing) }], now);
}

/** What they saw of it: nothing, if the seller has changed what it is or where since. */
export function markOf(listing: Pick<Listing, 'seller' | 'id' | 'good' | 'place'>): Mark | null {
  const note = read().get(listingKey(listing));
  return note?.good === listing.good && note.room === listing.place.room ? note.mark : null;
}

/** What stands in this room of a player's own, that they sell out of. */
const standing = (owner: string): Crate[] => crates().filter((one) => one.label.by.key === owner && (isStock(one) || (one.stands && isCan(one.id))));

const unitsIn = (ore: Cargo, kind: GoodKind): number => ore[kind] ?? 0;
export const unitsHere = (owner: string, kind: GoodKind): number => standing(owner).reduce((sum, { ore }) => sum + unitsIn(ore, kind), 0);

/** All that the player has here to sell. */
export const stockHere = (): Array<{ kind: GoodKind; units: number }> => {
  const me = getIdentityPub();
  return GOODS.map(({ kind }) => ({ kind, units: unitsHere(me, kind) })).filter(({ units }) => units > 0);
};

/** Look for what is said to be in this room: `shown`, as MARKET has it, and what the player looked
 *  at before. (Not before the room's own state is here: all crates are missing until then.) */
export function tendMarks(shown: readonly Listing[], now = Date.now()): void {
  const room = buildRoomId();
  if (!room || !roomStateHere()) return;
  const all = new Map(read());
  for (const one of shown) {
    if (one.side === 'sell' && one.place.room === room) all.set(listingKey(one), { noted: now, isPicked: false, ...all.get(listingKey(one)), ...sought(one), mark: markOf(one) });
  }
  let isNew = false;
  for (const [key, note] of all) {
    if (note.room !== room || note.until <= now) continue;
    const units = Math.min(unitsHere(note.seller, note.good), leftHere(note, now) ?? Infinity);
    if (note.mark?.units === units && Math.abs(now - note.mark.at) < AGAIN_MS) continue;
    all.set(key, { ...note, noted: now, mark: { at: now, units } });
    isNew = true;
  }
  if (isNew) write(all.values(), now);
}

export function forgetMarksForTest(): void {
  notes = null;
}
