/**
 * 🏬 A rack for four crates (racks.ts): blue posts, orange beams with the number of each bay on
 * them, and shelves of slats that one sees through.
 *
 * World shows which bays are free with showRack: a click there is on the bay. 🤖 And a green sign on
 * a rack that is marked OUT, for the loader robots (loaderDoc.ts). Local frame
 * (rot 0): the front is at −z, as at every machine, but it is open on both sides. Pinned by
 * rackBuild.test.ts.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildCtx } from './furniture';
import { BAYS, SHELF, bayHigh, bayLeft } from './racks';

/** Its posts, m: as high as the shelf of what might be on top of it. */
const HIGH = SHELF.low + 2 * SHELF.each - 0.12;
/** The beams under the crates, in front of them and behind, and so high: a little before the posts,
 *  or the two would flicker where they cross. */
const BEAM = { z: 0.477, tall: 0.1 } as const;
/** (A crate is 0.92 m wide, with its rim.) */
const BAY = { wide: 0.92, tall: 0.86 } as const;

type Box = readonly [w: number, h: number, d: number, x: number, y: number, z: number];
const box = ([w, h, d, x, y, z]: Box): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const boxes = (list: readonly Box[]): THREE.BufferGeometry => mergeGeometries(list.map(box));

const ENDS = [-1, 1] as const;

/** The strokes of a number, as on a clock: which of them each one has, and where they are, in
 *  halves of its width and quarters of its height. */
const STROKES: Readonly<Record<string, readonly [x: number, y: number, along: boolean]>> = {
  a: [0, 2, true], b: [1, 1, false], c: [1, -1, false], d: [0, -2, true], e: [-1, -1, false], f: [-1, 1, false], g: [0, 0, true],
};
const NUMBERS = ['bc', 'abged', 'abgcd', 'fgbc'] as const;
const NUMBER = { wide: 0.036, tall: 0.066, line: 0.0105, deep: 0.004 } as const;

/** The number on this bay, as one reads it who looks along −z. (🗄️ It is on the slots of a rack for
 *  machines, too.) */
export function numberOf(no: number): THREE.BufferGeometry[] {
  const { wide, tall, line, deep } = NUMBER;
  return [...NUMBERS[no]].map((stroke) => {
    const [x, y, along] = STROKES[stroke];
    return box([along ? wide + line : line, along ? line : tall / 2 + line, deep, (x * wide) / 2, (y * tall) / 4, 0]);
  });
}

/** 🤖 The little sign on its middle posts, for "OUT". */
const OUT_SIGN = { wide: 0.24, tall: 0.11, apart: 0.07, y: bayHigh(2) + 0.12, z: 0.4935 } as const;
/** In the same strokes: each letter by those it has. The T has one more, down its middle. */
function outLetters(): THREE.BufferGeometry[] {
  const { tall, line, deep } = NUMBER;
  const strokes = (letter: string, x: number): THREE.BufferGeometry[] => [...letter].map((one) => {
    const [sx, sy, along] = STROKES[one];
    const { wide } = NUMBER;
    return box([along ? wide + line : line, along ? line : tall / 2 + line, deep, x + (sx * wide) / 2, (sy * tall) / 4, 0]);
  });
  return [...strokes('abcdef', -OUT_SIGN.apart), ...strokes('bcdef', 0), ...strokes('a', OUT_SIGN.apart), box([line, tall + line, deep, OUT_SIGN.apart, 0, 0])];
}

export function buildRack({ m, flat, place }: BuildCtx): void {
  place(mergeGeometries([
    ...[-0.98, 0, 0.98].flatMap((x) => ENDS.map((z) => box([x ? 0.04 : 0.07, HIGH, 0.07, x, HIGH / 2, z * 0.455]))),
    // What keeps its ends from folding.
    ...[-0.98, 0.98].flatMap((x) => [0.2, 0.62, 1.04, 1.46].map((y, i) => (
      new THREE.BoxGeometry(0.022, 0.024, 0.94).rotateX((i % 2 ? 1 : -1) * 0.44).translate(x, y + 0.2, 0)))),
  ]), m(0x274a6d, 0.55, 0.45), 0, 0, 0);
  place(boxes([SHELF.low, SHELF.low + SHELF.each].flatMap((y) => ENDS.map((z): Box => (
    [1.96, BEAM.tall, 0.03, 0, y - BEAM.tall / 2, z * BEAM.z])))), m(0xe8760a, 0.5, 0.4), 0, 0, 0);
  place(boxes([
    ...BAYS.flatMap((no) => [-0.39, -0.26, -0.13, 0, 0.13, 0.26, 0.39].map((x): Box => [0.05, 0.02, 0.92, bayLeft(no) + x, bayHigh(no) - 0.01, 0])),
    // Under the numbers.
    ...BAYS.flatMap((no) => ENDS.map((z): Box => [0.13, BEAM.tall - 0.006, 0.006, bayLeft(no), bayHigh(no) - BEAM.tall / 2, z * (BEAM.z + 0.016)])),
    ...ENDS.map((z): Box => [OUT_SIGN.wide, OUT_SIGN.tall, 0.006, 0, OUT_SIGN.y, z * OUT_SIGN.z]),
  ]), m(0x1b222b, 0.7, 0.3), 0, 0, 0);
  place(mergeGeometries(BAYS.flatMap((no) => ENDS.flatMap((z) => numberOf(no).map((stroke) => (
    stroke.rotateY(z < 0 ? Math.PI : 0).translate(bayLeft(no), bayHigh(no) - BEAM.tall / 2, z * (BEAM.z + 0.02))))))), flat(0xffd27a), 0, 0, 0);
  const out = place(mergeGeometries(ENDS.flatMap((z) => outLetters().map((one) => (
    one.rotateY(z < 0 ? Math.PI : 0).translate(0, OUT_SIGN.y, z * (OUT_SIGN.z + 0.0051)))))), flat(0x2fe6a0), 0, 0, 0);
  out.userData.out = true;
  out.scale.setScalar(0);
  // Whoever clicks in a free bay means that, and not what is behind it.
  const unseen = new THREE.MeshBasicMaterial({ visible: false });
  for (const no of BAYS) {
    const room = place(new THREE.BoxGeometry(BAY.wide, BAY.tall, 0.94), unseen, bayLeft(no), bayHigh(no) + BAY.tall / 2, 0);
    room.userData.bay = no;
  }
}

/** Which bays of a rack are free: a click on what stands in one of the others is for that. 🤖 And
 *  whether it is marked OUT. */
export function showRack(rack: THREE.Object3D, free: readonly number[], out = false): void {
  rack.traverse((part) => {
    if (part.userData.out) part.scale.setScalar(out ? 1 : 0);
    const no = part.userData.bay as number | undefined;
    // (World shows every mesh of the furniture again as it likes, so hiding it won't do.)
    if (no !== undefined) part.raycast = free.includes(no) ? THREE.Mesh.prototype.raycast : () => {};
  });
}
