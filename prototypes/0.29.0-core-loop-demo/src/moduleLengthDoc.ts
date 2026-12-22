/**
 * ↔️ A room's own module made longer or shorter, in the docs: what keeps it
 * from that, read as of now, the start of the job, and its end, when
 * everything in the room gets its new place in one transaction
 * (moduleLength.ts works them out). While the robots work, moduleBuildDoc.ts
 * keeps the job like any other of theirs.
 *
 * Whether the local player may do either is the caller's to ask (docking.ts).
 */

import {
  defaultDoorLayoutRecords, doorDisplayName, doorSetIsAuthoritative, markDoorSetAuthoritative, readAllDoorLayout, writeDoorLayout, type DoorWall,
} from './doorLayoutDoc';
import { readDoor, transactDoorWrites } from './doorsDoc';
import { TILE_SIZE, clearDoorSlide, readCupolaWalls, readRoomDims, writeRoomLength, type RoomDims } from './floorPlanDoc';
import { readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { chainBoxes } from './hull';
import { jobIdOf, type LengthBuild } from './moduleBuild';
import { doorsHeld, finishModuleBuild, startModuleBuild } from './moduleBuildDoc';
import { inTheWay, itemOf, newMiddle, withLength, type RoomLayout } from './moduleLength';
import { acrossOf, lengthOf, lengthSteps, ringsBill } from './moduleSize';
import { readRobotConfig, writeRobotConfig, type RobotConfig } from './robotDoc';
import { boxesOverlap } from './roomFit';
import { atlasLayout, moduleOnDoor, modulesOverlap, ownValue, readAtlas, type PlacedModule } from './stationAtlas';
import { readAllWindowLayout, writeWindowLayout } from './windowLayoutDoc';

/** Everything in the room that has a place in it, as of now. */
function layoutNow(): RoomLayout {
  const furniture = readAllFurniture();
  const robots = new Map<string, RobotConfig>();
  for (const [id, f] of furniture) {
    const config = f.kind === 'charging-dock' ? readRobotConfig(id) : null;
    if (config) robots.set(id, config);
  }
  return {
    dims: readRoomDims(),
    furniture,
    // A room from before doors had records of their own has its four.
    doors: doorSetIsAuthoritative() ? readAllDoorLayout() : defaultDoorLayoutRecords(),
    windows: readAllWindowLayout(),
    cupolas: readCupolaWalls(),
    robots,
  };
}

/** The module as it will stand, in the measure of the room as it is. */
export function changedModule({ dims, end, to }: Pick<LengthBuild, 'dims' | 'end' | 'to'>): PlacedModule {
  return { ...newMiddle(dims, end, to), rotY: 0, dims: to };
}

/** What stands outside where the module would come to, or null. `onCap`: the
 *  doors of that end, whose ports go along. */
function grownInto(roomId: string, job: Pick<LengthBuild, 'dims' | 'end' | 'to'>, onCap: ReadonlySet<string>): string | null {
  const grown = changedModule(job);
  const joined = atlasLayout(roomId, 8).find((m) => modulesOverlap(grown, m));
  if (joined) return joined.name;
  for (const b of doorsHeld().values()) {
    if (b.kind === 'new' && modulesOverlap(grown, moduleOnDoor(b.doorId, b.pairing, b.dims))) return `${b.name}, which is being built`;
  }
  // The new rings lie between the end as it is and as it will be.
  const [half, side] = [(lengthOf(job.dims) * TILE_SIZE) / 2, (acrossOf(job.dims) * TILE_SIZE) / 2];
  const far = half + (lengthOf(job.to) - lengthOf(job.dims)) * TILE_SIZE;
  const [near, last] = job.end[1] === '+' ? [half, far] : [-far, -half];
  const part = job.end[0] === 'x' ? { x0: near, x1: last, z0: -side, z1: side } : { x0: -side, x1: side, z0: near, z1: last };
  return chainBoxes(onCap).some((tube) => boxesOverlap(tube, part)) ? "one of this module's own tubes" : null;
}

/** Why the module can't have its cap off at `end` and come out the size `to`,
 *  or null. */
export function lengthBlocker(roomId: string, end: DoorWall, to: RoomDims): string | null {
  const room = layoutNow();
  // A module joined at that end hangs on the cap.
  const held = doorsHeld();
  const onCap = new Set([...room.doors].filter(([, { wall }]) => wall === end).map(([id]) => id));
  for (const id of onCap) {
    if (readDoor(id)?.paired) return `${doorDisplayName(id)} at that end leads to another module: undock it first`;
    if (held.get(id)?.kind === 'new') return `a module is being built at ${doorDisplayName(id)}, at that end`;
  }
  const taker = Object.values(readAtlas()).find((e) => e.builds?.some((b) => b.kind === 'apart' && b.roomId === roomId));
  if (taker) return `it is being taken apart from ${taker.name}`;
  const inside = inTheWay(room, end, to, doorDisplayName);
  if (inside || lengthOf(to) < lengthOf(room.dims)) return inside;
  const outside = grownInto(roomId, { dims: room.dims, end, to }, onCap);
  return outside && `it would grow into ${outside}`;
}

/** Put the room's robots to giving their module the size `to`, with the cap
 *  off at `end`. Why it can't be, or null once the job is theirs. */
export function startLengthJob(roomId: string, end: DoorWall, to: RoomDims): string | null {
  const refusal = lengthBlocker(roomId, end, to);
  if (refusal) return refusal;
  const dims = readRoomDims();
  const kind = lengthOf(to) > lengthOf(dims) ? 'longer' : 'shorter';
  let started: string | null = null;
  transactDoorWrites(() => {
    started = startModuleBuild({
      kind, roomId, name: ownValue(readAtlas(), roomId)?.name || 'This module', dims, end, to,
      steps: lengthSteps(dims, to), ...(kind === 'shorter' && { back: ringsBill(dims, to) }),
    });
    // Every door says itself which wall it is on: the ones at that end are
    // held until the cap is back (moduleBuildDoc.ts doorsHeldIn).
    if (!started) writeDoors(layoutNow());
  });
  return started;
}

function writeDoors(room: RoomLayout): void {
  markDoorSetAuthoritative();
  for (const [id, door] of room.doors) {
    writeDoorLayout({ ...door, placed: true });
    clearDoorSlide(id);
  }
}

/** Is the room still the size the job began with? */
export function stillThatSize({ dims }: LengthBuild): boolean {
  const now = readRoomDims();
  return now.cols === dims.cols && now.rows === dims.rows;
}

/**
 * The cap is back on: the room has its new size, and everything in it its new
 * place. Why it can't yet, or null once it has.
 *
 * One transaction of the room doc, so no game ever sees the walls moved and
 * the furniture not. The size and how far the room's measure moves go first:
 * whoever hears of the rest measures it in the new room (floorPlanDoc.ts
 * writeRoomLength). Two games that end the job at once write the same.
 */
export function endLengthJob(roomId: string, job: LengthBuild): string | null {
  const blocker = lengthBlocker(roomId, job.end, job.to);
  if (blocker) return blocker;
  const { room, shift } = withLength(layoutNow(), job.end, job.to);
  transactDoorWrites(() => {
    writeRoomLength(room.dims, shift);
    for (const [id, f] of room.furniture) writeFurnitureItem(itemOf(id, f));
    writeDoors(room);
    for (const w of room.windows.values()) writeWindowLayout(w);
    for (const [dock, config] of room.robots) if (config.script) writeRobotConfig(dock, config);
    finishModuleBuild(jobIdOf(job));
  });
  return null;
}
