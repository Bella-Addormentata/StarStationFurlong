/**
 * 🛒 The pallet jack, after the owner's pictures of one: two worn yellow forks with rollers
 * near their tips, a sloped yellow frame, and before that the pump on two spoked wheels, with
 * a dark handle that ends in a loop.
 *
 * It is made of two parts. The forks and the frame go up as it is pumped, and the wheels with
 * the pump and the handle turn under the frame's cap. jackView.ts moves them for a jack that a
 * fox has by the handle. Local frame (rot 0): the front, where the fox stands, is at −z, as at
 * every machine. Pinned by palletJackBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';

/** Where its big wheels stand under the piece, m from its middle, along z. */
export const WHEELS_Z = -0.48;
/** How high the forks' tops are when they are let down, and how far they go up, m. */
export const FORKS_Y = 0.11;
export const LIFT = 0.13;
/** Where the forks begin and end, from the big wheels, and where the rollers are. */
const [FORK_Z0, FORK_Z1, ROLLERS_Z] = [0.24, 1.42, 1.14];
/** The straight part of a fork: this much of it can be longer. */
const JOINT_Z = 0.92;
/** How far apart the middles of the forks are from the middle, and how wide a fork is. */
const FORK_X = 0.225;
const FORK_W = 0.16;
/** The handle turns up and down there, and is so long to where the paws hold it. */
const HINGE = { y: 0.28, z: -0.12 } as const;
const BAR = 0.95;
const WHEEL_R = 0.112;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const boxes = (list: readonly Box[]): THREE.BufferGeometry[] => list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
const merged = (...parts: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part)));
/** A cylinder from side to side. */
const across = (r: number, long: number, x: number, y: number, z: number, sides = 14): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(r, r, long, sides).rotateZ(Math.PI / 2).translate(x, y, z);
/** One that stands upright, from y0 to y1. */
const upright = (r: number, y0: number, y1: number, x: number, z: number, sides = 14): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(r, r, y1 - y0, sides).translate(x, (y0 + y1) / 2, z);

/** A plate with this outline, seen from over it, from y0 up to y1. */
function plate(outline: ReadonlyArray<readonly [x: number, z: number]>, y0: number, y1: number, hole?: ReadonlyArray<readonly [number, number]>): THREE.BufferGeometry {
  const points = (list: ReadonlyArray<readonly [number, number]>) => list.map(([x, z]) => new THREE.Vector2(x, z));
  const shape = new THREE.Shape(points(outline));
  if (hole) shape.holes.push(new THREE.Path(points(hole)));
  return new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, y1, 0);
}

/** A block whose top is another rectangle than its bottom: each as x0, x1, z0, z1. */
function sloped(y0: number, [ax0, ax1, az0, az1]: readonly number[], y1: number, [bx0, bx1, bz0, bz1]: readonly number[]): THREE.BufferGeometry {
  const block = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
  const at = block.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [right, up, front] = [at.getX(i) > 0, at.getY(i) > 0, at.getZ(i) > 0];
    at.setXYZ(i, up ? (right ? bx1 : bx0) : (right ? ax1 : ax0), up ? y1 : y0, up ? (front ? bz1 : bz0) : (front ? az1 : az0));
  }
  block.computeVertexNormals();
  return block;
}

/** How a jack is moved. */
export interface JackLook {
  /** What stands on the forks goes in here: its middle at x 0, its foot at y 0, and z from the
   *  big wheels on. */
  readonly load: THREE.Group;
  /** The forks are up this far, 0 to 1. */
  lift(up: number): void;
  /** The forks reach this far from the big wheels, or as far as they always do. */
  reach(far: number): void;
  /** The handle points this way from the big wheels (0 is along the forks, π straight away from
   *  them), and is held this far out from there. How high it is held then. */
  handle(way: number, far: number): number;
  /** It has rolled on this far. */
  roll(by: number): void;
}

/** How far the rollers are from the big wheels, with forks that reach this far. */
export const rollersAt = (reach: number): number => Math.max(reach, FORK_Z1) - FORK_Z1 + ROLLERS_Z;

export function buildPalletJack({ m, attach }: BuildCtx): void {
  const yellow = m(0xf2a516, 0.55, 0.12);
  const amber = m(0xc9780f, 0.6, 0.12);
  const worn = m(0x8d7c66, 0.8, 0.2);
  const dark = m(0x41424c, 0.5, 0.35);
  const steel = m(0x5d6069, 0.45, 0.5);
  const bright = m(0xb9bec6, 0.3, 0.7);
  const tyre = m(0x302926, 0.85, 0.05);
  const copper = m(0xd4612a, 0.5, 0.3);
  const part = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const jack = new THREE.Group();
  jack.position.z = WHEELS_Z;
  const [raised, tips, rollers, steer, handle] = Array.from({ length: 5 }, () => new THREE.Group());
  jack.add(raised, rollers, steer);
  raised.add(tips);

  // ── The forks and the frame ──
  const [y0, y1] = [FORKS_Y - 0.06, FORKS_Y];
  const sides = [-1, 1] as const;
  const shanks = part(raised, merged(...boxes(sides.map((s): Box => [FORK_W, y1 - y0, JOINT_Z - FORK_Z0, s * FORK_X, (y0 + y1) / 2, (JOINT_Z - FORK_Z0) / 2]))), yellow);
  shanks.position.z = FORK_Z0;
  const h = FORK_W / 2;
  part(tips, merged(...sides.map((s) => plate(
    ([[-h, JOINT_Z], [h, JOINT_Z], [h, FORK_Z1 - 0.13], [h * 0.55, FORK_Z1], [-h * 0.55, FORK_Z1], [-h, FORK_Z1 - 0.13]] as const).map(([x, z]) => [s * FORK_X + x, z] as const), y0, y1,
    ([[-0.05, 1.03], [0.05, 1.03], [0.05, 1.24], [-0.05, 1.24]] as const).map(([x, z]) => [s * FORK_X + x, z] as const),
  ))), yellow);
  // (Under the slots it is dark.)
  part(tips, merged(...boxes(sides.map((s): Box => [0.11, 0.01, 0.23, s * FORK_X, y0 + 0.006, 1.135]))), dark);
  part(tips, merged(...sides.flatMap((s) => [1.085, 1.185].map((z) => across(0.042, 0.092, s * FORK_X, y1 - 0.034, z)))), steel);

  part(raised, merged(
    ...boxes([[0.62, 0.075, 0.12, 0, y0 + 0.0375, 0.21]]),
    // The flanges at both sides, from the ends of the beam up to the cap.
    ...sides.map((s) => sloped(y1, s < 0 ? [-0.31, -0.2, 0.15, 0.32] : [0.2, 0.31, 0.15, 0.32], 0.55, s < 0 ? [-0.11, -0.05, 0.06, 0.16] : [0.05, 0.11, 0.06, 0.16])),
    plate([[-0.115, 0.17], [0.115, 0.17], [0.125, 0.09], [0.066, 0.04], [0.06, -0.05], [-0.06, -0.05], [-0.066, 0.04], [-0.125, 0.09]], 0.55, 0.595),
    ...sides.map((s) => across(0.034, 0.03, s * 0.318, 0.165, 0.235, 12)),
  ), yellow);
  part(raised, merged(
    // Between them, a little further in.
    sloped(y1, [-0.21, 0.21, 0.25, 0.305], 0.55, [-0.06, 0.06, 0.11, 0.15]),
    ...sides.map((s) => across(0.019, 0.034, s * 0.319, 0.165, 0.235, 12)),
  ), amber);
  // Where the paint has come off: along the edges, and here and there.
  const flecks: Box[] = [];
  for (let i = 0; i < 22; i++) {
    const s = sides[i % 2];
    const [z, wide, long] = [0.36 + ((i * 0.377) % 0.54), 0.012 + ((i * 7) % 5) * 0.004, 0.02 + ((i * 3) % 7) * 0.008];
    if (i % 3) flecks.push([wide, 0.002, long, s * FORK_X + ((i * 0.61) % 1 - 0.5) * 0.13, y1 + 0.0005, z]);
    else flecks.push([0.002, 0.018, long, s * (FORK_X + h + 0.0005), y0 + 0.012 + (i % 4) * 0.009, z]);
  }
  part(raised, merged(...boxes(flecks)), worn);

  part(rollers, merged(...sides.flatMap((s) => [1.07, 1.21].map((z) => across(0.04, 0.05, s * FORK_X, 0.04, z)))), tyre);
  part(rollers, merged(...boxes(sides.map((s): Box => [0.07, 0.03, 0.16, s * FORK_X, 0.05, 1.14]))), steel);

  // ── The big wheels, the pump on them, and the handle ──
  const wheels = part(steer, merged(...sides.map((s) => across(WHEEL_R, 0.05, s * 0.045, 0, 0, 22))), tyre);
  const hubs = part(steer, merged(...sides.flatMap((s) => [
    across(0.072, 0.012, s * 0.066, 0, 0, 18), across(0.022, 0.026, s * 0.066, 0, 0, 10),
  ])), steel);
  const spokes = part(steer, merged(...sides.flatMap((s) => [0, 1, 2].map((i) => new THREE.BoxGeometry(0.005, 0.13, 0.014).rotateX((i * Math.PI) / 3).translate(s * 0.0735, 0, 0)))), dark);
  for (const wheel of [wheels, hubs, spokes]) wheel.position.y = WHEEL_R;
  part(steer, merged(
    ...boxes([[0.15, 0.035, 0.19, 0, 0.222, -0.03], [0.03, 0.09, 0.05, 0, 0.17, 0], [0.12, 0.05, 0.07, 0, 0.255, -0.1]]),
    upright(0.064, 0.24, 0.29, 0, 0.005), upright(0.064, 0.4, 0.425, 0, 0.005),
    ...[0.29, 0.315, 0.34, 0.365, 0.39].map((y) => new THREE.TorusGeometry(0.024, 0.006, 5, 12).rotateX(Math.PI / 2 + 0.12).translate(-0.082, y, -0.075)),
    upright(0.009, 0.24, 0.43, -0.082, -0.075, 8),
  ), dark);
  part(steer, upright(0.058, 0.28, 0.41, 0, 0.005, 18), steel);
  const piston = part(steer, new THREE.CylinderGeometry(0.026, 0.026, 1, 12).translate(0, 0.5, 0), bright);
  piston.position.set(0, 0.42, 0.005);
  part(steer, merged(upright(0.014, 0.25, 0.33, 0.078, -0.055, 8), across(0.012, 0.05, 0.09, 0.295, -0.055, 8)), copper);

  handle.position.set(0, HINGE.y, HINGE.z);
  steer.add(handle);
  /** The loop: a bar across the top, and its two sides that run together lower down. */
  const loop = new THREE.CatmullRomCurve3(([
    [-0.13, 0.955], [0.13, 0.955], [0.175, 0.925], [0.185, 0.83], [0.165, 0.79], [0.02, 0.68], [-0.02, 0.68], [-0.165, 0.79], [-0.185, 0.83], [-0.175, 0.925],
  ] as const).map(([x, y]) => new THREE.Vector3(x, y, 0)), true, 'catmullrom', 0.25);
  const lever = new THREE.CatmullRomCurve3([[0.02, 0.89, -0.01], [0.07, 0.9, -0.03], [0.1, 0.87, -0.035]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  part(handle, merged(
    sloped(-0.03, [-0.05, 0.05, -0.04, 0.04], 0.2, [-0.03, 0.03, -0.028, 0.028]),
    ...boxes([[0.042, 0.76, 0.036, 0, 0.56, 0]]),
    new THREE.TubeGeometry(loop, 54, 0.0155, 7, true), new THREE.TubeGeometry(lever, 8, 0.008, 6),
  ), dark);

  // (Whoever clicks between the forks, or right beside the pump, means the jack. It is the
  // material that isn't seen: World shows every mesh of the furniture again as it likes.)
  const unseen = new THREE.MeshBasicMaterial({ visible: false });
  part(jack, merged(...boxes([[0.66, 0.1, FORK_Z1, 0, 0.06, FORK_Z1 / 2], [0.3, 0.6, 0.4, 0, 0.3, 0]])), unseen);

  const load = new THREE.Group();
  load.position.y = FORKS_Y;
  raised.add(load);

  const look: JackLook = {
    load,
    lift(up) {
      raised.position.y = up * LIFT;
      piston.scale.y = 0.13 + up * LIFT;
    },
    reach(far) {
      const more = Math.max(far, FORK_Z1) - FORK_Z1;
      shanks.scale.z = 1 + more / (JOINT_Z - FORK_Z0);
      tips.position.z = rollers.position.z = more;
    },
    handle(way, far) {
      steer.rotation.y = way + Math.PI;
      const tilt = Math.asin(THREE.MathUtils.clamp((far + HINGE.z) / BAR, 0, 0.95));
      handle.rotation.x = -tilt;
      return HINGE.y + Math.cos(tilt) * BAR;
    },
    roll(by) {
      for (const wheel of [wheels, hubs, spokes]) wheel.rotation.x += by / WHEEL_R;
    },
  };
  look.lift(0);
  jack.userData.jackLook = look;
  attach(jack);
}

/** How the jack in here is moved. */
export function jackLook(item: THREE.Object3D): JackLook {
  let look: JackLook | undefined;
  item.traverse((part) => { look ??= part.userData.jackLook as JackLook | undefined; });
  if (!look) throw new Error('no pallet jack in here');
  return look;
}
