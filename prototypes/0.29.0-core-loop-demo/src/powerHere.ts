/**
 * ⚡ The power of the room the player is in, read from its document: what
 * stands in it, its size, the solar panels on its outside and its docks'
 * switches. main.ts tells the station of it, and asks what the whole grid has.
 *
 * The sums are in power.ts and stationPower.ts, and powerState.ts keeps the
 * answer. Pinned by powerHere.test.ts.
 */

import { readShorePorts } from './doorPolicy';
import { readHullPanels } from './exteriorDoc';
import { readRoomDims } from './floorPlanDoc';
import { readAllFurniture } from './furnitureDoc';
import { cellsOn } from './hullPanel';
import { modulePower, type ModulePower, type PowerNews } from './power';

/** What this room uses and makes, line by line. */
export function powerHere(): ModulePower {
  const cells = readHullPanels().reduce((sum, panel) => sum + cellsOn(panel), 0);
  return modulePower(readRoomDims(), [...readAllFurniture().values()].map(({ kind }) => kind), cells);
}

/** What the station hears of it. */
export function powerNewsHere(): PowerNews {
  const { use, make } = powerHere();
  const shoreOff = readShorePorts().filter(({ off }) => off).map(({ doorId }) => doorId);
  return { use, make, ...(shoreOff.length > 0 && { shoreOff }) };
}
