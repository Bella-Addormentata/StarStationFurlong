/**
 * 🧵 A picture of a fox in a garment, from the front or the back: in SEW-CAD while it is drawn (crtSewApp.ts), and wherever
 * the game shows which garment one is. It is drawn point by point here, out of the same shape that the fox wears
 * (garmentShape.ts), so it needs no 3D screen of its own.
 *
 * Pure but for garmentPicture: numbers in, pixels out. Pinned by garmentShape.test.ts.
 */

import { ARM, DEEP, SIDE, armBow, bowed } from './foxTorso';
import type { Cut } from './garment';
import { ARM_AT, bodyCloth, collarCloth, join, sleeveCloth, type Cloth, type Edges } from './garmentShape';
import { KNIT_H, KNIT_W, at, isPurl, lookOf, unpackStitches, yarnNoOf, type Seen } from './knit';
import { lookAt, looksOf } from './knitPaint';
import { suitCloth } from './suitShape';

/** A net around the y axis, for what is round on a fox. */
function round(rings: ReadonlyArray<readonly [r: number, y: number]>, place: (x: number, y: number, z: number) => [number, number, number], n = 24): Cloth {
  const cloth: Cloth = { at: [], on: [], faces: [] };
  rings.forEach(([r, y], j) => {
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      cloth.at.push(...place(Math.sin(a) * r, y, Math.cos(a) * r));
      cloth.on.push(0, 0);
      if (i === n || j === rings.length - 1) continue;
      const p = j * (n + 1) + i;
      cloth.faces.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2);
    }
  });
  return cloth;
}
const ball = (r: number, x: number, y: number, z: number, [w, h, d] = [1, 1, 1]): Cloth =>
  round(Array.from({ length: 13 }, (_, i) => [r * Math.sin((i * Math.PI) / 12), r * Math.cos((i * Math.PI) / 12)] as const), (a, b, c) => [x + a * w, y + b * h, z + c * d]);

/** Its arm, that hangs a little out from its side, in the frame of the torso. */
const hung = (cloth: Cloth, side: -1 | 1): Cloth => {
  const [c, s] = [Math.cos(ARM_AT.out), Math.sin(ARM_AT.out) * side];
  const all: number[] = [];
  for (let i = 0; i < cloth.at.length; i += 3) all.push(side * ARM_AT.x + cloth.at[i] * c - cloth.at[i + 1] * s, ARM_AT.y + cloth.at[i] * s + cloth.at[i + 1] * c, cloth.at[i + 2]);
  return { ...cloth, at: all };
};

/** The fox itself, as simple as it can be: enough to see what fits. */
let fox: Cloth | null = null;
const theFox = (): Cloth => (fox ??= join(
  round(SIDE.filter((_, i) => i % 6 === 0), (x, y, z) => [x, y, bowed(y, z * DEEP)]),
  ...([-1, 1] as const).flatMap((side) => [
    hung(join(ball(ARM.shoulder.r, 0, ARM.shoulder.y, 0), round(Array.from({ length: 9 }, (_, i) => [ARM.thick[0] + (ARM.thick[1] - ARM.thick[0]) * (i / 8), (-ARM.long * i) / 8] as const), (x, y, z) => [x + side * armBow(-y), y, z]), ball(0.14, side * -0.022, -0.47, 0.012)), side),
    round([[0.16, -0.3], [0.17, -0.45], [0.14, -0.8], [0.15, -0.92]], (x, y, z) => [x + side * 0.17, y, z]), ball(0.17, side * 0.18, -0.93, 0.06, [1, 0.6, 1.2]),
    round([[0, 1.5], [0.05, 1.42], [0.13, 1.2], [0.19, 0.98]], (x, y, z) => [x + side * (0.36 + (y - 0.98) * 0.22), y, z * 0.35]),
  ]),
  ball(0.62, 0, 0.94, 0, [1.05, 0.88, 0.9]),
));
const EYES = [ball(0.075, -0.24, 0.92, 0.5, [0.8, 1.2, 0.6]), ball(0.075, 0.24, 0.92, 0.5, [0.8, 1.2, 0.6]), ball(0.035, 0, 0.78, 0.55)];

/** What there is to see: so much of it in m, from the middle of the picture. */
const [MID_Y, HALF_H] = [0.22, 1.32];
/** The same for a closer look, from the fox's nose to its knees. */
const CLOSE = [-0.06, 0.95] as const;

/** What a garment looks like from the front, or the back: RGBA. Where there is nothing it is clear. */
export function paintGarment(size: { w: number; h: number }, { cut, knit, edges }: { cut: Pick<Cut, 'shape' | 'lay'>; knit: Seen; edges?: Edges }, { back = false, fur = 0xb9b4ac, close = false }: { back?: boolean; fur?: number; close?: boolean } = {}): Uint8ClampedArray<ArrayBuffer> {
  const { w, h } = size;
  const out = new Uint8ClampedArray(w * h * 4);
  const near = new Float32Array(w * h).fill(-Infinity);
  const stitches = unpackStitches(knit.stitches);
  const looks = looksOf(knit);
  const [mid, half] = close ? CLOSE : [MID_Y, HALF_H];
  const m = h / 2 / half;
  const draw = ({ at: points, on, faces }: Cloth, color: number | null): void => {
    const px = (i: number): [number, number, number] => [w / 2 + points[i * 3] * (back ? -1 : 1) * m, h / 2 - (points[i * 3 + 1] - mid) * m, points[i * 3 + 2] * (back ? -1 : 1)];
    for (let f = 0; f < faces.length; f += 3) {
      const [i, j, k] = [faces[f], faces[f + 1], faces[f + 2]];
      const [a, b, c] = [px(i), px(j), px(k)];
      const all = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
      if (Math.abs(all) < 1e-9) continue;
      // How much it looks at us, and up: that is how bright it is.
      const [nx, ny, nz] = [(b[1] - a[1]) * (c[2] - a[2]) * m - (b[2] - a[2]) * m * (c[1] - a[1]), (b[2] - a[2]) * m * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) * m, all];
      const long = Math.hypot(nx, ny, nz) || 1;
      const sign = nz < 0 ? -1 : 1;
      const light = Math.min(1.06, 0.62 + 0.36 * Math.abs(nz / long) - 0.14 * ((ny * sign) / long) - 0.06 * ((nx * sign) / long));
      for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)); y <= Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5)); y++) {
        for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5)); x <= Math.min(w - 1, Math.floor(Math.max(a[0], b[0], c[0]) - 0.5)); x++) {
          const [X, Y] = [x + 0.5, y + 0.5];
          const q = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / all;
          const r = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / all;
          const p = 1 - q - r;
          if (p < -1e-6 || q < -1e-6 || r < -1e-6) continue;
          const z = p * a[2] + q * b[2] + r * c[2];
          const n = y * w + x;
          if (z <= near[n]) continue;
          near[n] = z;
          let [rgb, shade] = [color ?? 0xffffff, light];
          if (color === null && stitches) {
            const u = p * on[i * 2] + q * on[j * 2] + r * on[k * 2];
            const v = 1 - (p * on[i * 2 + 1] + q * on[j * 2 + 1] + r * on[k * 2 + 1]);
            const [col, row] = [Math.min(KNIT_W - 1, Math.max(0, Math.floor(u * KNIT_W))), Math.min(KNIT_H - 1, Math.max(0, Math.floor(v * KNIT_H)))];
            const stitch = stitches[at(col, row)];
            rgb = lookAt(looks[yarnNoOf(stitch)], col, row).color;
            if (isPurl(stitch)) shade *= 0.86;
          }
          out[n * 4] = ((rgb >> 16) & 0xff) * shade;
          out[n * 4 + 1] = ((rgb >> 8) & 0xff) * shade;
          out[n * 4 + 2] = (rgb & 0xff) * shade;
          out[n * 4 + 3] = 255;
        }
      }
    }
  };
  draw(theFox(), fur);
  if (!back) for (const eye of EYES) draw(eye, 0x2a2622);
  if (cut.shape.suit) {
    const { torso, arms, legs } = suitCloth({ cut, edges });
    draw(torso, null);
    for (const [i, side] of ([-1, 1] as const).entries()) {
      draw(hung(arms[i], side), null);
      draw({ ...legs[i], at: legs[i].at.map((n, j) => n + [side * 0.17, -0.3, 0][j % 3]) }, null);
    }
    return out;
  }
  draw(bodyCloth(cut, { knit, edges }), null);
  if (cut.shape.collar > 0) draw(collarCloth(cut), null);
  if (cut.shape.sleeve > 0) for (const side of [-1, 1] as const) draw(hung(sleeveCloth(cut, side, { knit, edges }), side), null);
  return out;
}

/** The pictures that were made, by what is on them. */
const pictures = new Map<string, string>();
const MOST_PICTURES = 60;
const SIZE = { w: 84, h: 110 };

/** A small picture of a fox in a garment, as the address of an image; '' where none can be drawn. */
export function garmentPicture({ cut, knit, edges }: { cut: Pick<Cut, 'shape' | 'lay'>; knit: Seen; edges?: Edges }, back = false): string {
  const key = JSON.stringify([cut.shape, cut.lay, lookOf(knit), edges, back]);
  const had = pictures.get(key);
  if (had !== undefined) return had;
  if (pictures.size >= MOST_PICTURES) pictures.clear();
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  let made = '';
  if (canvas) {
    [canvas.width, canvas.height] = [SIZE.w * 2, SIZE.h * 2];
    canvas.getContext('2d')?.putImageData(new ImageData(paintGarment({ w: canvas.width, h: canvas.height }, { cut, knit, edges }, { back }), canvas.width, canvas.height), 0, 0);
    made = canvas.toDataURL();
  }
  pictures.set(key, made);
  return made;
}
/** That in a panel. */
export const garmentImage = (src: string, name: string): string => (src
  ? `<img src="${src}" alt="${name}" width="${SIZE.w}" height="${SIZE.h}" style="flex:none; border:1px solid rgba(212,168,75,0.35); background:rgba(212,168,75,0.08);">` : '');
