/**
 * ↔️ What becomes of a room when its module is made longer or shorter.
 *
 * One end cap comes off, rings are put in or taken out there, and the cap goes
 * back on (moduleBuild.ts has the job, moduleSize.ts what it takes). The cap
 * takes along what hangs on its wall, inside and out, and what stands against
 * it; everything else stays where it is. But a room is measured from its
 * middle, and the middle has moved by half of what the module grew. So
 * everything in the room gets new numbers, and they are worked out here.
 *
 * Pure: no docs. Pinned by moduleLength.test.ts; moduleLengthDoc.ts reads the
 * room and writes what comes out.
 */

import { cupolaPlans, cupolaStripRun, type CupolaWall } from './cupola';
import { poseFromWall } from './doorLayout';
import type { DoorLayoutRecord, DoorWall } from './doorLayoutDoc';
import { moduleHalves } from './doorMatch';
import { TILE_SIZE, clampToRoomWalk, doorLateralLimitForWall, type RoomDims } from './floorPlanDoc';
import {
  FURNITURE_DEFS, deviceFrontFor, footprintAabb, hangsAbove, isFloorCutKind, isRoomSizedKind, isWallMounted, viewsOf, wallMountBox, wallOf, wallOfMountRot,
  type Box, type FurnitureItem,
} from './furniture';
import type { FurnitureRecord } from './furnitureDoc';
import { ROT_WALL, isExteriorItem } from './hull';
import { aFitting, fittingCount, inRun, type HullFitting } from './hullFitting';
import { endWallsOf, lengthOf, metresLonger } from './moduleSize';
import type { RobotConfig } from './robotDoc';
import { asBay, isRack, waysTo } from './racks';
import { blocksStand, boxesOverlap, cupolaClearsItem, doorClearOfCupola, doorOpeningAabb, windowInRun } from './roomFit';
import { movedDoor, movedScript, movedSpot, movedWindow } from './roomShift';
import type { WindowLayoutRecord } from './windowLayoutDoc';

type Spot = { x: number; z: number };

/** Everything in a room that has a place in it, as its doc keeps it. */
export interface RoomLayout {
  dims: RoomDims;
  furniture: ReadonlyMap<string, FurnitureRecord>;
  doors: ReadonlyMap<string, DoorLayoutRecord>;
  windows: ReadonlyMap<string, WindowLayoutRecord>;
  /** The fuel tanks and solar panels outside, those being put there too. */
  outside: readonly HullFitting[];
  cupolas: readonly CupolaWall[];
  /** The robots' routines, by charging dock: a script walks to places. */
  robots: ReadonlyMap<string, RobotConfig>;
}

/** The room with its module's new length. */
export interface ChangedRoom {
  room: RoomLayout;
  /** What stayed where it is has moved by this much in the room's measure. */
  shift: Spot;
  /** The pieces that went with the end cap. */
  withCap: ReadonlySet<string>;
}

/** The axis an end wall faces along, and which way. */
const facing = (end: DoorWall): { axis: 'x' | 'z'; out: 1 | -1 } => ({ axis: end[0] === 'x' ? 'x' : 'z', out: end[1] === '+' ? 1 : -1 });

const along = (axis: 'x' | 'z', by: number): Spot => (axis === 'x' ? { x: by, z: 0 } : { x: 0, z: by });

/** Where the module's middle comes to, seen from where it is now. */
export function newMiddle(from: RoomDims, end: DoorWall, to: RoomDims): Spot {
  const { axis, out } = facing(end);
  return along(axis, (out * metresLonger(from, to)) / 2);
}

/** A placed piece as the rules for furniture take it. */
export const itemOf = (id: string, { x, z, ...f }: FurnitureRecord): FurnitureItem => ({ ...f, id, pos: { x, z } });

const boxOf = (f: FurnitureRecord): Box | null => footprintAabb(f.kind, f, f.rot);

/** A piece no further than this from the end wall stands against it. One that
 *  has no footprint goes by its middle, which is kept a metre off the wall. */
const AGAINST = 0.6;
const HUNG_NEAR = 1.05;

/** Does a piece belong to the end cap: does it hang on that wall, inside or
 *  out, or stand against it? What is sunk in the floor stays with the floor.
 *  What was put past the wall, by someone who had not heard that the module is
 *  shorter now, stays too: a ring put in there has it inside again. */
function onCap(f: FurnitureRecord, end: DoorWall, dims: RoomDims): boolean {
  if (isExteriorItem(itemOf('', f), moduleHalves(dims))) return ROT_WALL[f.rot] === end;
  if (isWallMounted(f.kind)) return wallOfMountRot(f.rot) === end;
  if (isFloorCutKind(f.kind)) return false;
  return Math.abs((lengthOf(dims) * TILE_SIZE) / 2 - outermost(f, end)) <= (boxOf(f) ? AGAINST : HUNG_NEAR);
}

/** How far a piece reaches toward an end of the room, from the middle. */
function outermost(f: FurnitureRecord, end: DoorWall): number {
  const { axis, out } = facing(end);
  const box = boxOf(f) ?? wallMountBox(f.kind, f, f.rot);
  if (!box) return out * f[axis];
  return out > 0 ? box[`${axis}1`] : -box[`${axis}0`];
}

const mapped = <T>(of: ReadonlyMap<string, T>, as: (v: T, id: string) => T): Map<string, T> => new Map([...of].map(([id, v]) => [id, as(v, id)]));

/** The room when its module, with the cap off at `end`, has the size `to`. */
export function withLength(room: RoomLayout, end: DoorWall, to: RoomDims): ChangedRoom {
  const middle = newMiddle(room.dims, end, to);
  const shift = movedSpot({ x: 0, z: 0 }, { x: -middle.x, z: -middle.z });
  // 🏬 What stands in a rack goes where that goes.
  const inOrOn = (f: FurnitureRecord): FurnitureRecord => room.furniture.get(asBay(f.bay)?.rack ?? '') ?? f;
  const withCap = new Set([...room.furniture].filter(([, f]) => onCap(inOrOn(f), end, room.dims)).map(([id]) => id));
  const half = moduleHalves(to);
  const cupolas = cupolaPlans(half, room.cupolas);
  const onFloor = (at: Spot): Spot => clampToRoomWalk(at.x, at.z, half, cupolas);
  return {
    shift,
    withCap,
    room: {
      dims: to,
      cupolas: room.cupolas,
      furniture: mapped(room.furniture, (f, id) => movedSpot(f, withCap.has(id) ? middle : shift)),
      // A door on an end wall goes with its wall, and stays where it is on it.
      doors: mapped(room.doors, (d) => movedDoor(d, shift)),
      windows: mapped(room.windows, (w) => movedWindow(w, shift)),
      outside: room.outside.map((f) => movedWindow(f, shift)),
      robots: mapped(room.robots, (r) => (!r.script ? r : {
        ...r, script: movedScript(r.script, shift).map((step) => (step.kind === 'goto' ? { ...step, ...onFloor(step) } : step)),
      })),
    },
  };
}

/** A piece put down in a room of the size `was`, by someone who had not heard
 *  that it has the size `is`: at the same end wall if it was at one, or else
 *  where it was, which is `by` further on in the room's measure. */
export function pieceNow(f: FurnitureRecord, by: Spot, was: RoomDims, is: RoomDims): FurnitureRecord {
  const end = endWallsOf(was).find((wall) => onCap(f, wall, was));
  return movedSpot(f, end ? newMiddle(was, end, is) : by);
}

// ── What is in the way ───────────────────────────────────────────────────────

/** "sofa-left", "sofa-left and DOOR 3", "sofa-left, DOOR 3 and 4 more". */
function listed(names: readonly string[]): string {
  if (names.length < 3) return names.join(' and ');
  return names.length === 3 ? `${names[0]}, ${names[1]} and ${names[2]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
}

/**
 * What in the room keeps its module from having the size `to`, with the cap
 * off at `end`, or null. `doorName`: a door as the room's players know it.
 */
export function inTheWay(all: RoomLayout, end: DoorWall, to: RoomDims, doorName: (id: string) => string): string | null {
  // (🏬 A rack is in the way for all that stands in it.)
  const room: RoomLayout = { ...all, furniture: new Map([...all.furniture].filter(([, { bay }]) => bay === undefined)) };
  const water = [...room.furniture].find(([, f]) => isRoomSizedKind(f.kind));
  if (water) return `${water[0]} is cut to the size of this room: take it out first`;
  const { room: next, withCap } = withLength(room, end, to);
  if (lengthOf(to) < lengthOf(room.dims)) {
    const run = straightRun(next);
    const past = next.outside.filter((f) => !inRun(f, run));
    const one = past.length === 1;
    if (past.length > 0) return `${one ? aFitting(past[0]) : fittingCount(past)} outside ${one ? 'reaches' : 'reach'} into the part that would go: take ${one ? 'it' : 'them'} off first`;
    const gone = inPartThatGoes(room, next, withCap, end, doorName);
    if (gone.length > 0) return `${listed(gone)} ${gone.length === 1 ? 'is' : 'are'} in the part that would go: move ${gone.length === 1 ? 'it' : 'them'} first`;
  }
  return atNewPlace(room, next, withCap, end, doorName);
}

/** The stretch of a module with straight sides, which its cupolas leave it. */
const straightRun = ({ dims, cupolas }: Pick<RoomLayout, 'dims' | 'cupolas'>): [number, number] =>
  cupolaStripRun(cupolaPlans(moduleHalves(dims), cupolas), (lengthOf(dims) * TILE_SIZE) / 2);

/** What stays, and would stand past the new end or in its cupola's glass. */
function inPartThatGoes(room: RoomLayout, next: RoomLayout, withCap: ReadonlySet<string>, end: DoorWall, doorName: (id: string) => string): string[] {
  const half = moduleHalves(next.dims);
  const last = (lengthOf(next.dims) * TILE_SIZE) / 2 + 1e-6;
  const all = cupolaPlans(half, next.cupolas);
  const glass = all.find((plan) => plan.wall === end);
  const pieces = [...next.furniture].filter(([id, f]) => {
    if (withCap.has(id)) return false;
    const outside = isExteriorItem(itemOf(id, room.furniture.get(id)!), moduleHalves(room.dims));
    const box = boxOf(f);
    // A piece without a footprint keeps its middle a metre off the walls.
    if (outermost(f, end) + (box || outside || wallOf(f.kind, f, f.rot) ? 0 : 1) > last) return true;
    return !!glass && !outside && !cupolaClearsItem(glass, f.kind, f, f.rot, box);
  }).map(([id]) => id);
  const doors = [...next.doors].filter(([, { wall, lateral }]) => wall[0] !== end[0]
    && (Math.abs(lateral) > doorLateralLimitForWall(wall, half) + 1e-6 || (!!glass && !doorClearOfCupola(glass, wall, lateral)))).map(([id]) => doorName(id));
  const run = straightRun(next);
  const windows = [...next.windows.values()].filter((w) => !windowInRun(w, run)).length;
  return [...doors, ...(windows > 0 ? [windows === 1 ? 'a window' : `${windows} windows`] : []), ...pieces];
}

/** Do two pieces get in each other's way: on the floor, or a screen or board
 *  on its wall and whatever stands there or where it is used from? What only
 *  decorates a wall hangs above the rest. */
function meet(a: FurnitureRecord, b: FurnitureRecord): boolean {
  const [onA, onB] = [a, b].map((f) => boxOf(f) ?? (FURNITURE_DEFS[f.kind].device && !hangsAbove(f.kind) ? wallMountBox(f.kind, f, f.rot) : null));
  if (!onA || !onB) return false;
  const inFront = (f: FurnitureRecord, o: FurnitureRecord): boolean => {
    const box = boxOf(o);
    const front = isWallMounted(f.kind) ? deviceFrontFor(f.kind, f, f.rot, null, () => true) : null;
    return !!box && !!front && blocksStand(box, front);
  };
  return boxesOverlap(onA, onB) || inFront(a, b) || inFront(b, a);
}

/** 🏬 Can a fox stand at this rack for what is in it, on one side at least, 🗄️ or before one for
 *  machines, 🎉 and somewhere from where it sees this banner? */
function isOpen(rack: FurnitureRecord, { dims, furniture, cupolas }: RoomLayout): boolean {
  const half = moduleHalves(dims);
  const glass = cupolaPlans(half, cupolas);
  return (hangsAbove(rack.kind) ? viewsOf(rack, rack.rot) : waysTo(rack.kind, rack)).some((at) => {
    const { x, z } = clampToRoomWalk(at.x, at.z, half, glass);
    return x === at.x && z === at.z && ![...furniture.values()].some((f) => {
      const box = boxOf(f);
      return !!box && blocksStand(box, at);
    });
  });
}

/** What stays, and would be in the way of what comes along with the end cap,
 *  or the other way round. */
function atNewPlace(room: RoomLayout, next: RoomLayout, withCap: ReadonlySet<string>, end: DoorWall, doorName: (id: string) => string): string | null {
  const half = moduleHalves(next.dims);
  const inside = [...next.furniture].filter(([id]) => !isExteriorItem(itemOf(id, room.furniture.get(id)!), moduleHalves(room.dims)));
  const far = cupolaPlans(half, next.cupolas).find((plan) => plan.wall !== end);
  for (const [id, f] of inside) {
    if (!withCap.has(id)) continue;
    if (far && !cupolaClearsItem(far, f.kind, f, f.rot, boxOf(f))) return `${id} would come to stand in the cupola: move it first`;
    const other = inside.find(([o, at]) => !withCap.has(o) && meet(f, at));
    if (other) return `${other[0]} stands where ${id} would come to: move it first`;
  }
  for (const [id, { wall, lateral }] of next.doors) {
    const opening = doorOpeningAabb(wall, lateral, half);
    const { front } = poseFromWall(wall, lateral, lateral, half);
    const onEnd = wall === end;
    for (const [other, o] of inside) {
      // What was on the same side of the cut as the door still is.
      if (withCap.has(other) === onEnd) continue;
      const box = boxOf(o);
      if (box && (boxesOverlap(opening, box) || blocksStand(box, front))) return `${other} would be in the way of ${doorName(id)}: move it first`;
    }
  }
  // 🏬 (What is in a rack may be somebody else's.)
  const shut = inside.find(([id, f]) => (isRack(f.kind) || hangsAbove(f.kind)) && !isOpen(f, next) && isOpen(room.furniture.get(id)!, room));
  return shut ? `nobody could get to ${shut[0]} any more: move it first` : null;
}
