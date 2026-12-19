/**
 * 🥽 Whether this player wears the flight goggles right now (flightGoggles.ts).
 *
 * Its own tiny module so the helm console's builder (furniture.ts) can take
 * the goggles off the desk while they are worn without importing the
 * goggles' renderer. Local only: another player at the console still sees
 * them on the desk.
 */

let worn = false;

export function gogglesWorn(): boolean {
  return worn;
}

export function setGogglesWorn(on: boolean): void {
  worn = on;
}
