/**
 * 🧊⛽ Fuel made of ice, and how far REFUEL goes for nothing.
 *
 * An electrolysis machine splits the water of the ice into hydrogen and oxygen,
 * which together are rocket fuel, and they go into the tanks of the module it
 * stands in (iceFuelHere.ts). REFUEL at the helm is free up to FREE_FUEL,
 * wherever the ship is and as often as anybody likes. That reaches the rocks
 * and comes home again, so nobody is ever stranded; what takes more, a long hop
 * or a station's move, takes ice.
 *
 * Pure. Pinned by iceFuel.test.ts.
 */

import { ICE_DAY, rockDay } from './oreRocks';

/** The fuel out of one unit of ice. */
export const FUEL_PER_ICE = 20;

/** REFUEL fills the tanks up to here: a small one (shipDoc.ts TANK_CAPACITY). */
export const FREE_FUEL = 100;

/** Where REFUEL leaves off in tanks that hold so much. It filled any tank until
 *  there was ice to dig. */
export function refuelsTo(capacity: number, now = Date.now()): number {
  return rockDay(now) < ICE_DAY ? capacity : Math.min(FREE_FUEL, capacity);
}

/** How much ice goes into tanks with so much fuel in them: none that they have
 *  no room for the fuel of. */
export function iceThatFits(fuel: number, capacity: number): number {
  return Math.max(0, Math.floor((capacity - fuel) / FUEL_PER_ICE));
}

/** What to tell a player who needs so much fuel and has less: `refuel` while
 *  REFUEL gives that much, else where the rest comes from. */
export function fuelAdvice(needs: number, refuel: string, now = Date.now()): string {
  return needs <= refuelsTo(needs, now)
    ? refuel
    : `REFUEL gives ${FREE_FUEL} at most. For more, put ice into an ELECTROLYSIS MACHINE in this module, and fit FUEL TANKs to hold it.`;
}
