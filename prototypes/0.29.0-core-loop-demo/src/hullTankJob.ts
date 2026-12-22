/**
 * 🛢️ The fuel tanks on the outside of this room's module, in the docs: what is
 * in the way of one, read as of now, and the start and the end of the robots'
 * jobs that put them up and take them off (hullTank.ts has the rules). While
 * the robots work, moduleBuildDoc.ts keeps the job like any other of theirs.
 *
 * Whether the local player may do either is the caller's to ask (docking.ts).
 */

import { cupolaPlans, cupolaStripRun } from './cupola';
import { doorDisplayName, doorsOfRoom, type DoorWall } from './doorLayoutDoc';
import { moduleHalves } from './doorMatch';
import { readHullTanks } from './exteriorDoc';
import { DEFAULT_DIMS, readCupolaWalls, readRoomDims, roomHalfExtents, type RoomDims } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import { EXT_DOOR_BAND, ROT_WALL, chainBoxes, exteriorItemBoxes } from './hull';
import { computeOctagonProfile, type HullSurface, type OctagonProfile } from './hullSection';
import {
  SIDE_NAMES, doorByTank, placeTank, planOf, runsInto, sideOfWall, tankBetween, tankBlocker, tankCount, tankLine, tanksMeet, type HullPlan,
  type HullSpan, type HullTank, type TankSize,
} from './hullTank';
import { addMaterialsTo, jobIdOf, type TankBuild } from './moduleBuild';
import { doorsBuilding, finishModuleBuild, startModuleBuild, tankBuilds } from './moduleBuildDoc';
import { tankSteps, tanksOffSteps } from './moduleSize';
import { boxesOverlap } from './roomFit';
import { atlasLayout, moduleOnDoor, type PlacedModule } from './stationAtlas';
import { readAllWindowLayout } from './windowLayoutDoc';

/** What a tank keeps clear of a window, an engine or a small tank beside it. */
const MARGIN = 0.3;

/** How high a tube outside a door reaches, over the floor. */
const TUBE_HIGH = 3.65;

/** The tanks on this module, and those the robots are putting there. */
export function tanksToBe(): HullTank[] {
  return [...readHullTanks(), ...tankBuilds().flatMap(({ record }) => (record.kind === 'tanks' ? record.tanks : []))];
}

/** The tanks on this module that the robots leave be. What they are at has a
 *  drawing of its own (world.ts). */
export function tanksStanding(): HullTank[] {
  const leaving = tankBuilds().flatMap(({ record }) => (record.kind === 'tanksOff' ? record.tanks : [])).map(({ side }) => side);
  return readHullTanks().filter(({ side }) => !leaving.includes(side)).map(({ side, across, long, along }) => ({ side, across, long, along }));
}

/** The outside of this module as of now, the tanks being put there too. */
export function hullNow(): HullPlan {
  const half = roomHalfExtents();
  const profile = computeOctagonProfile(half);
  const taken: HullSpan[] = [];
  for (const [id, { wall, lateral }] of doorsOfRoom()) {
    const side = sideOfWall(profile.narrowAxis, wall);
    if (side) taken.push({ side, from: lateral - EXT_DOOR_BAND, to: lateral + EXT_DOOR_BAND, name: doorDisplayName(id), door: true });
  }
  for (const { surface, along, w } of readAllWindowLayout().values()) {
    taken.push({ side: surface, from: along - w / 2 - MARGIN, to: along + w / 2 + MARGIN, name: 'a window' });
  }
  for (const { id, box } of exteriorItemBoxes()) {
    const item = FURNITURE.find((f) => f.id === id)!;
    const side = sideOfWall(profile.narrowAxis, ROT_WALL[item.rot]);
    if (!side) continue;
    const [from, to] = profile.narrowAxis === 'x' ? [box.z0, box.z1] : [box.x0, box.x1];
    const name = FURNITURE_DEFS[item.kind].functions?.includes('engine') ? 'an engine' : 'a small tank';
    taken.push({ side, from: from - MARGIN, to: to + MARGIN, name });
  }
  return { profile, run: cupolaStripRun(cupolaPlans(half, readCupolaWalls()), profile.longHalf), taken, tanks: tanksToBe() };
}

const profileOf = (dims: RoomDims = DEFAULT_DIMS): OctagonProfile => computeOctagonProfile(moduleHalves(dims));

/** What a tank on this module would run into: another module of the station
 *  or a tank on it, one the robots are building, or a tube of this one's own.
 *  Its name, or null. */
export function tankHits(roomId: string): (tank: HullTank) => string | null {
  const profile = computeOctagonProfile(roomHalfExtents());
  const others = [
    ...atlasLayout(roomId, 8).map((at) => ({ at, name: at.name, shape: profileOf(at.dims), tanks: at.tanks ?? [] })),
    ...[...doorsBuilding().values()].filter((b) => b.kind === 'new').map((b) => ({
      at: moduleOnDoor(b.doorId, b.pairing, b.dims), name: `${b.name}, which is being built`, shape: profileOf(b.dims), tanks: [],
    })),
  ];
  const tubes = chainBoxes();
  return (tank) => {
    const line = tankLine(profile, tank);
    const hit = others.find(({ at, shape, tanks }) => runsInto(line, shape, at) || tanks.some((t) => tanksMeet(line, tankLine(shape, t, at))));
    if (hit) return hit.name;
    const plan = planOf(line, 0, TUBE_HIGH);
    return plan && tubes.some((tube) => boxesOverlap(tube, plan)) ? "one of this module's own tubes" : null;
  };
}

/** The fuel tank that a module standing at `module` would run into, or null:
 *  one of this room's own, those being put there too, or another module's. */
export function tankInWay(roomId: string, module: PlacedModule): string | null {
  const shape = profileOf(module.dims);
  const meets = (of: OctagonProfile, tanks: readonly HullTank[], at?: PlacedModule): boolean =>
    tanks.some((t) => runsInto(tankLine(of, t, at), shape, module));
  if (meets(computeOctagonProfile(roomHalfExtents()), tanksToBe())) return 'a fuel tank on this module';
  const other = atlasLayout(roomId, 8).find((m) => m.tanks && meets(profileOf(m.dims), m.tanks, m));
  return other ? `a fuel tank on ${other.name}` : null;
}

/** Why the tanks outside, or those being put there, leave no door at `lateral`
 *  in this wall, or null. */
export function doorRefusedByTanks(wall: DoorWall, lateral: number): string | null {
  const profile = computeOctagonProfile(roomHalfExtents());
  const side = sideOfWall(profile.narrowAxis, wall);
  return side && doorByTank(profile, tanksToBe(), side, lateral, EXT_DOOR_BAND);
}

/** Is one of them in the way of a window, or of an engine or a small tank, that
 *  takes `half` of this side either way from `at`? */
export function sideHasTank(side: HullSurface, at: number, half: number): boolean {
  return tankBetween(tanksToBe(), side, at - half - MARGIN, at + half + MARGIN);
}

/** The same outside a wall of the room. */
export function wallHasTank(wall: DoorWall, at: number, half: number): boolean {
  const side = sideOfWall(computeOctagonProfile(roomHalfExtents()).narrowAxis, wall);
  return side !== null && sideHasTank(side, at, half);
}

/** Put the room's robots to building a tank of this size on each of these
 *  sides. Why they can't, or null once the job is theirs. */
export function startTanks(roomId: string, sides: readonly HullSurface[], size: TankSize): string | null {
  const plan = hullNow();
  const hits = tankHits(roomId);
  const tanks: HullTank[] = [];
  for (const side of sides) {
    const place = placeTank(plan, side, size, hits);
    if ('refusal' in place) return `${SIDE_NAMES[side]}: ${place.refusal}`;
    tanks.push(place.tank);
  }
  if (tanks.length === 0) return 'no side is picked';
  return startModuleBuild({ kind: 'tanks', roomId, name: tankCount(tanks.length), dims: readRoomDims(), tanks, steps: tankSteps(tanks) });
}

/** Put them to taking off the tanks on these sides. */
export function startTanksOff(roomId: string, sides: readonly HullSurface[]): string | null {
  const there = readHullTanks().filter(({ side }) => sides.includes(side));
  if (there.length === 0) return 'there is no tank there';
  return startModuleBuild({
    kind: 'tanksOff', roomId, name: tankCount(there.length), dims: readRoomDims(),
    tanks: there.map(({ side, across, long, along }) => ({ side, across, long, along })),
    steps: tanksOffSteps(there), back: there.map(({ took }) => took).reduce(addMaterialsTo),
  });
}

/** Is there still something for the job to do: a tank to take off? */
export function tanksStillThere({ kind, tanks }: TankBuild): boolean {
  const there = readHullTanks();
  return kind === 'tanks' || tanks.some(({ side }) => there.some((t) => t.side === side));
}

/** The robots are done: the tanks are the module's, or gone. Why that can't be
 *  yet, or null once it is. */
export function endTankJob(roomId: string, job: TankBuild): string | null {
  if (job.kind === 'tanks') {
    const plan: HullPlan = { ...hullNow(), tanks: readHullTanks() };
    const hits = tankHits(roomId);
    for (const tank of job.tanks) {
      const blocker = tankBlocker(plan, tank, hits);
      if (blocker) return `${SIDE_NAMES[tank.side]}: ${blocker}`;
    }
  }
  finishModuleBuild(jobIdOf(job));
  return null;
}
