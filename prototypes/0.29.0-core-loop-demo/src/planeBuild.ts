/**
 * ✈️ What a paper plane looks like (planes.ts), in the air and on the floor. World shows each with showPlane as soon as the room's record says that it lies
 * there, and has those fly once a frame that were thrown just now (flyPlanes).
 *
 * Local frame: the nose is at +z, and the piece stands where it lies in the end. Pinned by planes.test.ts.
 */

import * as THREE from 'three';
import type { Crate } from './crates';
import type { BuildCtx } from './furniture';
import { kindsIn } from './ore';
import { FARTHEST, headingOf, poseAt, secondsOf, type Way } from './planes';
import { PAPER } from './bookKinds';

/** How long it is, how wide, and how deep its keel, m. */
export const PLANE = { long: 0.7, wide: 0.52, deep: 0.12 } as const;
/** Who wants to click it need not aim that well. */
const AROUND = { half: 0.38, tall: 0.26 } as const;

type Corner = readonly [number, number, number];
/** A line along an edge of it, this wide, m, on the side of it (1: toward more x, or more z where it goes across), a hair above the paper. */
const LINE = 0.011;
function strip(a: Corner, b: Corner, side: number): Corner[] {
  const across = Math.abs(a[0] - b[0]) > Math.abs(a[2] - b[2]);
  const at = ([x, y, z]: Corner, more: number): Corner => [x + (across ? 0 : more * side), y + 0.004, z + (across ? more * side : 0)];
  return [at(a, 0), at(b, 0), at(b, LINE), at(a, 0), at(b, LINE), at(a, LINE)];
}

/** Corners to triangles, each seen from both sides. */
function triangles(...corners: readonly Corner[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(corners.flatMap(([x, , z]) => [x, z]), 2));
  geometry.computeVertexNormals();
  return geometry;
}

interface PlaneLook { show(crate: Crate | undefined): void }

export function buildPlane({ place, attach }: BuildCtx): void {
  const paper = new THREE.MeshStandardMaterial({ color: 0xf4efe2, roughness: 0.95, side: THREE.DoubleSide });
  const print = new THREE.MeshStandardMaterial({ color: 0x46424f, roughness: 0.95, side: THREE.DoubleSide });
  const [z0, z1, top, half] = [-PLANE.long / 2, PLANE.long / 2, PLANE.deep, PLANE.wide / 2];
  const plane = new THREE.Group();
  const sides = [-1, 1].flatMap((side): Array<[number, number, number]> => [
    // The keel, and the wing that is folded out of it, a little higher at its tip.
    [0, top, z1], [0, 0, z0], [0.02 * side, top, z0], [0, top, z1], [0.02 * side, top, z0], [half * side, top + 0.035, z0],
  ]);
  // What is printed on it: two lines on each wing.
  const lines = [-1, 1].flatMap((side) => [0.3, 0.55].flatMap((out): Array<[number, number, number]> => {
    const at = (along: number, more: number): [number, number, number] => [side * half * (out + more) * along, top + 0.006 + 0.035 * (out + more) * along, z1 - along * PLANE.long];
    return [at(0.45, 0), at(0.9, 0), at(0.9, 0.09), at(0.45, 0), at(0.9, 0.09), at(0.45, 0.09)];
  }));
  const printed = new THREE.Mesh(triangles(...lines), print);
  // (World shows and hides every mesh of a piece by itself, so a group around this one says whether it is there.)
  const onWings = new THREE.Group();
  onWings.visible = false;
  onWings.add(printed);
  // Its folds and edges: white paper on a light floor is hard to see otherwise.
  const ink = new THREE.MeshStandardMaterial({ color: 0x6b6474, roughness: 0.95, side: THREE.DoubleSide });
  const folds = new THREE.Mesh(triangles(...[-1, 1].flatMap((side) => {
    const tip: Corner = [side * half, top + 0.035, z0];
    return [...strip([0, top, z1], tip, -side), ...strip([0, top, z1], [0.02 * side, top, z0], side), ...strip(tip, [0.02 * side, top, z0], 1)];
  })), ink);
  const sheet = new THREE.Mesh(triangles(...sides), paper);
  for (const mesh of [sheet, printed, folds]) mesh.castShadow = true;
  plane.add(sheet, onWings, folds);
  attach(plane);
  place(new THREE.CylinderGeometry(AROUND.half, AROUND.half, AROUND.tall, 8), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 0, AROUND.tall / 2, 0);
  const look: PlaneLook = {
    show(crate) {
      const kind = crate && kindsIn(crate.ore).find((one) => crate.ore[one.kind] > 0);
      onWings.visible = kind !== undefined && kind.kind !== PAPER;
      if (kind) print.color.set(kind.css);
    },
  };
  plane.userData.planeLook = look;
  plane.userData.disposeInstances = () => { for (const one of [sheet.geometry, printed.geometry, folds.geometry, paper, print, ink]) one.dispose(); };
}

// ── What is in its way ───────────────────────────────────────────────────────

/** All that is to be seen of the furniture that one could hit which is thrown from there that way (rad). */
export function solidAhead(pieces: Iterable<THREE.Object3D>, from: { x: number; z: number }, heading: number): THREE.Mesh[] {
  const line = new THREE.Line3(new THREE.Vector3(from.x, 0, from.z), new THREE.Vector3(from.x + Math.sin(heading) * FARTHEST, 0, from.z + Math.cos(heading) * FARTHEST));
  const [ball, near] = [new THREE.Sphere(), new THREE.Vector3()];
  const all: THREE.Mesh[] = [];
  const look = (part: THREE.Object3D): void => {
    if (!part.visible) return;
    part.children.forEach(look);
    if (!(part instanceof THREE.Mesh)) return;
    // (What is only there to be clicked isn't drawn.)
    const isDrawn = ([part.material].flat() as THREE.Material[]).some((one) => one.visible && one.colorWrite && !(one.transparent && one.opacity < 0.05));
    if (!isDrawn) return;
    part.geometry.boundingSphere ?? part.geometry.computeBoundingSphere();
    ball.copy(part.geometry.boundingSphere!).applyMatrix4(part.matrixWorld);
    ball.center.y = 0;
    // (It comes down up to a metre beside that line.)
    if (line.closestPointToPoint(ball.center, true, near).distanceTo(ball.center) < ball.radius + 1) all.push(part);
  };
  for (const piece of pieces) {
    piece.updateWorldMatrix(true, true);
    look(piece);
  }
  return all;
}
/** Does one get there without going through any of that? */
export function fliesClear(way: Way, solid: THREE.Mesh[]): boolean {
  if (solid.length === 0) return true;
  const [heading, steps] = [headingOf(way), 12];
  const ray = new THREE.Raycaster();
  return [-1, 1].every((side) => {
    const at = (step: number): THREE.Vector3 => {
      const { x, y, z } = poseAt(way, secondsOf(way) * step / steps);
      const out = side * PLANE.wide / 3;
      return new THREE.Vector3(x + Math.cos(heading) * out, y + PLANE.deep / 2, z - Math.sin(heading) * out);
    };
    for (let step = 0; step < steps; step++) {
      const [a, b] = [at(step), at(step + 1)];
      ray.far = a.distanceTo(b);
      ray.set(a, b.sub(a).normalize());
      if (ray.intersectObjects(solid, false).length > 0) return false;
    }
    return true;
  });
}

// ── In the room ──────────────────────────────────────────────────────────────

const planeIn = (piece: THREE.Object3D): THREE.Object3D | undefined => {
  let found: THREE.Object3D | undefined;
  piece.traverse((part) => { if (part.userData.planeLook) found = part; });
  return found;
};
/** Have it where it is after so long, s, in a piece that stands where it lies in the end. */
function put(piece: THREE.Object3D, way: Way, s: number): boolean {
  const plane = planeIn(piece);
  const { x, y, z, pitch, roll, lies } = poseAt(way, s);
  plane?.position.set(x - way.to.x, y, z - way.to.z);
  plane?.rotation.set(-pitch, headingOf(way), roll, 'YXZ');
  return lies;
}

/** Has the piece been moved or turned since it was thrown? Then it lies where it is now: it would fly from somewhere else otherwise. */
const isMoved = ({ position, rotation }: THREE.Object3D, { to }: Way): boolean => Math.hypot(position.x - to.x, position.z - to.z) > 0.01 || Math.abs(Math.sin(rotation.y / 2)) > 0.01;

/** One is in the air here if its thrower says that it was thrown just now, give or take what two clocks differ, ms. */
const JUST_NOW = 60_000;
/** …a moment after that, ms, so that they see it who still have their phone before them. */
const SOON = 350;
/** All throws that were shown in any room since the page was loaded: each is seen once. (The same plane may be thrown again.) */
const seen = new Set<string>();
const inAir = new Map<string, { piece: THREE.Object3D; way: Way; since: number }>();

/** Show one: what is printed on it, and where it is. */
export function showPlane(piece: THREE.Object3D, crate: Crate | undefined, now = performance.now()): void {
  (planeIn(piece)?.userData.planeLook as PlaneLook | undefined)?.show(crate);
  if (!crate) return;
  const { id, label: { flew, at } } = crate;
  const way: Way = { from: flew ?? { x: piece.position.x, z: piece.position.z - 1 }, to: { x: piece.position.x, z: piece.position.z } };
  const key = `${id} ${at}`;
  const flies = inAir.get(key);
  // (The room may have been drawn anew meanwhile.)
  if (flies) flies.piece = piece;
  else if (!seen.has(key) && flew && Math.abs(Date.now() - at) < JUST_NOW) inAir.set(key, { piece, way, since: now + SOON });
  seen.add(key);
  const is = inAir.get(key);
  if (!is || isMoved(piece, is.way)) {
    inAir.delete(key);
    put(piece, way, Infinity);
  } else put(piece, is.way, (now - is.since) / 1_000);
}
/** Once a frame. */
export function flyPlanes(now = performance.now()): void {
  for (const [key, { piece, way, since }] of inAir) if (put(piece, way, isMoved(piece, way) ? Infinity : (now - since) / 1_000)) inAir.delete(key);
}
