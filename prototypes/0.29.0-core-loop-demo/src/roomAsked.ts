/**
 * 🚪 The rooms the player has just asked for: a pass pasted into ACCESS, a
 * JUMP into a room of that list before it is ready, an invite link the game
 * was opened with, the home the SpacePhone looks for.
 * For half an hour from the ask the player counts as waiting for that room,
 * and the room's cap says so to this computer's node (`awaited`, roomCap.ts).
 *
 * What the node does with it: where no live route reaches the room and it
 * takes a knock through Chia to get in, the node writes that knock ahead of
 * its other Chia writes, and does not hold it back behind its own listing or
 * another knock of its own (`chia_knock.rs` KnockAsks, `chia_publish.rs`
 * SpacedFrom). That brings the player in some minutes sooner, and makes it
 * easier for an onlooker to tell that those writes are one computer's
 * (docs/TDD/ChiaLanePrivacy.md §5 T4).
 *
 * So only the player's own acts count. The rooms the game keeps warm in the
 * background (roomPasses.ts) are waited for by nobody, their caps say nothing,
 * and their knocks keep their turn. The asks are kept in memory: after a
 * reload nobody is standing in front of the list.
 */

/** How long the player counts as waiting for a room after asking for it. */
export const WAITED_FOR_MS = 30 * 60_000;

/** When the player asked for which room. `now` is the clock, in ms. */
export class RoomAsks {
  private readonly at = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The player asked for `roomId` just now. Asked again, the half hour
   *  counts from the later ask. The asks that have run out are dropped
   *  here, so the list holds no more than half an hour's. */
  ask(roomId: string): void {
    const now = this.now();
    for (const [room, asked] of this.at) {
      if (now < asked || now - asked >= WAITED_FOR_MS) this.at.delete(room);
    }
    this.at.set(roomId, now);
  }

  /** Whether the player asked for `roomId` within the last half hour. A clock
   *  set back since the ask says no. */
  waitsFor(roomId: string): boolean {
    const asked = this.at.get(roomId);
    if (asked === undefined) return false;
    const since = this.now() - asked;
    if (since >= 0 && since < WAITED_FOR_MS) return true;
    this.at.delete(roomId);
    return false;
  }

  /** When the player asked for `roomId`, on this list's clock, while they wait
   *  for it; null once they do not. */
  askedAt(roomId: string): number | null {
    return this.waitsFor(roomId) ? this.at.get(roomId) ?? null : null;
  }
}

const asks = new RoomAsks();

/** The player asked for `roomId` just now (main.ts: USE PASS, JUMP, an invite
 *  link, the SpacePhone's look for the home). */
export function playerAskedFor(roomId: string): void {
  asks.ask(roomId);
}

/** Whether the player waits for `roomId`: what a provider asks at each cap it
 *  sends for that room (NetworkProvider `setAwaitedProbe`). */
export function playerWaitsFor(roomId: string): boolean {
  return asks.waitsFor(roomId);
}

/** When the player asked for `roomId` (ms, `Date.now`), while they wait for
 *  it; null once they do not (main.ts: LET FRIENDS FIND ME). */
export function playerAskedAt(roomId: string): number | null {
  return asks.askedAt(roomId);
}
