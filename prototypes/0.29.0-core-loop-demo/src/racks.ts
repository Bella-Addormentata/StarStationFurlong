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
 * has the bay then, the same one for everybody. The other is in the one over that, or under it,
 * or on top of the rack until there is room.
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

/** So far before a rack, and behind it, a fox stands in the middle of it, m. */
const MIDDLE = 1.05;

/** These two places, of a rack that stands here. */
export const sidesOf = ({ x, z, rot }: Place): Array<{ x: number; z: number }> => [-MIDDLE, MIDDLE].map((out) => {
  const [dx, dz] = ([[0, out], [out, 0], [0, -out], [-out, 0]] as const)[rot];
  return { x: x + dx, z: z + dz };
});

/** How high a piece stands: on the floor, but for a crate in a rack. */
export function highOf({ bay }: { bay?: string }): number {
  const at = asBay(bay);
  return at ? bayHigh(at.no) : 0;
}

/** Of all the pieces in a room, have those in a rack be where that is, and none in one that
 *  isn't there. (Whoever writes them down as they come out changes nothing with that.) */
export function settleBays<T extends Place & { kind: string; bay?: string }>(all: Map<string, T>): void {
  const taken = new Set<string>();
  const inRacks: Array<[string, T, Bay]> = [];
  for (const [id, piece] of all) {
    if (piece.bay === undefined) continue;
    const at = piece.kind === 'cargo-crate' ? asBay(piece.bay) : null;
    if (at && all.get(at.rack)?.kind === RACK) {
      inRacks.push([id, piece, at]);
      continue;
    }
    const { bay: _, ...onFloor } = piece;
    all.set(id, onFloor as T);
  }
  const put = (id: string, piece: T, { rack, no }: Bay): void => {
    const bay = bayOf(rack, no);
    taken.add(bay);
    all.set(id, { ...piece, ...bayPlace(all.get(rack)!, no), bay });
  };
  // (The one whose name comes first has the bay. In a record is no more to go by.)
  const wait = inRacks.sort(([a], [b]) => (a < b ? -1 : 1)).filter(([id, piece, at]) => {
    if (at.no >= BAYS.length || taken.has(bayOf(at.rack, at.no))) return true;
    put(id, piece, at);
    return false;
  });
  // The others are where there is still room on that side of the rack, or else on top of it: of
  // those that somebody wrote down as on top the lowest first.
  for (const [id, piece, { rack, no }] of wait.sort(([, , a], [, , b]) => a.no - b.no)) {
    let free = no % 2;
    while (taken.has(bayOf(rack, free))) free += 2;
    put(id, piece, { rack, no: free });
  }
}
