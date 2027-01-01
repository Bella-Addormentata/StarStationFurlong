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
/** So much higher than the rest are the tips of its wings, m. */
const TIP = 0.035;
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
    [0, top, z1], [0, 0, z0], [0.02 * side, top, z0], [0, top, z1], [0.02 * side, top, z0], [half * side, top + TIP, z0],
  ]);
  // What is printed on it: two lines on each wing.
  const lines = [-1, 1].flatMap((side) => [0.3, 0.55].flatMap((out): Array<[number, number, number]> => {
    const at = (along: number, more: number): [number, number, number] => [side * half * (out + more) * along, top + 0.006 + TIP * (out + more) * along, z1 - along * PLANE.long];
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
    const tip: Corner = [side * half, top + TIP, z0];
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

/** What is no higher than this over the floor it comes down on, m: a rug, or a dance floor. And no part of it is ever higher than that, nor further beside the line ahead: its way ends up to a
 *  metre from there. */
const [LOWEST, HIGHEST, BESIDE] = [0.05, 1.75, 1.3];
/** What one could hit that is thrown from there that way (rad): the triangles of all that the room shows of its furniture, nine numbers each.
 *  (From outside World has every mesh hidden that is in the room. What isn't there is in a group that is hidden.) */
export function solidAhead(pieces: Iterable<THREE.Object3D>, from: { x: number; z: number }, heading: number): number[] {
  const line = new THREE.Line3(new THREE.Vector3(from.x, 0, from.z), new THREE.Vector3(from.x + Math.sin(heading) * FARTHEST, 0, from.z + Math.cos(heading) * FARTHEST));
  const [ball, near, at] = [new THREE.Sphere(), new THREE.Vector3(), new THREE.Matrix4()];
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const all: number[] = [];
  const add = (mesh: THREE.Mesh): void => {
    ball.copy(mesh.geometry.boundingSphere!).applyMatrix4(at);
    ball.center.y = 0;
    // (Some have so many of a thing ready, and make those as small as a dot that they don't need.)
    if (ball.radius < 1e-4 || line.closestPointToPoint(ball.center, true, near).distanceTo(ball.center) >= ball.radius + BESIDE) return;
    const { index, drawRange, attributes } = mesh.geometry;
    const end = Math.min(drawRange.start + drawRange.count, (index ?? attributes.position).count);
    for (let i = drawRange.start; i + 2 < end; i += 3) {
      [0, 1, 2].forEach((no) => mesh.getVertexPosition(index ? index.getX(i + no) : i + no, corners[no]).applyMatrix4(at));
      const isPast = (how: (corner: THREE.Vector3) => number, least: number, most: number): boolean => corners.every((corner) => how(corner) < least) || corners.every((corner) => how(corner) > most);
      if (isPast(({ y }) => y, LOWEST, HIGHEST) || isPast(({ x, z }) => (x - from.x) * Math.cos(heading) - (z - from.z) * Math.sin(heading), -BESIDE, BESIDE)) continue;
      for (const { x, y, z } of corners) all.push(x, y, z);
    }
  };
  const look = (part: THREE.Object3D): void => {
    if (!(part instanceof THREE.Mesh)) return part.visible ? part.children.forEach(look) : undefined;
    part.children.forEach(look);
    // (What is only there to be clicked isn't drawn.)
    const isDrawn = ([part.material].flat() as THREE.Material[]).some((of) => of.visible && of.colorWrite && !(of.transparent && of.opacity < 0.05));
    if (!isDrawn) return;
    part.geometry.boundingSphere ?? part.geometry.computeBoundingSphere();
    if (part instanceof THREE.InstancedMesh) {
      for (let i = 0; i < part.count; i++) {
        part.getMatrixAt(i, at);
        at.premultiply(part.matrixWorld);
        add(part);
      }
    } else {
      at.copy(part.matrixWorld);
      add(part);
    }
  };
  for (const piece of pieces) {
    piece.updateWorldMatrix(true, true);
    look(piece);
  }
  return all;
}
/** Its nose, its keel and the tips of its wings: all of it is between them. */
const ENDS: readonly Corner[] = [[0, PLANE.deep, PLANE.long / 2], [0, 0, -PLANE.long / 2], ...[-1, 1].map((side): Corner => [side * PLANE.wide / 2, PLANE.deep + TIP, -PLANE.long / 2])];
/** In so many parts its way is looked at. */
const PARTS = 32;
/** Does one get there without any of it going through any of that? */
export function fliesClear(way: Way, solid: readonly number[]): boolean {
  const heading = headingOf(way);
  const [ahead, aside] = [Math.sin(heading), Math.cos(heading)];
  // The room that it takes up at each moment, as seen from who throws it: x to the side, z ahead…
  const takes = Array.from({ length: PARTS + 1 }, (_, i) => {
    const { x, y, z, pitch, roll } = poseAt(way, (secondsOf(way) * i) / PARTS);
    const turned = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-pitch, 0, roll, 'YXZ')).setPosition(0, y, Math.hypot(x - way.from.x, z - way.from.z));
    return new THREE.Box3().setFromPoints(ENDS.map((end) => new THREE.Vector3(...end).applyMatrix4(turned)));
  });
  // …and from each to the next, and a little around that. (What is behind their fox isn't in its way, though its tail may be there as it is thrown.)
  const low = (way.floor ?? 0) + LOWEST;
  const through = takes.slice(1).map((box, i) => box.clone().union(takes[i]).expandByScalar(0.01)).map(({ min, max }) => new THREE.Box3(new THREE.Vector3(min.x, Math.max(low, min.y), Math.max(0, min.z)), max));
  const space = through.reduce((sum, box) => sum.union(box), new THREE.Box3());
  const [triangle, around] = [new THREE.Triangle(), new THREE.Box3()];
  const corners = [triangle.a, triangle.b, triangle.c];
  for (let i = 0; i < solid.length; i += 9) {
    corners.forEach((corner, no) => {
      const [x, z] = [solid[i + no * 3] - way.from.x, solid[i + no * 3 + 2] - way.from.z];
      corner.set(x * aside - z * ahead, solid[i + no * 3 + 1], x * ahead + z * aside);
    });
    around.setFromPoints(corners);
    if (around.intersectsBox(space) && through.some((box) => box.intersectsBox(around) && box.intersectsTriangle(triangle))) return false;
  }
  return true;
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

/** Has the piece been moved or turned since it was thrown? Then it lies where it is now: it would fly from somewhere else otherwise. (Its label says where it was to come down: this game
 *  may hear of both in one.) */
const isMoved = ({ position, rotation }: THREE.Object3D, { to }: Way): boolean => Math.hypot(position.x - to.x, position.z - to.z) > 0.01 || Math.abs(Math.sin(rotation.y / 2)) > 0.01;

/** One is in the air here if its thrower says that it was thrown just now, give or take what two clocks differ, ms. */
const JUST_NOW = 60_000;
/** …a moment after that, ms, so that they see it who still have their phone before them. */
const SOON = 350;
/** All throws that were shown in any room since the page was loaded: each is seen once. (The same plane may be thrown again.) */
const seen = new Set<string>();
const inAir = new Map<string, { piece: THREE.Object3D; way: Way; since: number }>();

/** Show one: what is printed on it, and where it is; `floor`: how high that is there. */
export function showPlane(piece: THREE.Object3D, crate: Crate | undefined, floor = 0, now = performance.now()): void {
  (planeIn(piece)?.userData.planeLook as PlaneLook | undefined)?.show(crate);
  if (!crate) return;
  const { id, label: { flew, at } } = crate;
  const { x, z } = piece.position;
  const way: Way = { ...(flew ? { from: flew, to: flew.to } : { from: { x, z: z - 1 }, to: { x, z } }), floor };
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
