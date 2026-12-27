/**
 * 🚏 The gate of the official station. From the day on that a clone takes anything (cloneCost.ts)
 * nobody beams to a station without a clone vat, and a new player has no ship to go there with: a
 * friend's ship or a ferry has to fetch them. So SSF-WELCOME gets a gate for those, with AUTO-DOCK
 * on: a ferry stops there for whoever waits.
 *
 * Its owner's game fits it, once, as they are in there: nobody else changes its doors. A gate that
 * it has by then stays as it is, and one that they take off stays off.
 *
 * Pinned by welcomeGate.test.ts.
 */

import type * as Y from 'yjs';
import { LEGACY_ID_WALL, doorExistsIn, doorsIn, type DoorWall } from './doorLayoutDoc';
import { dockPortsIn, fitDockPortIn, takesGuestsIn } from './doorPolicy';
import { readDoorFrom } from './doorsDoc';
import { doorsHeldIn } from './moduleBuildDoc';

/** In the module's `roomInfo`: this is done. */
const GIVEN = 'gateGiven';

const ACROSS: Record<DoorWall, DoorWall> = { 'x+': 'x-', 'x-': 'x+', 'y+': 'y-', 'y-': 'y+' };

/** A door that leads nowhere, that anybody may use, and that has space outside for a ship: first
 *  one across from the way to the rest of the station. */
function freeDoor(doc: Y.Doc, hasSpace: (doorId: string) => boolean): string | null {
  const own = doorsIn(doc) ?? [];
  // (A module from before layouts has the four doors that all had then.)
  const doors = own.length > 0 ? own : Object.keys(LEGACY_ID_WALL).filter((id) => doorExistsIn(doc, id)).map((id) => ({ doorId: id, wall: LEGACY_ID_WALL[id] }));
  const leads = (doorId: string): boolean => readDoorFrom(doc, doorId)?.paired === true;
  const joined = new Set(doors.filter(({ doorId }) => leads(doorId)).map(({ wall }) => wall));
  const isAcross = ({ wall }: { wall?: DoorWall }): boolean => wall !== undefined && joined.has(ACROSS[wall]);
  const held = doorsHeldIn(doc);
  return doors.filter(({ doorId }) => !leads(doorId) && !held.has(doorId) && takesGuestsIn(doc, doorId) && hasSpace(doorId))
    .sort((a, b) => Number(isAcross(b)) - Number(isAcross(a)) || (a.doorId < b.doorId ? -1 : 1))[0]?.doorId ?? null;
}

/** Whether a gate was fitted now. (Its number it gets like any other: main.ts numbers those that
 *  have none.) */
export function giveWelcomeGate(doc: Y.Doc, hasSpace: (doorId: string) => boolean): boolean {
  const info = doc.getMap('roomInfo');
  if (info.get(GIVEN) === true) return false;
  const hasOne = dockPortsIn(doc).length > 0;
  const doorId = hasOne ? null : freeDoor(doc, hasSpace);
  if (!hasOne && doorId === null) return false; // (another time a door may be free)
  doc.transact(() => {
    if (doorId !== null) fitDockPortIn(doc, doorId, null, true);
    info.set(GIVEN, true);
  });
  return doorId !== null;
}
