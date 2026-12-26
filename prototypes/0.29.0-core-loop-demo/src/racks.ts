/**
 * 🏬 A rack: room for four crates on two squares of floor, two next to each other and two over
 * them. A room full of racks is a warehouse. 🗄️ And one for machines (stationMachines.ts): four
 * slots, one over the other, on one square. A room full of those is a data center.
 *
 * As far as the records go a crate in a rack is a piece of furniture like any other
 * (furnitureDoc.ts), and its record says in which bay of which rack it stands. Where that is
 * goes by where the rack stands, so whoever moves the rack moves what is in it. Where there is
 * no such rack any more, the crate stands on the floor, where the bay was as it was put there.
 * 🗄️ The same goes for a machine: its record has the lowest of the slots that it takes.
 *
 * Two players may put a crate in the same bay, not having heard of each other. One of the two
 * has the bay then, the same one for everybody. The other is in the one over that, or under it,
 * or on top of the rack until there is room. 🗄️ A machine goes wherever in the rack it fits.
 *
 * Pure: no DOM, no docs. Pinned by racks.test.ts and machineRacks.test.ts.
 */

import type { FurnitureKind, Rot } from './furniture';
import { machineOf } from './stationMachines';

export const RACK: FurnitureKind = 'cargo-rack';
export const MACHINE_RACK: FurnitureKind = 'machine-rack';

export const isRack = (kind: string): boolean => kind === RACK || kind === MACHINE_RACK;

/** The kind of rack that a thing goes in, or undefined for what goes in none. */
export const rackFor = (kind: string): FurnitureKind | undefined => (kind === 'cargo-crate' ? RACK : machineOf(kind) && MACHINE_RACK);

/** How high its lower shelf is, and how much higher the next is, m. */
export const SHELF = { low: 0.1, each: 1 } as const;

/** Its bays, as the numbers on them say, less one: the lower two, and the upper two over them.
 *  (What is on top of all has the numbers that follow.) 🗄️ And the slots of one for machines, from
 *  the lowest up. */
export const BAYS: readonly number[] = [0, 1, 2, 3];

/** 🗄️ The same of a rack for machines, and how high its roof is, m. */
export const SLOT = { low: 0.1, each: 0.5, roof: 0.1 } as const;

/** How many of a rack's places this takes. (It begins at one of which there is a whole number of
 *  such things below, so two medium machines fill a rack, whichever went in first.) */
export const placesOf = (kind: string): number => machineOf(kind)?.slots ?? 1;

/** So high the frame round it is there, m (floorFrame.ts). */
export const tallInRack = (kind: string): number => (rackFor(kind) === MACHINE_RACK ? placesOf(kind) * SLOT.each - 0.06 : 0.8);

/** All the places that it has if this is the lowest. */
export const placesFrom = (no: number, kind: string): number[] => Array.from({ length: placesOf(kind) }, (_, i) => no + i);

/** Can it begin there, in the rack itself and not on top of it? */
export const fitsFrom = (no: number, kind: string): boolean => no % placesOf(kind) === 0 && no + placesOf(kind) <= BAYS.length;

/** Which bay of which rack, as a crate's record says it… */
export const bayOf = (rack: string, no: number): string => `${rack}:${no}`;

export interface Bay {
  rack: string;
  no: number;
}

/** …and what that says, or null for anything else. */
export function asBay(value: unknown): Bay | null {
  const [, rack, no] = (typeof value === 'string' && /^([^]{1,128}):(\d{1,3})$/.exec(value)) || [];
  return rack ? { rack, no: Number(no) } : null;
}

/** So far to the left of a rack's middle this bay is, as one stands before it, m… */
export const bayLeft = (no: number): number => (no % 2 === 0 ? 0.5 : -0.5);
/** …and so high is its floor. */
export const bayHigh = (no: number): number => SHELF.low + Math.floor(no / 2) * SHELF.each;
/** 🗄️ And that of a slot. */
export const slotHigh = (no: number): number => SLOT.low + no * SLOT.each + (no < BAYS.length ? 0 : SLOT.roof);

/** So far to the left of its rack's middle a thing like this is there, m. */
export const leftOf = (kind: string, no: number): number => (rackFor(kind) === MACHINE_RACK ? 0 : bayLeft(no));

export interface Place {
  x: number;
  z: number;
  rot: Rot;
}

/** Where on the floor a crate is in this bay of the rack that stands here, 🗄️ or a machine in this
 *  slot. */
export function bayPlace({ x, z, rot }: Place, no: number, kind: string = 'cargo-crate'): Place {
  const left = leftOf(kind, no);
  // (Before a rack that isn't turned, at −z, the left is at +x.)
  const [dx, dz] = ([[left, 0], [0, -left], [-left, 0], [0, left]] as const)[rot];
  return { x: x + dx, z: z + dz, rot };
}

/** So far before a rack, and behind it, a fox stands in the middle of it, m. */
const MIDDLE = 1.05;

/** These two places, of a rack that stands here. */
export const sidesOf = ({ x, z, rot }: Place): Array<{ x: number; z: number }> => [-MIDDLE, MIDDLE].map((out) => {
  const [dx, dz] = ([[0, out], [out, 0], [0, -out], [-out, 0]] as const)[rot];
  return { x: x + dx, z: z + dz };
});

/** Those of them from which one gets at what is in it: 🗄️ one for machines is closed behind. */
export const waysTo = (kind: string, at: Place): Array<{ x: number; z: number }> => sidesOf(at).slice(0, kind === MACHINE_RACK ? 1 : 2);

/** How high a piece stands: on the floor, but for a crate in a rack, 🗄️ or a machine. */
export function highOf({ kind, bay }: { kind: string; bay?: string }): number {
  const at = asBay(bay);
  return !at ? 0 : (rackFor(kind) === MACHINE_RACK ? slotHigh : bayHigh)(at.no);
}

/** Of all the pieces in a room, have those in a rack be where that is, and none in one that
 *  isn't there. (Whoever writes them down as they come out changes nothing with that.) */
export function settleBays<T extends Place & { kind: string; bay?: string }>(all: Map<string, T>): void {
  const taken = new Set<string>();
  const inRacks: Array<[string, T, Bay]> = [];
  for (const [id, piece] of all) {
    if (piece.bay === undefined) continue;
    const at = asBay(piece.bay);
    if (at && rackFor(piece.kind) !== undefined && all.get(at.rack)?.kind === rackFor(piece.kind)) {
      inRacks.push([id, piece, at]);
      continue;
    }
    const { bay: _, ...onFloor } = piece;
    all.set(id, onFloor as T);
  }
  const isFree = ({ kind }: T, rack: string, no: number): boolean => !placesFrom(no, kind).some((one) => taken.has(bayOf(rack, one)));
  const put = (id: string, piece: T, { rack, no }: Bay): void => {
    for (const one of placesFrom(no, piece.kind)) taken.add(bayOf(rack, one));
    all.set(id, { ...piece, ...bayPlace(all.get(rack)!, no, piece.kind), bay: bayOf(rack, no) });
  };
  // (The one whose name comes first has the bay. In a record is no more to go by.)
  const wait = inRacks.sort(([a], [b]) => (a < b ? -1 : 1)).filter(([id, piece, at]) => {
    if (!fitsFrom(at.no, piece.kind) || !isFree(piece, at.rack, at.no)) return true;
    put(id, piece, at);
    return false;
  });
  // The others are where there is still room on that side of the rack, or else on top of it: of
  // those that somebody wrote down as on top the lowest first.
  for (const [id, piece, { rack, no }] of wait.sort(([, , a], [, , b]) => a.no - b.no)) {
    const [from, step] = rackFor(piece.kind) === RACK ? [no % 2, 2] : [0, placesOf(piece.kind)];
    let free = from;
    while (!isFree(piece, rack, free)) free += step;
    put(id, piece, { rack, no: free });
  }
}
