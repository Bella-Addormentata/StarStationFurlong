/**
 * 🧶 What a knit looks like as fabric, stitch by stitch: in KNIT-CAD's preview (crtKnitApp.ts), and on what is made of it.
 *
 * Pure: numbers in, pixels out. Pinned by knitPaint.test.ts.
 */

import { KNIT_H, KNIT_W, at, dyeOf, isPurl, unpackStitches, yarnOf, type Knit, type Stitches } from './knit';

/** A stitch is this many pixels each way. */
export const STITCH_PX = 6;
export const FABRIC_W = KNIT_W * STITCH_PX;
export const FABRIC_H = KNIT_H * STITCH_PX;

/** How bright each pixel of a stitch is: a knit one is a V, whose legs run on into the one below… */
const V = ['#+..+#', '#+..+#', '.#++#.', '.#++#.', '..##..', '..##..'];
/** …and a purl one a bump that lies across. */
const BUMP = ['......', '.++++.', '######', '######', '.++++.', '......'];
const LIGHT: Record<string, number> = { '#': 1, '+': 0.86, '.': 0.58 };
const shades = (rows: readonly string[]): number[] => rows.flatMap((row) => [...row].map((one) => LIGHT[one]));
const [KNIT_LOOK, PURL_LOOK] = [shades(V), shades(BUMP)];

export const colorsOf = (yarns: Knit['yarns']): number[] => yarns.map((id) => dyeOf(id).color);

/** The whole piece, as RGBA, in these colours of its four yarns. */
export function fabricPixels(all: Stitches, colors: readonly number[]): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(FABRIC_W * FABRIC_H * 4);
  for (let y = 0; y < FABRIC_H; y++) {
    for (let x = 0; x < FABRIC_W; x++) {
      const stitch = all[at(Math.floor(x / STITCH_PX), Math.floor(y / STITCH_PX))];
      const light = (isPurl(stitch) ? PURL_LOOK : KNIT_LOOK)[(y % STITCH_PX) * STITCH_PX + (x % STITCH_PX)];
      const color = colors[yarnOf(stitch)];
      const i = (y * FABRIC_W + x) * 4;
      out[i] = ((color >> 16) & 0xff) * light;
      out[i + 1] = ((color >> 8) & 0xff) * light;
      out[i + 2] = (color & 0xff) * light;
      out[i + 3] = 255;
    }
  }
  return out;
}

/** The same on a canvas, which is as big as that then. */
export function paintFabric(canvas: HTMLCanvasElement, all: Stitches, colors: readonly number[]): void {
  if (canvas.width !== FABRIC_W || canvas.height !== FABRIC_H) [canvas.width, canvas.height] = [FABRIC_W, FABRIC_H];
  canvas.getContext('2d')?.putImageData(new ImageData(fabricPixels(all, colors), FABRIC_W, FABRIC_H), 0, 0);
}

/** The pictures that were made of knits, by their yarns and stitches. */
const pictures = new Map<string, string>();
const MOST_PICTURES = 80;

/** A small picture of one, a pixel to a stitch, as the address of an image; '' where none can be drawn. */
export function knitPicture({ yarns, stitches }: Pick<Knit, 'yarns' | 'stitches'>): string {
  const key = `${yarns.join()}:${stitches}`;
  const had = pictures.get(key);
  if (had !== undefined) return had;
  if (pictures.size >= MOST_PICTURES) pictures.clear();
  const all = unpackStitches(stitches);
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  let made = '';
  if (all && canvas) {
    [canvas.width, canvas.height] = [KNIT_W, KNIT_H];
    const colors = colorsOf(yarns);
    const of = Uint8ClampedArray.from([...all].flatMap((stitch) => {
      const [color, light] = [colors[yarnOf(stitch)], isPurl(stitch) ? 0.82 : 1];
      return [((color >> 16) & 0xff) * light, ((color >> 8) & 0xff) * light, (color & 0xff) * light, 255];
    }));
    canvas.getContext('2d')?.putImageData(new ImageData(of, KNIT_W, KNIT_H), 0, 0);
    made = canvas.toDataURL();
  }
  pictures.set(key, made);
  return made;
}
