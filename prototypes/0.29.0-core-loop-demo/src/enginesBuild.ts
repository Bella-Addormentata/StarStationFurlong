/**
 * 🔥🚀 A small thruster and the main engine of a ship, as players build them at a WORKBENCH out of what they cut on a LATHE and a MILL
 * (Dorkmo, 2026-12-31: "This would all feed into the assembly of a rocket engine? We could start with small thrusters, and then also
 * have bigger ones used for ships main engines?"). All that goes into one is there to be seen on it: benchRecipes.ts has the list.
 *
 * Both hang on the outside of a wall (furniture.ts `mount`). Local frame: the hull is at z = −0.5, and the exhaust goes to +z.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import { GADGET_SHAPES, gadgetSkin, inColor, turnedShape } from './gadgetShapes';

const HULL_Z = -0.5;
/** So far off the wall is the plate: on it, it would show through the wall in the room behind. */
const OFF = 0.02;
const PLATE = 0x2a3444;
const FRAME = 0x7d8894;
const COPPER = 0xc9744a;
const STEEL = 0xaab4bf;
const AMBER = 0xd4a84b;
/** The inside of what the fire goes through. */
const SOOT = 0x5a4a42;

const box = (color: number, w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => inColor(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
/** A pipe through these points. */
const pipe = (color: number, radius: number, ...through: Array<[number, number, number]>): THREE.BufferGeometry =>
  inColor(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(through.map((at) => new THREE.Vector3(...at)), false, 'catmullrom', 0.35), 18, radius, 8), color);
/** A ring about the axis that the fire goes along. */
const ring = (color: number, radius: number, thick: number, x: number, y: number, z: number): THREE.BufferGeometry => inColor(new THREE.TorusGeometry(radius, thick, 8, 36).translate(x, y, z), color);
/** What a LATHE makes, with its open end to +z: from `z` on, so long and so wide. */
const outward = (part: 'nozzle' | 'bell', color: number, long: number, wide: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  // (It lies along x on y = 0, with its middle at 0.)
  turnedShape(part, color, SOOT, long, wide, 24, 36).translate(long / 2, -wide / 2, 0).rotateY(-Math.PI / 2).translate(x, y, z);
/** A piece that lies along x on y = 0, standing up instead, its middle there. */
const upright = (shape: THREE.BufferGeometry, height: number, x: number, y: number, z: number): THREE.BufferGeometry => shape.translate(0, -height / 2, 0).rotateZ(Math.PI / 2).translate(x, y, z);

/** All of these are one mesh, 💡 and a warm spot deep in the throat is another. */
function assemble({ place, flat }: BuildCtx, parts: THREE.BufferGeometry[], throat: { r: number; y: number; z: number }): void {
  place(mergeGeometries(parts), gadgetSkin(), 0, 0, 0);
  for (const part of parts) part.dispose();
  place(new THREE.CircleGeometry(throat.r, 20), flat(0xffd9a0), 0, throat.y, throat.z);
}

/** 🔥 One nozzle on a small frame, a valve on either side of it for what it burns, and its control board in a box on top. */
export function buildThruster(ctx: BuildCtx): void {
  const y = 1.2;
  const valve = (side: number): THREE.BufferGeometry => GADGET_SHAPES.valve(0.24, 0.2).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(side * 0.27, y - 0.02, -0.33);
  assemble(ctx, [
    box(PLATE, 0.84, 0.84, 0.03, 0, y, HULL_Z + OFF + 0.015),
    box(FRAME, 0.62, 0.62, 0.05, 0, y, HULL_Z + 0.07),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => inColor(new THREE.CylinderGeometry(0.03, 0.03, 0.04, 6).rotateX(Math.PI / 2).translate(sx * 0.36, y + sy * 0.36, HULL_Z + 0.065), AMBER))),
    // The block that the nozzle is screwed into, and the nozzle.
    box(FRAME, 0.22, 0.22, 0.18, 0, y, -0.33),
    ring(STEEL, 0.085, 0.018, 0, y, -0.235),
    outward('nozzle', 0xc7ced6, 0.5, 0.36, 0, y, -0.25),
    valve(-1), valve(1),
    // Copper from the hull through each valve to the block.
    ...[-1, 1].flatMap((s) => [
      pipe(COPPER, 0.022, [s * 0.27, y - 0.32, HULL_Z + 0.06], [s * 0.27, y - 0.27, -0.36], [s * 0.27, y - 0.12, -0.33]),
      pipe(COPPER, 0.022, [s * 0.27, y + 0.08, -0.33], [s * 0.25, y + 0.19, -0.33], [s * 0.12, y + 0.17, -0.32], [s * 0.06, y + 0.09, -0.31]),
    ]),
    box(0xd9cfb4, 0.3, 0.14, 0.12, 0, y + 0.31, -0.37),
    box(0x7be495, 0.022, 0.022, 0.006, 0.1, y + 0.33, -0.307), box(PLATE, 0.14, 0.012, 0.006, -0.04, y + 0.33, -0.307), box(PLATE, 0.14, 0.012, 0.006, -0.04, y + 0.3, -0.307),
  ], { r: 0.045, y, z: -0.18 });
}

/** The pipe on the right goes round to the neck of the gas cylinder, over the middle of the bell. */
const NECK: ReadonlyArray<readonly [number, number, number]> = [[0.24, 0.72, -0.37], [0.13, 0.82, -0.33]];

/** 🚀 One big bell on four struts. The two motors at its sides drive the pumps, a gas cylinder pushes the fuel to them, and its two
 *  control boards are in the box beside that. */
export function buildMainEngine(ctx: BuildCtx): void {
  const y = 1.12;
  const [wide, long, from] = [1.24, 0.72, -0.23];
  const strut = (sx: number, sy: number): THREE.BufferGeometry => pipe(FRAME, 0.035, [sx * 0.84, y + 0.04 + sy * 0.93, HULL_Z + 0.08], [sx * 0.4, y + sy * 0.4, -0.33], [sx * 0.1, y + sy * 0.1, -0.26]);
  const valve = (x: number, at: number): THREE.BufferGeometry => upright(GADGET_SHAPES.valve(0.26, 0.2), 0.12, x, at, -0.36);
  assemble(ctx, [
    // A frame that is open in the middle, on a plate.
    box(PLATE, 1.84, 2.1, 0.03, 0, y + 0.04, HULL_Z + OFF + 0.015),
    ...[-1, 1].flatMap((s) => [box(FRAME, 1.84, 0.12, 0.07, 0, y + 0.04 + s * 0.99, HULL_Z + 0.08), box(FRAME, 0.12, 1.9, 0.07, s * 0.86, y + 0.04, HULL_Z + 0.08)]),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sy) => inColor(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 6).rotateX(Math.PI / 2).translate(sx * 0.86, y + 0.04 + sy * 0.99, HULL_Z + 0.13), AMBER))),
    ...[-1, 1].flatMap((sx) => [strut(sx, 1), strut(sx, -1)]),
    // The bell, with copper around it that is cooled by the fuel.
    box(FRAME, 0.32, 0.32, 0.12, 0, y, -0.33),
    outward('bell', 0xb98a5e, long, wide, 0, y, from),
    ring(COPPER, 0.25, 0.035, 0, y, -0.19),
    ring(STEEL, wide / 2 - 0.012, 0.02, 0, y, from + long - 0.012),
    // The pumps with their motors, upright at its sides.
    ...[-1, 1].flatMap((s) => [
      upright(GADGET_SHAPES.motor(0.52, 0.28), 0.28, s * 0.7, y - 0.12, -0.27),
      inColor(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 24).translate(s * 0.7, y - 0.46, -0.27), STEEL),
      pipe(COPPER, 0.045, [s * 0.7, y - 0.5, -0.3], [s * 0.62, y - 0.66, -0.36], [s * 0.36, y - 0.5, -0.36], [s * 0.2, y - 0.18, -0.21]),
      // Two valves to each, one before it and one behind.
      valve(s * 0.7, y + 0.36), valve(s * 0.42, y - 0.78),
      pipe(COPPER, 0.032, [s * 0.7, y + 0.46, -0.36], [s * 0.66, y + 0.62, -0.38], [s * 0.4, y + 0.64, -0.4], ...(s > 0 ? NECK.map(([x, up, z]): [number, number, number] => [x, y + up, z]) : [[-0.2, y + 0.74, -0.42] as [number, number, number]])),
      pipe(COPPER, 0.032, [s * 0.42, y - 0.68, -0.36], [s * 0.36, y - 0.5, -0.37], [s * 0.24, y - 0.32, -0.3]),
    ]),
    // The gas cylinder lies along the top, and the boards are in a box below.
    GADGET_SHAPES.cylinder(0.86, 0.24).translate(-0.28, y + 0.7, -0.33),
    box(FRAME, 0.04, 0.1, 0.12, -0.5, y + 0.7, -0.4), box(FRAME, 0.04, 0.1, 0.12, -0.2, y + 0.7, -0.4),
    box(0xd9cfb4, 0.34, 0.24, 0.13, 0.46, y + 0.82, -0.37),
    ...[0, 1].flatMap((i) => [box(PLATE, 0.2, 0.014, 0.006, 0.43, y + 0.86 - i * 0.06, -0.302), box(0x7be495, 0.024, 0.024, 0.006, 0.59, y + 0.86 - i * 0.06, -0.302)]),
  ], { r: 0.1, y, z: -0.12 });
}
