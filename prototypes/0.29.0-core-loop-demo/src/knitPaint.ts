/**
 * 🧶 What a knit looks like as fabric, stitch by stitch: in KNIT-CAD's preview (crtKnitApp.ts), and on what is made of it.
 *
 * Pure: numbers in, pixels out. Pinned by knitPaint.test.ts.
 */

import { KNIT_H, KNIT_W, at, isPurl, lookOf, unpackStitches, yarnNoOf, yarnsIn, type Seen, type Stitches } from './knit';
import { yarnLook, type YarnLook } from './yarn';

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

/** The four yarns of a pattern, for as long as it isn't said which those are: as an amber screen shows them, the brightest first. */
export const UNDYED: readonly YarnLook[] = [{ color: 0xffb84d }, { color: 0xc06a18 }, { color: 0x73390d }, { color: 0x341704 }];
export const looksOf = ({ yarns }: Pick<Seen, 'yarns'>): readonly YarnLook[] => yarns?.map((kind, no) => (kind ? yarnLook(kind) : UNDYED[no])) ?? UNDYED;

/** 🧵 Every fifth stitch or so is a fleck of the other colour that is in a yarn, where nobody would look for one. */
const isFleck = (col: number, row: number): boolean => ((Math.imul(col + 7, 73856093) ^ Math.imul(row + 3, 19349663)) >>> 7) % 5 === 0;
/** What a stitch looks like. */
export const lookAt = (yarn: YarnLook, col: number, row: number): Omit<YarnLook, 'fleck'> => (yarn.fleck && isFleck(col, row) ? yarn.fleck : yarn);

/** 🌟 How much of the light's own colour there is in a pixel of yarn that glitters: where a stitch is brightest, on some of
 *  them more than on others. */
const SHINE = [0.75, 0.1, 0.35, 0, 0.55, 0.15, 0] as const;
const LIGHT_COLOR = 0xfff6d8;
/** What glows is not as dark in the hollows between its stitches, nor is what is smooth, and that shines a little; and there
 *  are hardly any to be seen in what is fluffy. */
const lit = (light: number): number => 0.5 + light / 2;
const SATIN = 0.14;
const hazy = (light: number): number => 0.72 + light / 4;

/** The whole piece, as RGBA, with its four yarns looking like that. */
export function fabricPixels(all: Stitches, yarns: readonly YarnLook[]): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(FABRIC_W * FABRIC_H * 4);
  for (let y = 0; y < FABRIC_H; y++) {
    for (let x = 0; x < FABRIC_W; x++) {
      const [col, row] = [Math.floor(x / STITCH_PX), Math.floor(y / STITCH_PX)];
      const stitch = all[at(col, row)];
      const { color, look, smooth, fluffy } = { ...lookAt(yarns[yarnNoOf(stitch)], col, row), fluffy: yarns[yarnNoOf(stitch)].fluffy };
      let light = (isPurl(stitch) ? PURL_LOOK : KNIT_LOOK)[(y % STITCH_PX) * STITCH_PX + (x % STITCH_PX)];
      const shine = look === 'glitters' && light === 1 ? SHINE[(col * 3 + row * 5) % SHINE.length] : smooth && light === 1 ? SATIN : 0;
      if (fluffy) light = hazy(light);
      else if (look === 'glows' || smooth) light = lit(light);
      const i = (y * FABRIC_W + x) * 4;
      for (const [n, shift] of [16, 8, 0].entries()) {
        const own = ((color >> shift) & 0xff) * light;
        out[i + n] = own + (((LIGHT_COLOR >> shift) & 0xff) - own) * shine;
      }
      out[i + 3] = 255;
    }
  }
  return out;
}

/** 🌟 Is there any yarn in it that glows? */
export const glows = (all: Stitches, yarns: readonly YarnLook[]): boolean => yarnsIn(all).some((no) => yarns[no].look === 'glows' || yarns[no].fleck?.look === 'glows');

/** The light that a piece like that gives off: all of what glows, and of the rest so big a share. */
export function lightPixels(all: Stitches, yarns: readonly YarnLook[], rest: number): Uint8ClampedArray<ArrayBuffer> {
  const out = fabricPixels(all, yarns);
  for (let i = 0; i < out.length; i += 4) {
    const px = i / 4;
    const [col, row] = [Math.floor((px % FABRIC_W) / STITCH_PX), Math.floor(px / FABRIC_W / STITCH_PX)];
    if (lookAt(yarns[yarnNoOf(all[at(col, row)])], col, row).look !== 'glows') for (const n of [0, 1, 2]) out[i + n] *= rest;
  }
  return out;
}

/** The same on a canvas, which is as big as that then. */
export function paintFabric(canvas: HTMLCanvasElement, all: Stitches, yarns: readonly YarnLook[], pixels = fabricPixels(all, yarns)): void {
  if (canvas.width !== FABRIC_W || canvas.height !== FABRIC_H) [canvas.width, canvas.height] = [FABRIC_W, FABRIC_H];
  canvas.getContext('2d')?.putImageData(new ImageData(pixels, FABRIC_W, FABRIC_H), 0, 0);
}

/** The pictures that were made of knits, by their yarns and stitches. */
const pictures = new Map<string, string>();
const MOST_PICTURES = 80;

/** A small picture of one, a pixel to a stitch, as the address of an image; '' where none can be drawn. */
export function knitPicture(knit: Seen): string {
  const { stitches } = knit;
  const key = lookOf(knit);
  const had = pictures.get(key);
  if (had !== undefined) return had;
  if (pictures.size >= MOST_PICTURES) pictures.clear();
  const all = unpackStitches(stitches);
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  let made = '';
  if (all && canvas) {
    [canvas.width, canvas.height] = [KNIT_W, KNIT_H];
    const looks = looksOf(knit);
    const of = Uint8ClampedArray.from([...all].flatMap((stitch, i) => {
      const [{ color }, light] = [lookAt(looks[yarnNoOf(stitch)], i % KNIT_W, Math.floor(i / KNIT_W)), isPurl(stitch) ? 0.82 : 1];
      return [((color >> 16) & 0xff) * light, ((color >> 8) & 0xff) * light, (color & 0xff) * light, 255];
    }));
    canvas.getContext('2d')?.putImageData(new ImageData(of, KNIT_W, KNIT_H), 0, 0);
    made = canvas.toDataURL();
  }
  pictures.set(key, made);
  return made;
}
