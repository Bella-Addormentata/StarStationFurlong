/**
 * 🏬 A rack: room for four crates on two squares of floor, two next to each other and two over
 * them. A room full of racks is a warehouse.
 *
 * As far as the records go a crate in a rack is a piece of furniture like any other
 * (furnitureDoc.ts), and its record says in which bay of which rack it stands. Where that is
 * goes by where the rack stands, so whoever moves the rack moves what is in it. Where there is
 * no such rack any more, the crate stands on the floor, where the bay was as it was put there.
 *
 * Two players may put a crate in the same bay, not having heard of each other. One of the two
 * has the bay then, the same one for everybody, and the other is on top, until there is room.
 *
 * Pure: no DOM, no docs. Pinned by racks.test.ts.
 */

import type { FurnitureKind, Rot } from './furniture';

export const RACK: FurnitureKind = 'cargo-rack';

/** How high its lower shelf is, and how much higher the next is, m. */
export const SHELF = { low: 0.1, each: 1 } as const;

/** Its bays, as the numbers on them say, less one: the lower two, and the upper two over them.
 *  (What is on top of all has the numbers that follow.) */
export const BAYS: readonly number[] = [0, 1, 2, 3];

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

export interface Place {
  x: number;
  z: number;
  rot: Rot;
}

/** Where on the floor a bay is of the rack that stands here. */
export function bayPlace({ x, z, rot }: Place, no: number): Place {
  const left = bayLeft(no);
  // (Before a rack that isn't turned, at −z, the left is at +x.)
  const [dx, dz] = ([[left, 0], [0, -left], [-left, 0], [0, left]] as const)[rot];
  return { x: x + dx, z: z + dz, rot };
}

/** How high a piece stands: on the floor, but for a crate in a rack. */
export function highOf({ bay }: { bay?: string }): number {
  const at = asBay(bay);
  return at ? bayHigh(at.no) : 0;
}

/** Of all the pieces in a room, have those in a rack be where that is, and none in one that
 *  isn't there. */
export function settleBays<T extends Place & { kind: string; bay?: string }>(all: Map<string, T>): void {
  const taken = new Set<string>();
  const wait: Array<[string, T, Bay]> = [];
  const put = (id: string, piece: T, { rack, no }: Bay): void => {
    const bay = bayOf(rack, no);
    taken.add(bay);
    all.set(id, { ...piece, ...bayPlace(all.get(rack)!, no), bay });
  };
  // (The one whose name comes first has the bay. In a record is no more to go by.)
  for (const [id, piece] of [...all].filter(([, { bay }]) => bay !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const at = piece.kind === 'cargo-crate' ? asBay(piece.bay) : null;
    if (!at || all.get(at.rack)?.kind !== RACK) {
      const { bay: _, ...onFloor } = piece;
      all.set(id, onFloor as T);
      continue;
    }
    // (One that was on top as somebody wrote it down goes back into the bays below that.)
    const bay = { rack: at.rack, no: at.no % BAYS.length };
    if (taken.has(bayOf(bay.rack, bay.no))) wait.push([id, piece, bay]);
    else put(id, piece, bay);
  }
  for (const [id, piece, { rack, no }] of wait) {
    let over = no;
    while (taken.has(bayOf(rack, over))) over += 2;
    put(id, piece, { rack, no: over });
  }
}
