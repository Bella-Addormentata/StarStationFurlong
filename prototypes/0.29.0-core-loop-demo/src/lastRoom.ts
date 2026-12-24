/**
 * 🧭 The room the player was last in, where every start goes back to (owner,
 * 2026-12-22: "The player should always load at their last known location").
 *
 * Kept on this computer, as the way in that the last visit had, with what a
 * pass pasted there has added to it:
 *
 *  - A room counts once its own state has been here (main.ts joinRoomAtEpoch).
 *    The empty copy of a room that never answered is no place to go back to.
 *  - It stays kept when a start cannot open it, and is tried again. It used to
 *    be forgotten then, and the start made the player a module instead.
 *  - This install's own module is kept as the word `own`: its way in is this
 *    computer's node, which has another address at every start. A game from
 *    before this file kept nothing for it, so where nothing is kept the last
 *    room is the own module, if there is one.
 *
 * No last room at all is a player who has been nowhere yet and has no module.
 * They start at the welcome room (welcomeOnly.ts), and no module is made.
 *
 * Beside it is when the player was there last on this computer. They may have
 * been elsewhere on another one since, and the newest room counts then
 * (lastRoomKeeper.ts).
 */
import type { RoomBootstrap } from './network/protocol';
import { latin1Json } from './network/roomCap';

const KEY = 'ssf-last-room';
/** Reads as no room at all in a game from before it, which then opens the
 *  install's own module: the same room. */
const OWN = 'own';
const AT_KEY = 'ssf-last-room-at';

export interface LastRoom {
  roomId: string;
  /** The way in. Null for this install's own module, which needs none. */
  boot: RoomBootstrap | null;
}

/** What this computer knows of the rooms (main.ts hands it in). */
export interface LastRoomFacts {
  /** The id this install's own module has, or would have (identity.ts
   *  getDefaultRoomId): it is there from the first start on. */
  ownRoomId: string;
  /** There is such a module: this computer has been in it. */
  ownMade: boolean;
  /** The module was taken apart (stationAtlas.ts isDismantled). */
  gone(roomId: string): boolean;
  /** Read and check a way in; null for one that is none. */
  decode(raw: string): RoomBootstrap | null;
}

/** What is kept, as it is, to be put back later; null for nothing. */
export function storedLastRoom(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null; // privacy mode
  }
}

/** Put back what `storedLastRoom` gave. */
export function putLastRoom(raw: string | null): void {
  try {
    if (raw === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, raw);
  } catch {
    /* privacy mode: going back is best effort */
  }
}

/** When the player was last in a room on this computer, in ms; 0 where that is
 *  not known, which is before any other time. */
export function lastRoomAt(): number {
  try {
    const at = Number(localStorage.getItem(AT_KEY));
    return Number.isSafeInteger(at) && at > 0 ? at : 0;
  } catch {
    return 0; // privacy mode
  }
}

export function putLastRoomAt(at: number): void {
  try {
    if (at > 0) localStorage.setItem(AT_KEY, String(at));
    else localStorage.removeItem(AT_KEY);
  } catch {
    /* privacy mode */
  }
}

/** The player is in this room now. */
export function noteLastRoom(boot: RoomBootstrap, ownRoomId: string): void {
  putLastRoom(boot.roomId === ownRoomId ? OWN : btoa(latin1Json(boot)));
}

export function readLastRoom(f: LastRoomFacts): LastRoom | null {
  const raw = storedLastRoom();
  const boot = raw !== null && raw !== OWN ? f.decode(raw) : null;
  if (boot && boot.roomId !== f.ownRoomId && !f.gone(boot.roomId)) return { roomId: boot.roomId, boot };
  const own = raw === OWN || boot?.roomId === f.ownRoomId || f.ownMade;
  return own && !f.gone(f.ownRoomId) ? { roomId: f.ownRoomId, boot: null } : null;
}
