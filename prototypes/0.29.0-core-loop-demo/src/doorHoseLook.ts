/**
 * 🔗 The hoses along the tubes of the station, as they look from outside (stationOutside.ts, exteriorView.ts): the ones that were there from the start
 * or that robots ran as they built a module (pipes.ts), and those of the docking ports. Dorkmo, 2027-01-01: "maybe we could have a special quick
 * attach end on hoses on the docking port that can automatically connect to docking modules."
 *
 * All of them have three lines, for fuel, water and CO₂: that is what the bands on them say. At a dock the hose is the gate's, and has a yellow quick
 * coupler at its end. As a ship docks, that goes over to it by itself and latches on. Nobody has to do anything for that, and what goes through is for
 * the door's panel (hoseUI.ts) and AUTO-REFUEL (autoRefuel.ts) to say.
 *
 * There is none along the tube to a module that players built all by hand. What they fit there themselves goes on the ports (hoseLook.ts).
 *
 * Pinned by doorHoseLook.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { tubeRuns, type TubeRun } from './atlasTubes';
import { moduleHalves } from './doorMatch';
import { HOSE_TUBE } from './hoseLook';
import { PIPED, carriesInfo, doorHoseId, isBare } from './hoseLine';
import { disposeAll } from './platedHull';
import { atlasComponent, atlasLayout, isBerthDoor, ownValue, readAtlas, type AtlasPose } from './stationAtlas';
import { stationRank } from './stations';

/** So far beside the middle of the tube it goes, and so high, m: clear of a gangway's frames and of a dock's rim, and on the wall at either end. */
const ASIDE = 2;
const UP = 3;
/** So far it stands off the wall before it turns, m. */
const OFF = 0.3;
/** It goes straight off either wall for so long, with its nut and its bands on, and hangs out by so much between the two, m. */
const STRAIGHT = 0.85;
const HANGS = 0.3;
/** A tube may end so far from the wall, m. */
const GAP = 0.2;
const COUPLES_S = 2.4;
const [STEEL, BRASS, YELLOW, BLACK, LIT] = [0xb7c0ca, 0xd9a94a, 0xf4b92e, 0x15191f, 0x46f58f];

export interface DoorHose {
  id: string;
  /** From the gate to the ship at a dock. */
  points: THREE.Vector3[];
  isDock: boolean;
}

type Placed = Pick<AtlasPose, 'x' | 'z' | 'rotY' | 'dims'>;
/** How far that spot is out of that module, across its walls, m, either way: less than 0 inside. */
function outOf(pose: Placed, { x, z }: THREE.Vector3): [number, number] {
  const { halfX, halfZ } = moduleHalves(pose.dims);
  const [dx, dz, cos, sin] = [x - pose.x, z - pose.z, Math.cos(pose.rotY), Math.sin(pose.rotY)];
  return [Math.abs(dx * cos - dz * sin) - halfX, Math.abs(dx * sin + dz * cos) - halfZ];
}
/** Is that spot on the wall of that module, or how far off it is, m? */
function offWall(pose: Placed, at: THREE.Vector3): number {
  const [a, b] = outOf(pose, at);
  // (Half a metre in from the edge.)
  return Math.max(0, a - GAP, b - GAP) + Math.max(0, Math.min(a, b) + 0.5);
}

/** Along a tube, on the side where both modules have a wall for its ends. */
function along({ middle }: TubeRun, ends: ReadonlyArray<Placed | undefined>): THREE.Vector3[] {
  const ways = middle.map((_, i) => new THREE.Vector3().subVectors(middle[Math.min(i + 1, middle.length - 1)], middle[Math.max(i - 1, 0)]).normalize());
  const beside = (side: number): THREE.Vector3[] => middle.map((p, i) => new THREE.Vector3(p.x + ways[i].z * side * ASIDE, UP, p.z - ways[i].x * side * ASIDE));
  const off = (line: THREE.Vector3[]): number => ends.reduce((sum, pose, i) => sum + (pose ? offWall(pose, line[i === 0 ? 0 : line.length - 1]) : 0), 0);
  const [one, other] = [beside(1), beside(-1)];
  const side = off(other) < off(one) - 0.01 ? -1 : 1;
  const line = side > 0 ? one : other;
  // (A gangway ends a little short of the wall, and a dock a little behind it.)
  if (ends[1]) line.at(-1)!.addScaledVector(ways.at(-1)!, Math.max(-GAP, Math.min(GAP, Math.max(...outOf(ends[1], line.at(-1)!)))));
  const [start, end] = [line[0], line.at(-1)!];
  const curve = new THREE.CatmullRomCurve3(line);
  const between = curve.getLength() - 2 * STRAIGHT;
  if (between < 0.5) return [start, end];
  const count = Math.max(1, Math.round(between));
  const hanging = Array.from({ length: count }, (_, i): THREE.Vector3 => {
    const on = (i + 1) / (count + 1);
    const u = (STRAIGHT + between * on) / (between + 2 * STRAIGHT);
    const way = curve.getTangentAt(u);
    const out = side * HANGS * Math.sin(on * Math.PI);
    return curve.getPointAt(u).add(new THREE.Vector3(way.z * out, 0, -way.x * out));
  });
  const straight = (from: THREE.Vector3, way: THREE.Vector3, to: number): THREE.Vector3[] => [0.5, 1].map((part) => from.clone().addScaledVector(way, to * part * STRAIGHT));
  return [start, ...straight(start, ways[0], 1), ...hanging, ...straight(end, ways.at(-1)!, -1).reverse(), end];
}

/** All of those that there are, for whoever stands in that room. */
export function doorHoses(roomId: string, poses: readonly AtlasPose[] = atlasLayout(roomId)): DoorHose[] {
  const atlas = readAtlas();
  const at = new Map<string, Placed>([{ roomId, x: 0, z: 0, rotY: 0, dims: ownValue(atlas, roomId)?.dims }, ...poses].map((pose) => [pose.roomId, pose]));
  return tubeRuns(roomId, poses, true).flatMap((run): DoorHose[] => {
    const { from, to, door } = run;
    const id = doorHoseId(from, to);
    // (Of two records of a dock one may not say that it is one.)
    const isDock = isBerthDoor(door) || !atlasComponent(atlas, from).has(to);
    if (!isDock && [from, to].some((room) => ownValue(atlas, room)?.hoses?.some((word) => isBare(word) && word.id === id))) return [];
    const points = along(run, [at.get(from), at.get(to)]);
    // (The gate is the station's side; of two ships, or two stations, that of the bigger one.)
    const isGate = (a: string, b: string): boolean => (stationRank(a) - stationRank(b) || atlasComponent(atlas, a).size - atlasComponent(atlas, b).size || (a < b ? 1 : -1)) > 0;
    return [{ id, isDock, points: isDock && !isGate(from, to) ? points.reverse() : points }];
  });
}

const metal = (color: number, metalness = 0.5): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness });
const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
  const one = new THREE.Mesh(geometry, material);
  one.raycast = () => {};
  return one;
};
const pipe = (r: number, long: number, at: number, sides = 18): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, long, sides).rotateX(Math.PI / 2).translate(0, 0, at);
const box = (w: number, h: number, long: number, x: number, y: number, at: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, long).translate(x, y, at);
/** Put it there with its z that way. */
function turned<T extends THREE.Object3D>(one: T, at: THREE.Vector3, way: THREE.Vector3): T {
  one.position.copy(at);
  one.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), way);
  return one;
}

/** Where it goes into the wall: a plate, a pipe, its nut, and a band for each of its lines. */
function endOnWall(): THREE.Group {
  const bands = PIPED.map((kind, i) => mesh(pipe(HOSE_TUBE.r + 0.028, 0.07, OFF + 0.24 + i * 0.1), metal(carriesInfo(kind).color, 0.1)));
  return new THREE.Group().add(mesh(mergeGeometries([pipe(0.2, 0.07, 0.02, 24), pipe(0.07, OFF, OFF / 2)]), metal(STEEL)), mesh(pipe(0.12, 0.13, OFF, 6), metal(BRASS, 0.6)), ...bands);
}
/** What the coupler latches on to. */
const socket = (): THREE.Mesh => mesh(mergeGeometries([pipe(0.24, 0.07, 0.02, 24), pipe(0.15, 0.14, 0.1, 24)]), metal(STEEL));
/** The quick coupler: a big yellow sleeve with two latches, and a lamp that is lit once it is on. Its front is at z = 0. */
function coupler(): { group: THREE.Group; lamp: THREE.MeshBasicMaterial } {
  const lamp = new THREE.MeshBasicMaterial({ color: BLACK });
  const latch = [-1, 1].map((side) => box(0.07, 0.11, 0.3, side * 0.19, 0, -0.1));
  return {
    lamp,
    group: new THREE.Group().add(
      mesh(mergeGeometries([pipe(0.18, 0.2, -0.13, 24), pipe(0.12, 0.16, -0.3, 24)]), metal(YELLOW, 0.1)),
      mesh(mergeGeometries([...latch, pipe(0.19, 0.03, -0.19, 24), pipe(0.14, 0.05, -0.4, 24)]), metal(BLACK, 0.2)),
      mesh(pipe(0.193, 0.03, -0.08, 24), lamp),
    ),
  };
}

/** Since when a dock is there, of those that somebody was looking at as it was made. */
const made = new Map<string, number>();
let [known, lastLook] = [new Set<string>(), -Infinity];

export class DoorHosesLook {
  readonly group = new THREE.Group();
  private readonly docks: Array<{ id: string; line: THREE.CatmullRomCurve3; hose: THREE.Mesh; end: ReturnType<typeof coupler> }> = [];

  constructor(hoses: readonly DoorHose[], now = performance.now()) {
    this.group.name = 'doorHoses';
    const isLooking = now - lastLook < 1_500;
    for (const { id, isDock } of hoses) if (isDock && isLooking && !known.has(id)) made.set(id, now);
    known = new Set(hoses.filter(({ isDock }) => isDock).map(({ id }) => id));
    for (const id of [...made.keys()]) if (!known.has(id)) made.delete(id);
    lastLook = now;
    for (const { id, points, isDock } of hoses) {
      const line = new THREE.CatmullRomCurve3(points);
      const [start, end] = [line.getPointAt(0), line.getPointAt(1)];
      const [out, back] = [line.getTangentAt(0), line.getTangentAt(1).negate()];
      const hose = mesh(new THREE.TubeGeometry(line, 64, HOSE_TUBE.r, 8), new THREE.MeshStandardMaterial({ color: HOSE_TUBE.color, roughness: 0.75 }));
      this.group.add(hose, turned(endOnWall(), start, out));
      if (!isDock) {
        this.group.add(turned(endOnWall(), end, back));
        continue;
      }
      const one = { id, line, hose, end: coupler() };
      this.docks.push(one);
      this.group.add(turned(socket(), end, back), one.end.group);
    }
    this.tick(now);
  }

  tick(now = performance.now()): void {
    lastLook = now;
    for (const { id, line, hose, end: { group, lamp } } of this.docks) {
      const on = Math.min(1, (now - (made.get(id) ?? -Infinity)) / 1000 / COUPLES_S);
      // Out of the wall where it was parked, over, and on.
      const u = 0.2 + 0.8 * on * on * (3 - 2 * on);
      const { index } = hose.geometry as THREE.TubeGeometry;
      hose.geometry.setDrawRange(0, Math.ceil((index!.count * u) / 48) * 48);
      const way = line.getTangentAt(u);
      turned(group, line.getPointAt(u).addScaledVector(way, -0.14 * on), way);
      lamp.color.setHex(on < 1 ? BLACK : LIT);
    }
  }

  dispose(): void {
    disposeAll(this.group);
    this.group.removeFromParent();
  }
}
