/**
 * 🧊⛽ Ice out of the player's own pack (orePack.ts) into the tanks of the
 * module they are in, as the fuel an electrolysis machine makes of it
 * (iceFuel.ts), 💧 or water out of the water tanks (waterHere.ts). Pinned by
 * iceFuelHere.test.ts.
 */

import { roomStateHere } from './croupier';
import { FUEL_PER_ICE, iceThatFits } from './iceFuel';
import { iceFuelOf, noteIceFuel } from './iceFuelDoc';
import { buildRoomId } from './moduleBuildDoc';
import { fuelFor, readPack, spendIce, splitWater, withPack } from './orePack';
import { capacityOf, type PropellantGauge } from './propellants';
import { letSpareGo, readFuelLevel, refoldFuel } from './shipDoc';
import { takeIceFuelOnRoute } from './shipRoute';
import { propellantGauges, shipTanks } from './shipTanks';
import { noteSplit, noteWaterOfPack, splitOf, waterHere } from './waterHere';

/** What is in this module's tanks, and what they hold: as fuel, ⚗️ and of
 *  hydrogen and oxygen where a tank is for one alone. */
export function tanksHere(): { fuel: number; capacity: number; propellants: PropellantGauge[] } {
  const tanks = shipTanks();
  const capacity = capacityOf(tanks);
  return { fuel: readFuelLevel(capacity), capacity, propellants: propellantGauges(tanks) };
}

/** What this player's pack brought here is in the module's record, 💧 and what its
 *  player made of the water. */
function noteBrought(): void {
  const brought = fuelFor(buildRoomId());
  if (brought) noteIceFuel(brought.pack, brought.all);
  noteWaterOfPack();
}

/** Make fuel of the ice in the player's pack, as much as there is and there is
 *  room for in the tanks: how much ice that was; or why it could not be done. */
export async function fuelFromIce(): Promise<number | 'coming' | 'unsaved'> {
  if (!roomStateHere()) return 'coming';
  const roomId = buildRoomId();
  return withPack(() => {
    // Another tab may have been first, or the player have left.
    if (buildRoomId() !== roomId) return 0;
    noteBrought();
    const { fuel, capacity } = tanksHere();
    const units = Math.min(iceThatFits(fuel, capacity), readPack().ice);
    if (units < 1) return 0;
    const brought = spendIce(units, roomId, iceFuelOf, FUEL_PER_ICE);
    if (!brought) return 'unsaved';
    noteIceFuel(brought.pack, brought.all);
    letSpareGo(capacity);
    return units;
  });
}

/** 💧 …or of the water that no pool needs, of as much as went in here (water.ts)
 *  and there is room for. `may`: whether the player may, asked when it is this
 *  one's turn at the pack, which keeps count of it. */
export async function fuelFromWater(may: () => boolean): Promise<number | 'coming' | 'unsaved'> {
  if (!roomStateHere()) return 'coming';
  const roomId = buildRoomId();
  return withPack(() => {
    if (buildRoomId() !== roomId || !may()) return 0;
    noteBrought();
    const { fuel, capacity } = tanksHere();
    const units = Math.min(iceThatFits(fuel, capacity), waterHere().own);
    if (units < 1) return 0;
    const made = splitWater(units, roomId, splitOf, FUEL_PER_ICE);
    if (!made) return 'unsaved';
    noteSplit(made.pack, made.all);
    letSpareGo(capacity);
    return units;
  });
}

/** The module's record has what was brought, 🚏 and so has the timetable of a
 *  ferry on its route: looked at once a second (main.ts tendBuilds), like the
 *  water (waterHere.ts settleWater). In everybody's game, as anybody aboard may
 *  put ice in, and a ferry may be out of fuel with nobody at its helm. */
export function settleIceFuel(): void {
  if (!roomStateHere()) return;
  noteBrought();
  const { capacity } = tanksHere();
  refoldFuel(capacity);
  takeIceFuelOnRoute(capacity);
}
