/**
 * 🗄️ A rack for the machines that keep a station going (racks.ts, stationMachines.ts): four
 * slots, one over the other, each with its number, behind blank plates for as long as nothing
 * stands in them. Over its roof go the pipes for water, hydrogen and oxygen, from one side to the
 * other, so that those of a whole row are one.
 *
 * World shows which slots are taken with showSlots. Local frame (rot 0): the front is at −z, as
 * at every machine, and it is closed on the other sides. Pinned by machineRackBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import { boxPart, inColors, painted, tubePart } from './paintedParts';
import type { Painted } from './paintedParts';
import { BAYS, SLOT, slotHigh } from './racks';
import { numberOf } from './rackBuild';

const FRAME = 0x3d4a5b;
const DARK = 0x232d3a;
const PLATE = 0x364455;
const SLIT = 0x0b0f15;
const LIGHT = 0x59dcff;
/** The colours that they have on the machines, too. */
export const WATER = 0x3f9fd8;
export const HYDROGEN = 0xc8402e;
export const OXYGEN = 0xe8f1f8;

/** Its roof is that high, m. */
const ROOF = slotHigh(BAYS.length);
const TALL = ROOF - SLOT.low;
const MIDDLE = SLOT.low + TALL / 2;
/** A blank plate, m, where it is, and how far back it is behind a machine, at the end of the slot. */
const BLANK = { wide: 0.86, tall: 0.488, z: -0.43, back: 0.4 } as const;

const ENDS = [-1, 1] as const;

/** Slits in a panel, one over the other. */
const slits = (n: number, wide: number, x: number, from: number, each: number, z: number): Painted[] =>
  Array.from({ length: n }, (_, i): Painted => [boxPart(wide, 0.012, 0.004, x, from + i * each, z), SLIT]);

export function buildMachineRack({ m, flat, place }: BuildCtx): void {
  place(painted([
    [boxPart(0.98, SLOT.low, 0.94, 0, SLOT.low / 2, 0.01), DARK],
    [boxPart(1, SLOT.roof - 0.01, 0.96, 0, ROOF - SLOT.roof / 2 - 0.005, 0), FRAME],
    ...ENDS.flatMap((x) => ENDS.map((z): Painted => [boxPart(0.065, TALL, 0.065, x * 0.4655, MIDDLE, z * 0.4425), FRAME])),
    // Its sides and its back, a little further in than the posts.
    ...ENDS.map((x): Painted => [boxPart(0.02, TALL, 0.84, x * 0.478, MIDDLE, 0), DARK]),
    [boxPart(0.88, TALL, 0.02, 0, MIDDLE, 0.455), DARK],
    ...slits(12, 0.6, 0, SLOT.low + 0.2, 0.14, 0.467),
    // What the machines stand on: no further forward than what is behind the window of one that
    // takes more than one slot.
    ...BAYS.map((no): Painted => [boxPart(0.87, 0.012, 0.71, 0, slotHigh(no) + 0.001, 0.07), DARK]),
    // The pipes, on their feet, and a tray for the cables before them.
    ...([[WATER, 0.02], [HYDROGEN, 0.17], [OXYGEN, 0.32]] as const).flatMap(([color, z]): Painted[] => [
      [tubePart(0.042, 1, 0, ROOF + 0.075, z, true), color],
      [tubePart(0.055, 0.05, 0.3, ROOF + 0.075, z, true), DARK],
      [tubePart(0.02, 0.06, -0.3, ROOF + 0.02, z), color],
      [boxPart(0.05, 0.04, 0.1, 0.3, ROOF + 0.01, z), DARK],
    ]),
    ...ENDS.map((side): Painted => [boxPart(1, 0.05, 0.012, 0, ROOF + 0.02, -0.25 + side * 0.1), FRAME]),
    ...[-0.375, -0.125, 0.125, 0.375].map((x): Painted => [boxPart(0.03, 0.01, 0.2, x, ROOF + 0.005, -0.25), FRAME]),
    ...([[0x1d6fa5, -0.05], [0x22272f, -0.018], [0xd4a84b, 0.016], [0x22272f, 0.05]] as const).map(([color, z]): Painted => [tubePart(0.016, 1, 0, ROOF + 0.026, z - 0.25, true, 8), color]),
  ]), inColors(m(0xffffff, 0.6, 0.35)), 0, 0, 0);
  // Its lights, up the two posts, and the numbers of the slots, to the left as one reads them.
  place(painted([
    ...ENDS.map((x): Painted => [boxPart(0.012, TALL - 0.08, 0.006, x * 0.4895, MIDDLE, -0.4765), LIGHT]),
    ...BAYS.flatMap((no) => numberOf(no).map((stroke): Painted => [stroke.rotateY(Math.PI).translate(0.458, slotHigh(no) + 0.25, -0.4775), 0xffd27a])),
  ]), inColors(flat(0xffffff)), 0, 0, 0);
  const blank = (no: number): THREE.BufferGeometry => {
    const y = slotHigh(no) + SLOT.each / 2;
    const face = BLANK.z - 0.012;
    return painted([
      [boxPart(BLANK.wide, BLANK.tall, 0.02, 0, y, BLANK.z), PLATE],
      ...slits(5, 0.56, 0, y - 0.1, 0.05, face),
      ...ENDS.flatMap((x): Painted[] => [
        [boxPart(0.02, 0.16, 0.018, x * 0.36, y, face - 0.006), 0x8d99a8],
        [boxPart(0.014, 0.014, 0.006, x * 0.41, y + 0.2, face), 0x8d99a8],
        [boxPart(0.014, 0.014, 0.006, x * 0.41, y - 0.2, face), 0x8d99a8],
      ]),
    ]);
  };
  const plates = BAYS.map(blank);
  const all = place(mergeGeometries(plates), inColors(m(0xffffff, 0.65, 0.3)), 0, 0, 0);
  const each = plates[0].getAttribute('position').count;
  const at = all.geometry.getAttribute('position');
  const z = Array.from({ length: at.count }, (_, i) => at.getZ(i));
  all.userData.showSlots = (empty: readonly number[]): void => {
    z.forEach((is, i) => at.setZ(i, empty.includes(Math.floor(i / each)) ? is : is + BLANK.back - BLANK.z));
    at.needsUpdate = true;
    all.geometry.computeBoundingSphere();
    all.geometry.computeBoundingBox();
  };
}

/** Which slots of a rack nothing stands in: the plates of the others are at the back, behind what
 *  does. (World shows every mesh of the furniture again as it likes, so hiding them won't do.) */
export function showSlots(rack: THREE.Object3D, empty: readonly number[]): void {
  rack.traverse((part) => { (part.userData.showSlots as ((empty: readonly number[]) => void) | undefined)?.(empty); });
}
