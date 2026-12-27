/**
 * 🪃 The way back of a player who walked into a room: the room that they came from.
 *
 * A door keeps one record of where it leads (doorsDoc.ts). In a hall that many rooms have a door
 * to, it is the one of whoever came first, so others were let out into a room they had never been
 * in ("the lobby I return to from the casino is an OLD lobby"). Whoever leaves by the door that
 * they came in by therefore goes back to where they came from, whatever its record says.
 *
 * Except for a ship: it lets go of one station and docks at another, with the player aboard or
 * not, and then the same door is the way out to where the ship is now.
 *
 * Pure. Pinned by wayBack.test.ts.
 */

import { roomIdFromSeed } from './stationAtlas';

export interface WayBack {
  /** The room that they came into, and the door that they came in by. */
  roomId: string;
  doorId: string;
  /** The address of the one that they came from. */
  seed: string;
}

/** A door that the player leaves by. */
export interface WayOut {
  roomId: string | null;
  doorId: string;
  /** The address that its record names. */
  seed: string;
  /** What is there is docked: it comes and goes. */
  isDock: boolean;
}

/** The address that the player gets to through this door. */
export function addressBehind(out: WayOut, back: WayBack | null): string {
  if (back?.roomId !== out.roomId || back.doorId !== out.doorId) return out.seed;
  return out.isDock && roomIdFromSeed(out.seed) !== roomIdFromSeed(back.seed) ? out.seed : back.seed;
}
