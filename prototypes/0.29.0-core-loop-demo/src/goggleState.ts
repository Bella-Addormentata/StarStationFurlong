/**
 * 🥽 Whether this player wears the flight goggles right now (flightGoggles.ts).
 *
 * Its own tiny module so the helm console's builder (furniture.ts) can take
 * the goggles off the desk while they are worn without importing the
 * goggles' renderer. Local only: another player at the console still sees
 * them on the desk.
 */

let worn = false;
/** The helm console (its furniture item id) they were taken from, if known. */
let wornAt: string | null = null;

export function gogglesWorn(): boolean {
  return worn;
}

/** Put on (from the console `at`, when known) or taken off. */
export function setGogglesWorn(on: boolean, at: string | null = null): void {
  worn = on;
  wornAt = on ? at : null;
}

/** Are the goggles of the console `itemId` worn? Only that console's pair
 *  leaves its desk: another helm in the room keeps its own. */
export function gogglesWornFrom(itemId: string): boolean {
  return worn && (wornAt === null || wornAt === itemId);
}
