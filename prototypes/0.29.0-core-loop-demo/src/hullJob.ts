/**
 * 🧲 The fuel tanks and solar panels on the outside of this room's module, in
 * the docs: what is in the way of one, read as of now, and the start and the
 * end of the robots' jobs that put them up and take them off (hullFitting.ts
 * has the rules). While the robots work, moduleBuildDoc.ts keeps the job like
 * any other of theirs.
 *
 * Whether the local player may do either is the caller's to ask (docking.ts).
 */

import { cupolaPlans, cupolaStripRun } from './cupola';
import { doorDisplayName, doorsOfRoom, type DoorWall } from './doorLayoutDoc';
import { moduleHalves } from './doorMatch';
import { readFittings, type Mounted } from './exteriorDoc';
import { DEFAULT_DIMS, readCupolaWalls, readRoomDims, roomHalfExtents, type RoomDims } from './floorPlanDoc';
import { FURNITURE, FURNITURE_DEFS } from './furniture';
import { EXT_DOOR_BAND, ROT_WALL, chainBoxes, exteriorItemBoxes } from './hull';
import {
  SIDE_NAMES, aFitting, bodiesMeet, bodiesOf, doorAhead, doorBy, fittingBlocker, fittingBy, fittingCount, fittingsOf, hullBody, isPanel, placeFitting,
  planOf, sideOfWall, type Hits, type HullFitting, type HullPlan, type HullSpan,
} from './hullFitting';
import { panelCount, type HullPanel, type PanelSize } from './hullPanel';
import { computeOctagonProfile, type HullSurface, type OctagonProfile } from './hullSection';
import { plainTank, type HullTank, type TankSize } from './hullTank';
import { addMaterialsTo, goesUp, jobIdOf, type HullBuild } from './moduleBuild';
import { doorsBuilding, finishModuleBuild, hullBuilds, inHand, startModuleBuild } from './moduleBuildDoc';
import { hullOffSteps, hullSteps } from './moduleSize';
import { boxesOverlap } from './roomFit';
import { atlasLayout, moduleOnDoor, type PlacedModule } from './stationAtlas';
import { readAllWindowLayout } from './windowLayoutDoc';

/** What one keeps clear of a window, an engine or a small tank beside it. */
const MARGIN = 0.3;

/** How high a tube outside a door reaches, over the floor. */
const TUBE_HIGH = 3.65;

/** The same without what else its record has: how it was paid for, and by
 *  which job. */
function bare(f: HullFitting): HullFitting {
  if (!isPanel(f)) return plainTank(f);
  const { side, kind, wide, long, along } = f;
  return { side, kind, wide, long, along };
}

/** What is on this module, and what the robots are putting there. */
export function fittingsToBe(): HullFitting[] {
  return [...readFittings(), ...hullBuilds().flatMap(({ record }) => (goesUp(record) ? inHand(record) : []))];
}

/** What is on this module that the robots leave be. What they are at has a
 *  drawing of its own (world.ts). */
export function fittingsStanding(): HullFitting[] {
  const leaving = hullBuilds().flatMap(({ record }) => (goesUp(record) ? [] : inHand(record))).map(({ side }) => side);
  return readFittings().filter(({ side }) => !leaving.includes(side)).map(bare);
}

/** The outside of this module as of now, with what is being put there too. */
export function hullNow(): HullPlan {
  const half = roomHalfExtents();
  const profile = computeOctagonProfile(half);
  const taken: HullSpan[] = [];
  for (const [id, { wall, lateral }] of doorsOfRoom()) {
    const side = sideOfWall(profile.narrowAxis, wall);
    if (!side) continue;
    taken.push({
      side, from: lateral - EXT_DOOR_BAND, to: lateral + EXT_DOOR_BAND, name: doorDisplayName(id), door: true, ahead: doorAhead(EXT_DOOR_BAND),
    });
  }
  for (const { surface, along, w } of readAllWindowLayout().values()) {
    taken.push({ side: surface, from: along - w / 2 - MARGIN, to: along + w / 2 + MARGIN, name: 'a window' });
  }
  for (const { id, box } of exteriorItemBoxes()) {
    const item = FURNITURE.find((f) => f.id === id)!;
    const side = sideOfWall(profile.narrowAxis, ROT_WALL[item.rot]);
    if (!side) continue;
    const [from, to] = profile.narrowAxis === 'x' ? [box.z0, box.z1] : [box.x0, box.x1];
    const does = FURNITURE_DEFS[item.kind].functions;
    const name = does?.includes('engine') ? 'an engine' : does?.includes('thruster') ? 'a thruster' : 'a small tank';
    taken.push({ side, from: from - MARGIN, to: to + MARGIN, name, ahead: 0 });
  }
  return { profile, run: cupolaStripRun(cupolaPlans(half, readCupolaWalls()), profile.longHalf), taken, fittings: fittingsToBe() };
}

const profileOf = (dims: RoomDims = DEFAULT_DIMS): OctagonProfile => computeOctagonProfile(moduleHalves(dims));

/** What a tank or a panel on this module would run into: another module of
 *  the station or what is on it, one the robots are building, or a tube of
 *  this one's own. Its name, or null. */
export function hullHits(roomId: string): Hits {
  const profile = computeOctagonProfile(roomHalfExtents());
  const others = [
    ...atlasLayout(roomId, 8).map((at) => ({ at, name: at.name, shape: profileOf(at.dims), on: fittingsOf(at) })),
    ...[...doorsBuilding().values()].filter((b) => b.kind === 'new').map((b) => ({
      at: moduleOnDoor(b.doorId, b.pairing, b.dims), name: `${b.name}, which is being built`, shape: profileOf(b.dims), on: [],
    })),
  ].map(({ at, name, shape, on }) => ({ name, bodies: [hullBody(shape, at), ...on.flatMap((f) => bodiesOf(shape, f, at))] }));
  const tubes = chainBoxes();
  return (f) => {
    const mine = bodiesOf(profile, f);
    const hit = others.find(({ bodies }) => mine.some((a) => bodies.some((b) => bodiesMeet(a, b))));
    if (hit) return hit.name;
    return mine.map((body) => planOf(body, 0, TUBE_HIGH)).some((plan) => plan && tubes.some((tube) => boxesOverlap(tube, plan)))
      ? "one of this module's own tubes" : null;
  };
}

/** The tank or the panel that a module standing at `module` would run into, or
 *  null: one of this room's own, those being put there too, or another
 *  module's. */
export function fittingInWay(roomId: string, module: PlacedModule): string | null {
  const hull = hullBody(profileOf(module.dims), module);
  const inWay = (of: OctagonProfile, on: readonly HullFitting[], at?: PlacedModule) =>
    on.find((f) => bodiesOf(of, f, at).some((body) => bodiesMeet(body, hull)));
  const own = inWay(computeOctagonProfile(roomHalfExtents()), fittingsToBe());
  if (own) return `${aFitting(own)} on this module`;
  for (const m of atlasLayout(roomId, 8)) {
    const other = inWay(profileOf(m.dims), fittingsOf(m), m);
    if (other) return `${aFitting(other)} on ${m.name}`;
  }
  return null;
}

/** Why the tanks and panels outside, or those being put there, leave no door
 *  at `lateral` in this wall, or null. */
export function doorRefusedByHull(wall: DoorWall, lateral: number): string | null {
  const profile = computeOctagonProfile(roomHalfExtents());
  const side = sideOfWall(profile.narrowAxis, wall);
  return side && doorBy(profile, fittingsToBe(), side, lateral, EXT_DOOR_BAND);
}

/** The tank or panel in the way of something that takes `half` of this side
 *  either way from `at`, by name, or null. `standsOut`: it reaches out of the
 *  hull, as an engine or a small tank does and a window doesn't. */
export function sideTaken(side: HullSurface, at: number, half: number, standsOut = false): string | null {
  const there = fittingBy(fittingsToBe(), { side, from: at - half - MARGIN, to: at + half + MARGIN, ...(standsOut && { ahead: 0 }) });
  return there ? aFitting(there) : null;
}

/** The same for an engine or a small tank outside a wall of the room. */
export function wallTaken(wall: DoorWall, at: number, half: number): string | null {
  const side = sideOfWall(computeOctagonProfile(roomHalfExtents()).narrowAxis, wall);
  return side && sideTaken(side, at, half, true);
}

/** Places for one of this size on each of these sides, or why there is none on
 *  one of them. */
function placesOn<F extends HullFitting>(roomId: string, sides: readonly HullSurface[], size: Omit<F, 'side' | 'along'>): { at: F[] } | { refusal: string } {
  const plan = hullNow();
  const hits = hullHits(roomId);
  const at: F[] = [];
  for (const side of sides) {
    const place = placeFitting<F>(plan, { ...size, side } as Parameters<typeof placeFitting<F>>[1], hits);
    if ('refusal' in place) return { refusal: `${SIDE_NAMES[side]}: ${place.refusal}` };
    at.push(place.at);
  }
  return at.length > 0 ? { at } : { refusal: 'no side is picked' };
}

/** Put the room's robots to building a tank of this size on each of these
 *  sides. Why they can't, or null once the job is theirs. */
export function startTanks(roomId: string, sides: readonly HullSurface[], size: TankSize): string | null {
  const places = placesOn<HullTank>(roomId, sides, size);
  if ('refusal' in places) return places.refusal;
  const tanks = places.at;
  return startModuleBuild({ kind: 'tanks', roomId, name: fittingCount(tanks), dims: readRoomDims(), tanks, steps: hullSteps(tanks) });
}

/** The same with a solar panel of this size. */
export function startPanels(roomId: string, sides: readonly HullSurface[], size: PanelSize): string | null {
  const places = placesOn<HullPanel>(roomId, sides, size);
  if ('refusal' in places) return places.refusal;
  const panels = places.at;
  return startModuleBuild({ kind: 'panels', roomId, name: panelCount(panels), dims: readRoomDims(), panels, steps: hullSteps(panels) });
}

/** What a job that takes these off has besides what it is on. */
const offJob = (roomId: string, there: readonly Mounted[]) => ({
  roomId, dims: readRoomDims(), steps: hullOffSteps(there), back: there.map(({ took }) => took).reduce(addMaterialsTo),
});

/** Which job put it there is kept: that one is to come off, and no other. */
const withJob = <F extends Mounted>(f: F) => ({ ...bare(f), job: f.job });

/** Put them to taking off the tanks on these sides. */
export function startTanksOff(roomId: string, sides: readonly HullSurface[]): string | null {
  const there = readFittings().filter((f) => sides.includes(f.side) && !isPanel(f));
  if (there.length === 0) return 'there is no tank there';
  const tanks = there.map(withJob) as Array<HullTank & { job: string }>;
  return startModuleBuild({ ...offJob(roomId, there), kind: 'tanksOff', name: fittingCount(there), tanks });
}

/** The same with the solar panels there. */
export function startPanelsOff(roomId: string, sides: readonly HullSurface[]): string | null {
  const there = readFittings().filter((f) => sides.includes(f.side) && isPanel(f));
  if (there.length === 0) return 'there is no solar panel there';
  const panels = there.map(withJob) as Array<HullPanel & { job: string }>;
  return startModuleBuild({ ...offJob(roomId, there), kind: 'panelsOff', name: panelCount(panels), panels });
}

/** The robots are done: the tanks or the panels are the module's, or gone. Why
 *  that can't be yet, or null once it is. */
export function endHullJob(roomId: string, job: HullBuild): string | null {
  if (goesUp(job)) {
    const plan: HullPlan = { ...hullNow(), fittings: readFittings() };
    const hits = hullHits(roomId);
    for (const f of inHand(job)) {
      const blocker = fittingBlocker(plan, f, hits);
      if (blocker) return `${SIDE_NAMES[f.side]}: ${blocker}`;
    }
  }
  finishModuleBuild(jobIdOf(job));
  return null;
}
