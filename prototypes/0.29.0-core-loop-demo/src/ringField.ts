/**
 * 🪨 The Silent Ring around this ship: the day's six rocks standing in the
 * scene while the ship is there, closing in as it arrives and drawing off as
 * it leaves (silentRing.ringNearness).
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
import { frameRingField } from './exteriorView';
import { roomHalfExtents } from './floorPlanDoc';
import { roomViewHeight } from './isoSurroundings';
import { buildBeam, buildCutterDrone, NOZZLE } from './cutterDrone';
import type { CutterBeam } from './cutterDrone';
import { othersCutting, readDug, subscribeDig } from './oreDoc';
import type { Dug } from './oreDoc';
import { courseAt, ringDay, rocksOfDay } from './ringRocks';
import { buildRock, onRock } from './ringRocks3d';
import type { RockModel } from './ringRocks3d';
import { robotsDigging, robotsDug } from './robotDigDoc';
import type { FlightRecord } from './shipDoc';
import { isRing, ringNearness } from './silentRing';

/** The planets world.ts hangs outside a room's windows, and over a deck. */
const PLANETS = ['ambientPlanet', 'ambientPlanetGlow', 'deckPlanet'];
/** How many times as far off the rocks are as they come into sight. */
const FAR = 10;
/** A new day's rocks close in over this long, ms. */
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

export interface RingField {
  /** In whichever scene is drawing it now. */
  readonly group: THREE.Group;
  readonly day: number;
  /** All six, once built: a rock a frame. */
  readonly models: readonly RockModel[];
  /** Is the ship among them, and are all of them in their places? */
  readonly settled: boolean;
  /** Units gone from each seam, by id. */
  dug(): Dug;
}

/** The field, and what is only this file's business: when it began to close in,
 *  the drones, and what is dug as last read, the robots' part of it apart. */
let field: (RingField & {
  models: RockModel[]; settled: boolean; since: number; drones: Map<string, Drone>; read: Dug | null; byRobots: ReturnType<typeof robotsDug>;
}) | null = null;
let unsubscribe: (() => void) | null = null;
let lastDrones = 0;
let planets: THREE.Object3D[] = [];
let planetScale = 1;

/** The rocks here, or null where there are none (yet). */
export function ringField(): RingField | null {
  return field;
}

/** The day's rocks go up: at once, or (`since`) closing in from then. */
function raise(scene: THREE.Scene, day: number, since: number): void {
  const group = new THREE.Group();
  group.name = 'ringField';
  scene.add(group);
  field = {
    group, day, models: [], settled: false, since, drones: new Map(), read: null, byRobots: {},
    dug() { return (this.read ??= readDug(day, rocksOf(day), this.byRobots)); },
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

let worked: { day: number; rocks: ReturnType<typeof rocksOfDay> } | null = null;
/** The day's rocks, worked out once. */
function rocksOf(day: number): ReturnType<typeof rocksOfDay> {
  if (worked?.day !== day) worked = { day, rocks: rocksOfDay(day) };
  return worked.rocks;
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

/** Is this ship on its way to the Ring, or there? */
export function ringAhead(): boolean {
  return isRing(flight?.status === 'in-flight' ? flight.destinationId : flight?.locationId);
}

/** Every frame, from main.ts: where the ship is decides if there are rocks. */
export function tickRingField(scene: THREE.Scene, readFlight: () => FlightRecord, now = Date.now()): void {
  if (!flight || Math.abs(now - flightReadAt) >= FLIGHT_MS) {
    flight = readFlight();
    flightReadAt = now;
  }
  const near = ringNearness(flight, now);
  sizePlanets(scene, 1 - near);
  frameRingField(near);
  if (near <= 0) {
    clear();
    return;
  }
  const day = ringDay(now);
  const dayTurned = field !== null && field.day !== day;
  if (dayTurned) clear();
  if (!field) raise(scene, day, dayTurned ? now : 0);
  const here = field!;
  const rocks = rocksOf(day);
  if (here.models.length < rocks.length) {
    const model = buildRock(rocks[here.models.length]);
    here.models.push(model);
    here.group.add(model.group);
    lastDrones = 0;
  }
  const t = Math.min(1, Math.max(0, (now - here.since) / NEW_DAY_MS));
  const close = Math.min(near, t * t * (3 - 2 * t));
  here.settled = close === 1 && here.models.length === rocks.length;
  const spread = (roomViewHeight(roomHalfExtents()) / 14) * (1 + (FAR - 1) * (1 - close));
  for (const model of here.models) model.pose(now, spread);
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
  if (Math.abs(now - lastDrones) >= DRONES_MS) {
    lastDrones = now;
    callDrones(now);
  }
  flyDrones(now);
}
