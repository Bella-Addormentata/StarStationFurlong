/**
 * ⚡ The power of the room the player is in, read from its document: what
 * stands in it, its size, the solar panels on its outside and its docks'
 * switches. main.ts tells the station of it, and asks what the whole grid has.
 *
 * The sums are in power.ts and stationPower.ts, and for the air in air.ts and
 * stationAir.ts; powerState.ts and airState.ts keep the answers. Pinned by powerHere.test.ts.
 */

import { airNews } from './air';
import { airHere, playersHere } from './airState';
import { readShorePorts } from './doorPolicy';
import { CO2_UNIT } from './co2';
import { unitsInCrates } from './cratesDoc';
import { readHullPanels, readHullTanks } from './exteriorDoc';
import { readRoomDims } from './floorPlanDoc';
import type { FurnitureKind } from './furniture';
import { readAllFurniture } from './furnitureDoc';
import { cellArea } from './hullPanel';
import { co2Room } from './hullTank';
import { hydrogenGear, modulePower, type ModulePower, type PowerNews } from './power';
import { isBeingBuilt, madeOf, robotsAt } from './robotDoc';
import { isQuad } from './vatSpots';
import { isVat } from './water';
import { ownWater } from './waterDoc';
import { isWatered } from './waterHere';

/** What stands here: 🔌 a charging dock as often as robots share it, as each of
 *  them takes its power, and not at all while it has none. 🔧 The one that it
 *  builds takes as much, and those that wait for that nothing yet, 📈 nor what is broken. */
function kindsHere(): FurnitureKind[] {
  const all = [...readAllFurniture()];
  const robots = robotsAt(all.filter(([, { kind }]) => kind === 'charging-dock').map(([id]) => id));
  const isAtWork = (id: string): boolean => isBeingBuilt(id) && !madeOf(id)?.done;
  const powered = (id: string, i: number, at: string[]): boolean => !isBeingBuilt(id) || at.findIndex(isAtWork) === i;
  return all.flatMap(([id, { kind }]) => (kind === 'charging-dock' ? robots.get(id)!.filter(powered).map(() => kind) : [kind]));
}
/** 🌱 How many racks here have plants with water. */
const racksHere = (): number => [...readAllFurniture()].filter(([id, { kind }]) => kind === 'plant-rack' && isWatered(id)).length;
const own = (): ModulePower => modulePower(readRoomDims(), kindsHere(), cellArea(readHullPanels()));

/** What this room uses and makes, line by line, first of all what the air for a
 *  crowd takes, where that falls on this room (stationAir.ts). */
export function powerHere(): ModulePower {
  const power = own();
  const watts = airHere()?.takesHere ?? 0;
  return watts === 0 ? power : { ...power, uses: [{ name: 'air for a crowd', count: 1, watts }, ...power.uses], use: power.use + watts };
}

/** What the station hears of it, and of its air, players, CO₂ tanks, water, crates and clone vats.
 *  (Not what a crowd takes: each game works that out by itself.) `said`: how many players
 *  it last heard were here (airState.ts playersHere). */
export function powerNewsHere(said = 0): PowerNews {
  const { use, make } = own();
  const shoreOff = readShorePorts().filter(({ off }) => off).map(({ doorId }) => doorId);
  const kinds = kindsHere();
  const { ids: _, ...water } = ownWater();
  const co2Tank = co2Room(readHullTanks()) * CO2_UNIT;
  const crated = unitsInCrates();
  const vats = kinds.filter(isVat).length;
  const quads = kinds.filter(isQuad).length;
  return {
    use, make, ...hydrogenGear(kinds), ...(shoreOff.length > 0 && { shoreOff }),
    air: airNews(readRoomDims(), kinds, racksHere(), playersHere(said)),
    ...(co2Tank > 0 && { co2Tank }),
    ...((water.brought > 0 || water.pools.length > 0 || water.owes || water.lent || water.tanks) && { water }),
    ...(crated > 0 && { crated }),
    ...(vats > 0 && { vats }),
    ...(quads > 0 && { quads }),
  };
}
