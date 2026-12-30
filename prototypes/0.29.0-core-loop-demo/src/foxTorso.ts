/**
 * 🦊 The shape of a fox's body: a pear, whose belly bows forward and whose back is flat. The rig is built of it
 * (voxelCharacter.ts), and clothes are cut to it (garment.ts).
 *
 * In the frame of the torso: the fox looks along +z, and stands 1.03 m under the origin. Pure: no three.js.
 * Pinned by foxTorso.test.ts.
 */

/** How far from the middle its side is, m, and how high up, from the bottom to the top: a smooth curve goes through
 *  these. */
export const PEAR: ReadonlyArray<readonly [radius: number, y: number]> = [
  [0.000, -0.445], [0.130, -0.425], [0.240, -0.38], [0.400, -0.24], [0.455, -0.06], [0.430, 0.10], [0.345, 0.24], [0.240, 0.33], [0.000, 0.38],
];
/** Points along it, beside the first. */
export const PEAR_STEPS = 36;
/** It is less deep than it is wide. */
export const DEEP = 0.82;

/** How far to the front or back a point of it is, of a body that is as round as `z` says: the belly bows out, and the
 *  back is flat at the shoulders and rounder at the rump. */
export function bowed(y: number, z: number): number {
  const rump = Math.min(1, Math.max(0, (-y - 0.05) / 0.25));
  const back = 0.87 + 0.10 * rump;
  const s = Math.min(1, Math.max(0, (z + 0.06) / 0.12));
  return z * (back + (1.06 - back) * s * s * (3 - 2 * s));
}

/** The curve between the four points around it, as three.js has it. */
function smooth(t: number, a: number, b: number, c: number, d: number): number {
  const [v0, v1] = [(c - a) / 2, (d - b) / 2];
  return (2 * b - 2 * c + v0 + v1) * t ** 3 + (-3 * b + 3 * c - 2 * v0 - v1) * t ** 2 + v0 * t + b;
}

const sideAt = (part: number): [radius: number, y: number] => {
  const p = (PEAR.length - 1) * part;
  const i = Math.min(Math.floor(p), PEAR.length - 1);
  const [a, b, c, d] = [PEAR[i === 0 ? i : i - 1], PEAR[i], PEAR[Math.min(i + 1, PEAR.length - 1)], PEAR[Math.min(i + 2, PEAR.length - 1)]];
  return [smooth(p - i, a[0], b[0], c[0], d[0]), smooth(p - i, a[1], b[1], c[1], d[1])];
};

/** The side of the body from the top down, so finely that it is as good as straight between two of these. */
export const SIDE: ReadonlyArray<readonly [radius: number, y: number]> = Array.from({ length: 181 }, (_, i) => sideAt(1 - i / 180));

/** How far from the middle its side is at this height, m; 0 above it and below. */
export function radiusAt(y: number): number {
  if (y >= SIDE[0][1] || y <= SIDE[SIDE.length - 1][1]) return 0;
  const i = SIDE.findIndex(([, at]) => at <= y);
  const [[r0, y0], [r1, y1]] = [SIDE[i - 1], SIDE[i]];
  return y0 === y1 ? r1 : r0 + (r1 - r0) * ((y0 - y) / (y0 - y1));
}

/** An arm hangs from its shoulder down along −y. So thick it is there, and at the wrist, m, and so far it is to that… */
export const ARM = { thick: [0.135, 0.112], long: 0.42, bow: 0.038, shoulder: { r: 0.135, y: -0.02 } } as const;
/** …and so far out from there its middle is, in between: it is bent at the elbow. */
export const armBow = (down: number): number => (down <= 0 || down >= ARM.long ? 0 : ARM.bow * Math.sin((Math.PI * down) / ARM.long));
