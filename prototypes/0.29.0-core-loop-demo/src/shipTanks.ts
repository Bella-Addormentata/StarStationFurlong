/**
 * ⛽ The fuel tanks this module has, of both kinds: the small ones a player
 * mounts in EDIT ROOM or EDIT HULL (furniture.ts, TANK_CAPACITY each), and the
 * long ones the construction robots put round the hull, which hold the more
 * the bigger they are (exteriorDoc.ts, hullTank.ts). Every screen that counts
 * tanks, and all that draws on them, asks here, so that no two disagree.
 * ferryDoc.ts counts those of another module from its own doc.
 */

import { readHullTanks } from './exteriorDoc';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import { tankHolds } from './hullTank';
import { TANK_CAPACITY } from './shipDoc';

/** What each of them holds, the small ones first. Fuel fills them in this
 *  order (crtFlightDisplays.ts draws it so). */
export function shipTanks(): number[] {
  return [
    ...FURNITURE.filter((i) => FURNITURE_DEFS[i.kind]?.functions?.includes('fuelTank')).map(() => TANK_CAPACITY),
    ...readHullTanks().map(tankHolds),
  ];
}

/** What they hold together. */
export function capacityOf(tanks: readonly number[]): number {
  return tanks.reduce((sum, holds) => sum + holds, 0);
}

/** "2 × 100 + 6 × 2,400": how many there are of each size. */
export function tanksBySize(tanks: readonly number[]): string {
  return [...new Set(tanks)].sort((a, b) => a - b)
    .map((holds) => `${tanks.filter((t) => t === holds).length} × ${holds.toLocaleString('en-US')}`)
    .join(' + ');
}
