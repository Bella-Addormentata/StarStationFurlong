/**
 * ⛽ The tanks this module has, of both kinds: the small ones a player mounts in
 * EDIT ROOM or EDIT HULL (furniture.ts, TANK_CAPACITY each), and the long ones
 * the construction robots put round the hull, which hold the more the bigger
 * they are (exteriorDoc.ts, hullTank.ts), ⚗️ fuel or hydrogen or oxygen alone.
 * Every screen that counts tanks, and all that draws on them, asks here, so that
 * no two disagree. ferryDoc.ts counts those of another module from its own doc.
 */

import { readHullTanks } from './exteriorDoc';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import { engineTanks } from './hullTank';
import { PROPELLANTS, apartIn, capacityOf, type PropellantGauge, type Tank, type TankKind } from './propellants';
import { TANK_CAPACITY, readPropellants, setOwnTanks, tankRoom } from './shipDoc';

/** The small ones. */
export const smallTanks = (): Tank[] =>
  FURNITURE.filter((i) => FURNITURE_DEFS[i.kind]?.functions?.includes('fuelTank')).map(() => ({ kind: 'fuel', holds: TANK_CAPACITY }));

/** All of them that an engine has something of, the small ones first. Fuel fills
 *  them in this order (crtFlightDisplays.ts draws it so). */
export const shipTanks = (): Tank[] => [...smallTanks(), ...engineTanks(readHullTanks())];

setOwnTanks(() => apartIn(engineTanks(readHullTanks())));

/** ⚗️ A gauge for each of the two. None on a ship whose tanks are all for both,
 *  with as much of one in them as of the other: the fuel gauge says it. (🛢️ That
 *  they can have more of one comes of gas cans, gasCanHere.ts.) */
export function propellantGauges(tanks: readonly Tank[]): PropellantGauge[] {
  const capacity = capacityOf(tanks);
  const [level, room] = [readPropellants(capacity), tankRoom(capacity)];
  if (level.hydrogen === level.oxygen && tanks.every(({ kind }) => kind === 'fuel')) return [];
  return PROPELLANTS.map((one) => ({ one, level: level[one], holds: room[one] }));
}

/** "2 × 100 + 6 × 2,400": how many there are of each size, ⚗️ and "hydrogen
 *  2 × 4,800, oxygen 1 × 9,600" after that. */
export function tanksBySize(tanks: readonly Tank[]): string {
  const sizes = (kind: TankKind): string => {
    const holds = tanks.filter((t) => t.kind === kind).map((t) => t.holds);
    return [...new Set(holds)].sort((a, b) => a - b)
      .map((size) => `${holds.filter((h) => h === size).length} × ${size.toLocaleString('en-US')}`)
      .join(' + ');
  };
  return [sizes('fuel'), ...PROPELLANTS.map((one) => sizes(one) && `${one} ${sizes(one)}`)].filter(Boolean).join(', ');
}
