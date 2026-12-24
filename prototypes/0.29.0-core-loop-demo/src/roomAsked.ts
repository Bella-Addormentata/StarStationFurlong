/**
 * 🚪 The rooms the player has just asked for: a pass pasted into ACCESS, a
 * JUMP into a room of that list before it is ready, an invite link the game
 * was opened with, START AT HOME on the title for a home that was not made on
 * this computer, the home the SpacePhone looks for, and the one that LET
 * FRIENDS FIND ME stood for when LIST ME came on, by its CONFIRM or in the
 * Network rows (findMe.ts).
 * For half an hour from the ask, or until they are in the room and the room
 * itself is here, the player counts as waiting for it, and the room's cap says
 * so to this computer's node (`awaited`, roomCap.ts).
 *
 * What the node does with it: where no live route reaches the room and it
 * takes a knock through Chia to get in, the node writes that knock ahead of
 * its other Chia writes, and does not hold it back behind its own listing or
 * another knock of its own (`chia_knock.rs` KnockAsks, `chia_publish.rs`
 * SpacedFrom). That brings the player in some minutes sooner, and makes it
 * easier for an onlooker to tell that those writes are one computer's
 * (docs/TDD/ChiaLanePrivacy.md §5 T4).
 *
 * So only the player's own acts count. The caps of the rooms the game keeps
 * warm in the background (roomPasses.ts) say nothing, and their knocks keep
 * their turn, unless the player asked for that room and has not got there yet.
 * The node goes by the last cap that said so, for half an hour of its own. The
 * asks are kept in memory: after a reload nobody is standing in front of the
 * list.
 */

/** How long the player counts as waiting for a room after asking for it. */
export const WAITED_FOR_MS = 30 * 60_000;

/** When the player asked for which room, by two clocks, in ms: an ask is over
 *  once either says that its half hour is. `now` is the wall clock, which runs
 *  on while the computer sleeps. `steady` may not, and is never set back, so an
 *  ask does not count again when a wall clock that was set back gets to it once
 *  more. The node keeps its half hour the same way (`chia_knock.rs` Moment). */
export class RoomAsks {
  private readonly at = new Map<string, { wall: number; steady: number }>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly steady: () => number = () => performance.now(),
  ) {}

  /** The player asked for `roomId` just now. Asked again, the half hour
   *  counts from the later ask. The asks that have run out are dropped
   *  here, so the list holds no more than half an hour's. */
  ask(roomId: string): void {
    for (const room of [...this.at.keys()]) this.waitsFor(room);
    this.at.set(roomId, { wall: this.now(), steady: this.steady() });
  }

  /** Whether the player asked for `roomId` within the last half hour. One
   *  that has run out is forgotten here. */
  waitsFor(roomId: string): boolean {
    const asked = this.at.get(roomId);
    if (!asked) return false;
    if (this.now() - asked.wall < WAITED_FOR_MS && this.steady() - asked.steady < WAITED_FOR_MS) return true;
    this.at.delete(roomId);
    return false;
  }

  /** When the player asked for `roomId`, on the steady clock, while they wait
   *  for it; null once they do not. */
  askedAt(roomId: string): number | null {
    return this.waitsFor(roomId) ? this.at.get(roomId)?.steady ?? null : null;
  }

  /** The player is in `roomId`, and the room itself is here: that ask is
   *  answered. Left again, the room is one the game keeps warm by itself. */
  answered(roomId: string): void {
    this.at.delete(roomId);
  }
}

const asks = new RoomAsks();

/** The player asked for `roomId` just now (main.ts: USE PASS, JUMP, an invite
 *  link, START AT HOME, the SpacePhone's look for the home, LET FRIENDS FIND
 *  ME once LIST ME is on). */
export function playerAskedFor(roomId: string): void {
  asks.ask(roomId);
}

/** The player stands in `roomId` and the room itself is here (main.ts
 *  joinRoom, and askForRoom for a room that was here when they asked). */
export function playerIsIn(roomId: string): void {
  asks.answered(roomId);
}

/** Whether the player waits for `roomId`: what a provider asks at each cap it
 *  sends for that room (NetworkProvider `setAwaitedProbe`). */
export function playerWaitsFor(roomId: string): boolean {
  return asks.waitsFor(roomId);
}

/** When the player asked for `roomId` (ms, `performance.now`, which times a
 *  room's way in too: roomPasses.ts), while they wait for it; null once they do
 *  not (main.ts: LET FRIENDS FIND ME). */
export function playerAskedAt(roomId: string): number | null {
  return asks.askedAt(roomId);
}
