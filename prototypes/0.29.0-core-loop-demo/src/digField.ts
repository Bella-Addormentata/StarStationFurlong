/**
 * 🪨 The rocks with ore around this ship: the day's, standing in the scene
 * while the ship is at the Silent Ring or on the moon (digSites.rocksNear). The
 * Ring's close in as it arrives and draw off as it leaves. The moon's stand on
 * the ground (moonGround.ts), and all of the moon grows under a ship on its way
 * down.
 *
 * One field, drawn wherever it is looked at from: the view outside the ship,
 * a window, and the ore cutter's own view, which borrows it for its scene
 * (cutterView.ts). It shows what is dug by now, and the drones of the others
 * who are digging (oreDoc.ts), robots too (robotDigDoc.ts).
 *
 * The planet the ship left hangs in the rooms' windows (world.ts); it shrinks
 * to nothing as the rocks close in.
 */

import * as THREE from 'three';
import { frameDigField } from './exteriorView';
import { roomHalfExtents } from './floorPlanDoc';
import { exteriorItemBoxes } from './hull';
import { computeOctagonProfile } from './hullSection';
import { fittingsStanding } from './hullJob';
import { roomViewHeight } from './isoSurroundings';
import { buildBeam, buildCutterDrone, NOZZLE } from './cutterDrone';
import type { CutterBeam } from './cutterDrone';
import { othersCutting, readDug, subscribeDig } from './oreDoc';
import type { Dug } from './oreDoc';
import { buildMoonGround, buildPlanetInSky } from './moonGround';
import type { MoonGround } from './moonGround';
import { courseAt, rockDay, rocksOfDay } from './oreRocks';
import type { OreRock, V3 } from './oreRocks';
import { buildRock, onRock } from './oreRocks3d';
import type { RockModel } from './oreRocks3d';
import { disposeAll, ownHull } from './platedHull';
import { robotsDigging, robotsDug } from './robotDigDoc';
import type { FlightRecord } from './shipDoc';
import { digSite, rocksNear } from './digSites';
import { planetById } from './stations';
import type { DigSite } from './stations';

/** The planets world.ts hangs outside a room's windows, and over a deck. */
const PLANETS = ['ambientPlanet', 'ambientPlanetGlow', 'deckPlanet'];
/** How many times as far off the Ring's rocks are as they come into sight. */
const FAR = 10;
/** The moon as it comes into sight: how far below the ship, m, and how many
 *  times smaller than it is. */
const MOON_BELOW_M = 60;
const MOON_SMALLER = 60;
/** A new day's rocks close in over this long, ms, or come up out of the
 *  ground. */
const NEW_DAY_MS = 8000;
/** How often the others' drones are looked up, ms: one that stopped saying
 *  where it is goes home. */
const DRONES_MS = 1000;
/** How often the ship's flight is read, ms. */
const FLIGHT_MS = 250;
/** How far from its seam a drone hangs, m, and how far to one side, radians:
 *  a player looking straight down at the same seam still sees it. */
const HOVER_M = 5.2;
const ASIDE = 0.95;

/** Another player's drone at work, or a robot's. */
interface Drone {
  group: THREE.Group;
  beam: CutterBeam;
  rock: RockModel;
  seam: number;
}

export interface DigField {
  /** In whichever scene is drawing it now. */
  readonly group: THREE.Group;
  readonly site: DigSite;
  readonly day: number;
  /** All of them, once built: a rock a frame. */
  readonly models: readonly RockModel[];
  /** Is the ship among them, and are all of them in their places? */
  readonly settled: boolean;
  /** Units gone from each seam, by id. */
  dug(): Dug;
}

/** The field, and what is only this file's business: what its rocks stand in,
 *  when it began to close in, the drones, and what is dug as last read, the
 *  robots' part of it apart. */
let field: (DigField & {
  stand: THREE.Group; models: RockModel[]; settled: boolean; since: number; drones: Map<string, Drone>; read: Dug | null;
  byRobots: ReturnType<typeof robotsDug>;
}) | null = null;
/** The moon under the ship while it is there, whatever the day, and the size
 *  and the load of the hull that it was made to fit under. */
let moon: { ground: MoonGround; sky: THREE.Group; hull: string; shadows?: string } | null = null;
let unsubscribe: (() => void) | null = null;
let lastDrones = 0;
let planets: THREE.Object3D[] = [];
let planetScale = 1;

/** The rocks here, or null where there are none (yet). */
export function digField(): DigField | null {
  return field;
}

/** The day's rocks go up: at once, or (`since`) closing in from then. */
function raise(scene: THREE.Scene, site: DigSite, day: number, since: number): void {
  const group = new THREE.Group();
  group.name = 'digField';
  const stand = new THREE.Group();
  scene.add(group.add(stand));
  field = {
    group, stand, site, day, models: [], settled: false, since, drones: new Map(), read: null, byRobots: {},
    dug() { return (this.read ??= readDug(day, rocksOf(day, site), this.byRobots)); },
  };
  unsubscribe ??= subscribeDig(() => {
    if (field) field.read = null;
    lastDrones = 0;
  });
  lastDrones = 0;
}

function clear(): void {
  if (!field) return;
  for (const id of [...field.drones.keys()]) sendHome(id);
  for (const model of field.models) model.dispose();
  field.group.removeFromParent();
  field = null;
  unsubscribe?.();
  unsubscribe = null;
}

let worked: { day: number; site: DigSite; rocks: OreRock[] } | null = null;
/** The day's rocks, worked out once. */
function rocksOf(day: number, site: DigSite): OreRock[] {
  if (worked?.day !== day || worked.site !== site) worked = { day, site, rocks: rocksOfDay(day, site) };
  return worked.rocks;
}

/** Put the moon under the ship: again for a new day's rocks, and another one
 *  once the hull has grown, or has more on it. */
function putMoon(planetId: string): void {
  const hull = JSON.stringify([roomHalfExtents(), fittingsStanding(), exteriorItemBoxes().map(({ box }) => box)]);
  if (moon?.hull !== hull) {
    const outside = ownHull();
    const lowest = new THREE.Box3().setFromObject(outside.group).min.y;
    outside.dispose();
    moon?.ground.dispose();
    moon = { ground: buildMoonGround(computeOctagonProfile(roomHalfExtents()), lowest), sky: moon?.sky ?? buildPlanetInSky(planetById(planetId)), hull };
  }
  if (moon.ground.group.parent === field!.stand) return;
  field!.stand.add(moon.ground.group);
  field!.group.add(moon.ground.legs, moon.sky);
}

function leaveMoon(): void {
  if (!moon) return;
  moon.ground.dispose();
  moon.sky.removeFromParent();
  disposeAll(moon.sky);
  moon = null;
}

function sendHome(who: string): void {
  const drone = field?.drones.get(who);
  if (!drone) return;
  field!.drones.delete(who);
  drone.beam.dispose();
  drone.group.removeFromParent();
}

const ROBOT = 'robot:';

/** Everyone else's drones and the robots', each at the rock it cuts. */
function callDrones(now: number): void {
  const at = othersCutting(field!.day, now);
  for (const [dock, id] of robotsDigging(now)) at.set(ROBOT + dock, id);
  for (const [who, drone] of [...field!.drones]) {
    if (at.get(who) !== drone.rock.rock.seams[drone.seam].id) sendHome(who);
  }
  for (const [who, id] of at) {
    if (field!.drones.has(who)) continue;
    const rock = field!.models.find((m) => m.rock.seams.some((s) => s.id === id));
    if (!rock) continue;
    const seam = rock.rock.seams.findIndex((s) => s.id === id);
    const drone: Drone = { group: buildCutterDrone(who.startsWith(ROBOT)), beam: buildBeam(), rock, seam };
    drone.beam.setOre(rock.rock.seams[seam].ore);
    rock.group.add(drone.group, drone.beam.group);
    field!.drones.set(who, drone);
  }
}

const spot = new THREE.Vector3();
const nozzle = new THREE.Vector3();
const side = new THREE.Vector3();

/** Hold each drone over the unit it cuts, swaying a little. */
function flyDrones(now: number): void {
  const t = (now % 1e6) / 1000;
  let n = 0;
  for (const { group, beam, rock, seam } of field!.drones.values()) {
    const course = rock.rock.seams[seam];
    const gone = field!.dug().get(course.id) ?? 0;
    const cutting = gone < course.units;
    const phase = t + n++ * 2.4;
    const at = courseAt(course, Math.min(course.units, gone + 0.5 + 0.4 * Math.sin(phase * 0.5)));
    spot.copy(onRock(rock.rock, at, 0.1));
    nozzle.copy(spot).normalize();
    side.crossVectors(rock.rock.axis as THREE.Vector3, nozzle);
    if (side.lengthSq() < 1e-3) side.set(nozzle.y, nozzle.z, nozzle.x).cross(nozzle);
    side.normalize();
    group.position.copy(spot).addScaledVector(nozzle, Math.cos(ASIDE) * (HOVER_M + 0.25 * Math.sin(phase))).addScaledVector(side, Math.sin(ASIDE) * HOVER_M);
    group.up.copy(nozzle);
    // Object3D.lookAt points +Z at its target; the drone looks along −Z.
    group.lookAt(rock.group.localToWorld(nozzle.copy(group.position).multiplyScalar(2).sub(spot)));
    group.updateMatrix();
    beam.group.visible = cutting;
    if (cutting) beam.aim(nozzle.copy(NOZZLE).applyMatrix4(group.matrix), spot, phase);
  }
}

/** Shrink the planets outside the windows, or grow them back. A room built
 *  since has new ones, full size. */
function sizePlanets(scene: THREE.Scene, size: number): void {
  if (size === 1 && planetScale === 1) return;
  if (planets.length === 0 || planets.some((o) => !o.parent)) {
    planets = PLANETS.map((name) => scene.getObjectByName(name)).filter((o): o is THREE.Object3D => o !== undefined);
  } else if (size === planetScale) {
    return;
  }
  planetScale = size;
  for (const planet of planets) planet.scale.setScalar(Math.max(1e-3, size));
}

let flight: FlightRecord | null = null;
let flightReadAt = 0;

const boundFor = (): string | undefined => (flight?.status === 'in-flight' ? flight.destinationId : flight?.locationId);

/** Where this ship is among the rocks, or on its way to them; null anywhere
 *  else. */
export function siteAhead(): DigSite | null {
  return digSite(boundFor());
}

const smooth = (x: number): number => THREE.MathUtils.smoothstep(x, 0, 1);

/** The Ring's rocks, all around the ship and farther off until they are
 *  `close`. */
function drifting(wide: number, close: number): (rock: OreRock) => V3 {
  const spread = wide * (1 + (FAR - 1) * (1 - close));
  return ({ at }) => ({ x: at.x * spread, y: at.y * spread, z: at.z * spread });
}

/** The moon's, on its ground, a new day's coming up out of it. The moon itself
 *  is a ball far below at first: it grows until it is the ground. */
function standing({ stand, day }: NonNullable<typeof field>, ground: MoonGround, wide: number, near: number, up: number): (rock: OreRock) => V3 {
  const size = MOON_SMALLER ** (near - 1);
  stand.scale.setScalar(size);
  stand.position.y = -ground.depth * (1 - size) - MOON_BELOW_M * (1 - near) ** 2;
  ground.unfold(smooth((near - 0.55) / 0.4));
  moon!.sky.scale.setScalar(Math.max(1e-3, near));
  const placeOf = ({ at, radius }: OreRock): V3 => {
    const [x, z] = [at.x * wide, at.z * wide];
    return { x, y: ground.highest(x, z, radius) + at.y - (1 - up) * 2.5 * radius, z };
  };
  // Their shadows fall once they stand.
  const shadows = `${day} ${up === 1}`;
  if (moon!.shadows !== shadows) {
    ground.shade(up === 1 ? rocksOf(day, 'moon').map((rock) => ({ at: placeOf(rock), radius: rock.radius })) : []);
    moon!.shadows = shadows;
  }
  return placeOf;
}

/** Every frame, from main.ts: where the ship is decides if there are rocks. */
export function tickDigField(scene: THREE.Scene, readFlight: () => FlightRecord, now = Date.now()): void {
  if (!flight || Math.abs(now - flightReadAt) >= FLIGHT_MS) {
    flight = readFlight();
    flightReadAt = now;
  }
  const there = rocksNear(flight, now);
  const near = there?.near ?? 0;
  sizePlanets(scene, 1 - near);
  frameDigField(near);
  if (field && field.site !== there?.site) {
    clear();
    leaveMoon();
  }
  if (!there) return;
  const day = rockDay(now);
  const dayTurned = field !== null && field.day !== day;
  if (dayTurned) clear();
  if (!field) raise(scene, there.site, day, dayTurned ? now : 0);
  const here = field!;
  const rocks = rocksOf(day, here.site);
  if (here.models.length < rocks.length) {
    const model = buildRock(rocks[here.models.length]);
    here.models.push(model);
    here.stand.add(model.group);
    lastDrones = 0;
  }
  const look = Math.abs(now - lastDrones) >= DRONES_MS;
  if (here.site === 'moon' && (look || !moon)) putMoon(there.planetId);
  const up = smooth((now - here.since) / NEW_DAY_MS);
  const close = Math.min(near, up);
  here.settled = close === 1 && here.models.length === rocks.length;
  const wide = roomViewHeight(roomHalfExtents()) / 14;
  const placeOf = moon ? standing(here, moon.ground, wide, near, up) : drifting(wide, close);
  for (const model of here.models) model.pose(now, placeOf(model.rock));
  // The robots dig by the clock: nobody says so when a unit comes in, or when
  // one goes on to another seam.
  const byRobots = robotsDug(day, now);
  if (byRobots !== here.byRobots) {
    here.byRobots = byRobots;
    here.read = null;
    lastDrones = 0;
  }
  const gone = here.dug();
  for (const { rock, setGone } of here.models) for (const [i, seam] of rock.seams.entries()) setGone(i, gone.get(seam.id) ?? 0);
  if (look) {
    lastDrones = now;
    callDrones(now);
  }
  flyDrones(now);
}
