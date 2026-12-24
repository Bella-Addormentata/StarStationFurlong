/**
 * 🖥🎡 The number screen in the roulette table (Dorkmo 2026-12-23: "should we
 * build a number CRT display into the table looking up so that players don't
 * have to look up and away to view it?"): a small CRT set flat into the table
 * top between the wheel and the outside bets, its face up, with the wheel's
 * last numbers in their pockets' colours. The newest is the large one, top
 * left; the others follow it left to right, row by row. For a player at the
 * end of the table, who would see it lie on its side and from further off,
 * the picture is turned to them, with fewer and larger numbers.
 *
 * Which numbers it shows is the room's, the same for everybody
 * (rouletteNumbers.ts), and never one before its ball lies still on this page
 * (casinoTableSession.ts). Which way up it reads is each page's own, as the
 * print on the felt is (casinoTable3d turnTo).
 */

import * as THREE from 'three';
import { crtFaceGeometry, crtScreenMaterial, crtTick, type CrtLook } from './arcadeCrt';
import type { FeltPoint, FeltRect } from './games/casinoLayout';
import { pocketColor } from './games/roulette';
import { drawPixelText, pixelGlyph, pixelTextWidth, type PixelSurface } from './pixelFont';

/** The tube's pixels, as it lies before a player at a long side. */
export const NUMBER_CRT_W = 160;
export const NUMBER_CRT_H = 120;

/** One number's place on the picture, and its digits' size: a font pixel is
 *  taller than wide, since the table is seen at a slant. */
interface Tile {
  x: number;
  y: number;
  w: number;
  h: number;
  px: number;
  py: number;
}

/** A picture `w` pixels wide of `cols` columns, each cell as given: the
 *  newest number over the first two columns and rows, then the rest of those
 *  rows and the rows below, cell by cell. */
function picture(w: number, cols: number, rows: number, cell: Omit<Tile, 'x' | 'y'>, large: Pick<Tile, 'px' | 'py'>): { w: number; tiles: Tile[] } {
  const tiles: Tile[] = [{ x: 0, y: 0, w: cell.w * 2, h: cell.h * 2, ...large }];
  for (let r = 0; r < rows; r++) {
    for (let c = r < 2 ? 2 : 0; c < cols; c++) tiles.push({ ...cell, x: c * cell.w, y: r * cell.h });
  }
  return { w, tiles };
}

/** For the long sides, and turned a quarter for the ends. */
const SIDE = picture(NUMBER_CRT_W, 5, 3, { w: 32, h: 40, px: 2, py: 4 }, { px: 5, py: 9 });
const END = picture(NUMBER_CRT_H, 3, 4, { w: 40, h: 40, px: 3, py: 4 }, { px: 6, py: 9 });

/** How many numbers the screen shows (at an end: fewer). */
export const NUMBERS_ON_CRT = SIDE.tiles.length;

const GLASS = '#05070A';
const INK = '#FFF8E8';
/** Each colour's tile: `edge` round the newest, `rim` round the others. (A
 *  red tile's rim is darker than the tile: seen small, a light one runs
 *  together with the red tile beside it.) */
const TILE = {
  red: { fill: '#C9302C', edge: '#FF7A66', rim: '#6B1512' },
  black: { fill: '#14171D', edge: '#8B93A3', rim: '#8B93A3' },
  green: { fill: '#17803F', edge: '#5FE08F', rim: '#0B4A23' },
} as const;

/** How much wider and taller each stroke is than its font pixels. */
const BOLD = 1;

/** A number's digits in the middle of its tile. ('0' as the font's letter O:
 *  its own zero is slashed, and reads as an 8 at a slant.) */
function paintDigits(c: PixelSurface, n: number, t: Tile): void {
  const text = String(n);
  const gap = t.px;
  const w = text.length * 5 * t.px + (text.length - 1) * gap + BOLD;
  const h = 7 * t.py + BOLD;
  let x = t.x + Math.round((t.w - w) / 2);
  const y = t.y + Math.round((t.h - h) / 2);
  c.fillStyle = INK;
  for (const ch of text) {
    pixelGlyph(ch === '0' ? 'O' : ch)!.rows.forEach((row, r) => {
      for (let i = 0; i < row.length; i++) {
        let end = i;
        while (end < row.length && row[end]) end++;
        if (end > i) c.fillRect(x + i * t.px, y + r * t.py, (end - i) * t.px + BOLD, t.py + BOLD);
        i = end;
      }
    });
    x += 5 * t.px + gap;
  }
}

/** The tube's surface for a picture turned a quarter: its top at the tube's
 *  right edge, its left at the top. */
function quarterTurned(tube: PixelSurface): PixelSurface {
  return {
    get fillStyle() { return tube.fillStyle; },
    set fillStyle(style) { tube.fillStyle = style; },
    fillRect: (x, y, w, h) => tube.fillRect(NUMBER_CRT_W - y - h, x, h, w),
  };
}

/** Paint the tube: the `numbers`, newest first, or what it is for while the
 *  wheel has had no spin; for a player at an `end` of the table, turned to
 *  them. */
export function paintNumberCrt(tube: PixelSurface, numbers: readonly number[], end = false): void {
  tube.fillStyle = GLASS;
  tube.fillRect(0, 0, NUMBER_CRT_W, NUMBER_CRT_H);
  const c = end ? quarterTurned(tube) : tube;
  const { w, tiles } = end ? END : SIDE;
  if (numbers.length === 0) {
    const scale = end ? 2 : 3;
    const line = (text: string, y: number) =>
      drawPixelText(c, text, Math.round((w - pixelTextWidth(text, scale) + scale) / 2), y, '#8B93A3', scale);
    line('LAST', end ? 56 : 30);
    line('NUMBERS', end ? 84 : 62);
    return;
  }
  numbers.slice(0, tiles.length).forEach((n, i) => {
    const t = tiles[i];
    const look = TILE[pocketColor(n)];
    const line = i === 0 ? 2 : 1;
    c.fillStyle = i === 0 ? look.edge : look.rim;
    c.fillRect(t.x + 1, t.y + 1, t.w - 2, t.h - 2);
    c.fillStyle = look.fill;
    c.fillRect(t.x + 1 + line, t.y + 1 + line, t.w - 2 - line * 2, t.h - 2 - line * 2);
    paintDigits(c, n, t);
  });
}

const LOOK: CrtLook = {
  inset: [0.95, 0.94],
  lines: [NUMBER_CRT_W, NUMBER_CRT_H],
  warp: 0.03,
  scan: 0.3,
  glow: 0.16,
  saturation: 1.08,
  rest: [0.004, 0.006, 0.008],
};

/** The bezel round the glass, and how far it stands above the felt (about a
 *  chip's height). */
const BEZEL = 0.009;
const BEZEL_H = 0.009;
const BULGE = 0.006;

export interface NumberCrt {
  /** Show these numbers, newest first. */
  set(numbers: readonly number[]): void;
  /** Turn the picture to a player who stands at that side of the table (null:
   *  to the near rail). */
  turnTo(toward: FeltPoint | null): void;
}

/** The slice of the furniture's build context the screen needs. */
interface CrtBuildCtx {
  m: (color: number, rough?: number, metal?: number) => THREE.MeshStandardMaterial;
  place: (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry?: number) => THREE.Mesh;
}

/** Set the screen into the table top over `at` (the bezel's outline), the
 *  felt's surface at height `y`. */
export function buildNumberCrt(ctx: CrtBuildCtx, at: FeltRect, y: number): NumberCrt {
  const w = at.x1 - at.x0;
  const d = at.z1 - at.z0;
  const cx = (at.x0 + at.x1) / 2;
  const cz = (at.z0 + at.z1) / 2;
  // The bezel, in four strips, on a thin brass plate that shows as its edge.
  const bezel = ctx.m(0x24272d, 0.5, 0.25);
  const strip = (sx: number, sz: number, x: number, z: number) =>
    ctx.place(new THREE.BoxGeometry(sx, BEZEL_H, sz), bezel, x, y + BEZEL_H / 2, z);
  strip(w, BEZEL, cx, at.z0 + BEZEL / 2);
  strip(w, BEZEL, cx, at.z1 - BEZEL / 2);
  strip(BEZEL, d - BEZEL * 2, at.x0 + BEZEL / 2, cz);
  strip(BEZEL, d - BEZEL * 2, at.x1 - BEZEL / 2, cz);
  ctx.place(new THREE.BoxGeometry(w + 0.006, 0.003, d + 0.006), ctx.m(0xd4a84b, 0.4, 0.55), cx, y + 0.0015, cz);
  ctx.place(new THREE.BoxGeometry(w - BEZEL, 0.004, d - BEZEL), ctx.m(0x050607, 0.95, 0), cx, y + 0.002, cz);

  const cv = document.createElement('canvas');
  cv.width = NUMBER_CRT_W;
  cv.height = NUMBER_CRT_H;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Seen small and at a slant: smoothed down, never skipped over.
  tex.anisotropy = 8;
  const geo = crtFaceGeometry(w - BEZEL * 2, d - BEZEL * 2, BULGE);
  geo.rotateX(-Math.PI / 2);
  // As the plaque lies: its reader's right is the table's −x.
  geo.rotateY(Math.PI);
  const face = ctx.place(geo, crtScreenMaterial(tex, LOOK), cx, y + 0.0035, cz);
  face.onBeforeRender = () => crtTick(performance.now() / 1000);

  let shown: readonly number[] = [];
  let atEnd = false;
  const paint = (): void => {
    const c = cv.getContext('2d');
    if (c) paintNumberCrt(c, shown, atEnd);
    tex.needsUpdate = true;
  };
  paint();
  return {
    set(numbers) {
      if (numbers === shown) return;
      const same = numbers.join() === shown.join();
      shown = numbers;
      if (!same) paint();
    },
    turnTo(toward) {
      // (The tube itself half round, for the far rail and the wheel's end; a
      // quarter is the picture's own.)
      face.rotation.y = toward !== null && (toward.z > 0 || toward.x < 0) ? Math.PI : 0;
      const end = toward !== null && toward.x !== 0;
      if (end === atEnd) return;
      atEnd = end;
      paint();
    },
  };
}
