/**
 * 👩‍🚀 The three layers of a space suit that are sewn (suit.ts), as pieces of fabric that are laid flat: a front and a back, two
 * sleeves and two legs each. Dorkmo, 2026-12-31: "I believe space suits are often multiple layers, an under suit and the outer
 * suit." On a real one, too, the innermost cools whoever is in it, the next holds the air in, and the outermost keeps off the
 * heat, the cold and the dust.
 *
 * They are garments like any other to the SEWING BENCH (garment.ts), only that nobody draws their shape: it is what goes around a
 * fox from its neck to its boots.
 *
 * Lengths are in stitches of the fabric. Pure. Pinned by suitCut.test.ts.
 */

export const SUIT_LAYERS = ['cooling', 'pressure', 'outer'] as const;
export type SuitLayer = (typeof SUIT_LAYERS)[number];
export const isSuitLayer = (value: unknown): value is SuitLayer => SUIT_LAYERS.some((one) => one === value);

export const SUIT_PIECES = ['front', 'back', 'left', 'right', 'leftLeg', 'rightLeg'] as const;
export type SuitPiece = (typeof SUIT_PIECES)[number];

type Point = readonly [s: number, t: number];
/** Which part of an edge it is, and where that is, k from 0 to 1 along it (garment.ts EdgePart). */
type Part = readonly ['neck' | 'side' | 'hem', steps: number, at: (k: number) => Point];

/** The right half of each piece, from its top down. */
const BODY: readonly Point[] = [[4.6, 0.4], [10.4, 2.1], [9, 4], [8.8, 5.6], [12.2, 7.8], [11.4, 12], [12.8, 17]];
const SLEEVE: readonly Point[] = [[0, 0], [4.8, 0.7], [9, 3], [11, 5.2], [9.4, 9], [7.8, 13]];
const LEG: readonly Point[] = [[11, 0.5], [12, 3.6], [10.4, 7], [9, 10.6], [7.6, 15]];
/** How low the neck is cut, at the front and at the back. */
const NECK = { front: 2.6, back: 0.9 } as const;
const dipOf = (piece: SuitPiece): number => (piece === 'front' ? NECK.front : piece === 'back' ? NECK.back : piece === 'leftLeg' || piece === 'rightLeg' ? -0.5 : 0);
/** What goes under another layer is a little smaller. */
const SMALLER: Readonly<Record<SuitLayer, number>> = { cooling: 0.92, pressure: 0.96, outer: 1 };

/** Where so much of a line is, through points that it turns gently at. */
function along(line: readonly Point[], k: number): Point {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const at = Math.min(1, Math.max(0, k)) * far.at(-1)!;
  const i = Math.max(1, far.findIndex((one) => one >= at - 1e-9));
  const t = (at - far[i - 1]) / Math.max(1e-9, far[i] - far[i - 1]);
  const [a, b, c, d] = [line[Math.max(0, i - 2)], line[i - 1], line[i], line[Math.min(line.length - 1, i + 1)]];
  const smooth = (n: 0 | 1): number => {
    const [v0, v1] = [(c[n] - a[n]) / 2, (d[n] - b[n]) / 2];
    return (2 * b[n] - 2 * c[n] + v0 + v1) * t ** 3 + (-3 * b[n] + 3 * c[n] - 2 * v0 - v1) * t ** 2 + v0 * t + b[n];
  };
  return [smooth(0), smooth(1)];
}
const halfOf = (piece: SuitPiece): readonly Point[] => (piece === 'front' || piece === 'back' ? BODY : piece === 'left' || piece === 'right' ? SLEEVE : LEG);

/** The edge of a piece, around it once from the left end of its neck: the parts of it, one after the other. */
export function suitEdge(layer: SuitLayer, piece: SuitPiece): Part[] {
  const small = SMALLER[layer];
  const half = halfOf(piece);
  const [top, end] = [half[0], half[half.length - 1]];
  const scaled = (at: (k: number) => Point) => (k: number): Point => { const [s, t] = at(k); return [s * small, t * small]; };
  const right: Part = ['side', 28, scaled((k) => along(half, k))];
  const left: Part = ['side', 28, scaled((k) => { const [s, t] = along(half, 1 - k); return [-s, t]; })];
  const hem: Part = ['hem', 12, scaled((k) => [end[0] * (1 - 2 * k), end[1] - (halfOf(piece) === BODY ? 0.9 * Math.sin(Math.PI * k) : 0)])];
  if (half === SLEEVE) return [right, hem, left];
  const dip = dipOf(piece);
  return [['neck', 16, scaled((k) => [top[0] * (2 * k - 1), top[1] + dip * Math.sqrt(1 - (2 * k - 1) ** 2)])], right, hem, left];
}

/** How far to either side a piece goes at each height, `v` from 0 to 1 of how long it is, and how low its top is so far to that side,
 *  `u` from −1 to 1: what is knitted there is around the fox at that height. */
export function suitHalf(layer: SuitLayer, piece: SuitPiece): { long: number; wide: (v: number) => number; top: (u: number) => number } {
  const [half, small] = [halfOf(piece), SMALLER[layer]];
  const long = half[half.length - 1][1];
  const line = Array.from({ length: 65 }, (_, i) => along(half, i / 64));
  const dip = dipOf(piece);
  return {
    long: long * small,
    wide(v) {
      const i = line.findIndex(([, t]) => t >= v * long - 1e-9);
      return (i < 0 ? line[64] : line[i])[0] * small;
    },
    top: (u) => (half[0][1] + dip * Math.sqrt(Math.max(0, 1 - u * u))) * small,
  };
}
