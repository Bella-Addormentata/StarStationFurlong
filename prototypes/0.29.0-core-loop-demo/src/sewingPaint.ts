/**
 * ✂️ What lies on the top of a SEWING BENCH, or in a FABRIC CUTTER, drawn from above (sewingBuild.ts and cutterBuild.ts put it there): a mat with a grid, the fabric on
 * that with a chalk line around each piece, or the piece whose seam is next, with the holes that the needle goes through.
 */

import { COLLAR_LONG, PIECE_NAMES, TURN, lyingAt, onFabric, outlineOf, piecesOf, type PieceId, type Shape, type Spot } from './garment';
import { offAt } from './garmentShape';
import { KNIT_H, KNIT_W, lookOf, unpackStitches, type Seen } from './knit';
import { looksOf, paintFabric } from './knitPaint';
import { cutBy, lineTo, nextOf, seamsOf, type Seam } from './sewing';
import type { OnBench } from './sewingDoc';

/** The mat, in stitches: the fabric lies in the middle of it. */
export const MAT = { w: KNIT_W + 8, h: KNIT_H + 6 } as const;
/** A stitch is so many pixels. */
export const PX = 12;

/** What the player's own hand does just now, before it is written down. */
export type Live = { cut: { path: readonly Spot[]; at: Spot | null } } | { through: number; to: Spot | null } | null;

/** The fabric of a knit, as a picture. */
let last: { of: string; canvas: HTMLCanvasElement } | null = null;
function fabricOf(knit: Seen): HTMLCanvasElement | null {
  const [of, all] = [lookOf(knit), unpackStitches(knit.stitches)];
  if (last?.of === of) return last.canvas;
  if (!all) return null;
  last = { of, canvas: document.createElement('canvas') };
  paintFabric(last.canvas, all, looksOf(knit));
  return last.canvas;
}

/** The line around a piece, as it was cut: so far off its outline at each spot. */
function asCutOut(outline: readonly Spot[], edge: readonly number[] | undefined): Spot[] {
  if (!edge) return [...outline];
  const far = [0];
  outline.forEach(([x, y], i) => { const [a, b] = outline[(i + 1) % outline.length]; far.push(far[i] + Math.hypot(a - x, b - y)); });
  const [mx, my] = outline.reduce(([a, b], [x, y]) => [a + x / outline.length, b + y / outline.length], [0, 0]);
  return outline.map(([x, y], i) => {
    const [[ax, ay], [bx, by]] = [outline[(i + outline.length - 1) % outline.length], outline[(i + 1) % outline.length]];
    const long = Math.hypot(bx - ax, by - ay) || 1;
    let [nx, ny] = [(by - ay) / long, -(bx - ax) / long];
    if (nx * (x - mx) + ny * (y - my) < 0) [nx, ny] = [-nx, -ny];
    const off = offAt(edge, far[i] / far.at(-1)!);
    return [x + nx * off, y + ny * off];
  });
}

/** ⚙️ The bed of a FABRIC CUTTER, with what that is at `now`. */
export function paintCutter(ctx: CanvasRenderingContext2D, on: OnBench | null, now: number): void {
  const by = on && cutBy(on.sewing, on.stage, now);
  paintMat(ctx, '#39414f');
  const fabric = by && fabricOf(on.sewing.knit);
  if (!fabric) return;
  const path = by.now ? lineTo(lyingAt(on.sewing.cut.shape, by.now, on.sewing.cut.lay[by.now]!), by.around) : [];
  paintCutting(ctx, { ...on, stage: { ...on.stage, cut: [...on.stage.cut, ...by.done] } }, fabric, by.now, { path, at: null });
}

export function paintBench(ctx: CanvasRenderingContext2D, on: OnBench | null, live: Live): void {
  paintMat(ctx, '#23483f');
  // (What a machine cuts lies on that.)
  const next = on && !on.stage.cutter && nextOf(on.sewing, on.stage);
  const fabric = on && fabricOf(on.sewing.knit);
  if (!on || !next || !fabric) return;
  // (👩‍🚀 With all its pieces cut out, something is laid into a space suit.)
  if ('cut' in next || 'line' in next) paintCutting(ctx, on, fabric, 'cut' in next ? next.cut : null, live && 'cut' in live ? live.cut : null);
  else paintSeam(ctx, on, fabric, next.sew, live && 'through' in live ? live : { through: 0, to: null });
}

function paintMat(ctx: CanvasRenderingContext2D, color: string): void {
  ctx.setTransform(PX, 0, 0, PX, 0, 0);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, MAT.w, MAT.h);
  ctx.translate((MAT.w - KNIT_W) / 2, (MAT.h - KNIT_H) / 2);
  ctx.fillStyle = 'rgba(214,236,224,0.16)';
  for (let x = 0; x <= KNIT_W; x += 4) ctx.fillRect(x - 0.05, -2, x % 16 === 0 ? 0.16 : 0.07, KNIT_H + 4);
  for (let y = 0; y <= KNIT_H; y += 4) ctx.fillRect(-3, y - 0.05, KNIT_W + 6, y % 16 === 0 ? 0.16 : 0.07);
}

const trace = (ctx: CanvasRenderingContext2D, spots: readonly Spot[], close = true): void => {
  ctx.beginPath();
  for (const [x, y] of spots) ctx.lineTo(x, y);
  if (close) ctx.closePath();
};
const line = (ctx: CanvasRenderingContext2D, wide: number, color: string, dash: number[] = []): void => {
  ctx.lineWidth = wide;
  ctx.strokeStyle = color;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
};
const dot = (ctx: CanvasRenderingContext2D, [x, y]: Spot, r: number, color: string): void => {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
};

function name(ctx: CanvasRenderingContext2D, id: PieceId, [x, y]: Spot, faint: boolean): void {
  ctx.font = '700 1.7px "SF Mono", Monaco, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const wide = ctx.measureText(PIECE_NAMES[id]).width + 1.2;
  ctx.fillStyle = `rgba(10,14,24,${faint ? 0.5 : 0.8})`;
  ctx.fillRect(x - wide / 2, y - 1.2, wide, 2.4);
  ctx.fillStyle = faint ? 'rgba(255,255,255,0.7)' : '#ffffff';
  ctx.fillText(PIECE_NAMES[id], x, y + 0.1);
}

function paintCutting(ctx: CanvasRenderingContext2D, { sewing: { cut: { shape, lay } }, stage }: OnBench, fabric: HTMLCanvasElement, now: PieceId | null, cut: { path: readonly Spot[]; at: Spot | null } | null): void {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0.4, 0.4, KNIT_W, KNIT_H);
  ctx.drawImage(fabric, 0, 0, KNIT_W, KNIT_H);
  for (const id of piecesOf(shape)) {
    const at = lay[id]!;
    const middle: Spot = id === 'collar' ? onFabric(at, [0, outlineOf(shape, id).size.h / 2 - COLLAR_LONG / 2]) : [at.x, at.y];
    if (stage.cut.includes(id)) {
      // Out of it already: a gap is around it.
      trace(ctx, asCutOut(lyingAt(shape, id, at), stage.edges[id]));
      ctx.fillStyle = 'rgba(10,20,18,0.28)';
      ctx.fill();
      line(ctx, 0.5, '#0c1815');
      continue;
    }
    // Chalk, to be seen on any fabric.
    trace(ctx, lyingAt(shape, id, at));
    line(ctx, id === now ? 0.62 : 0.4, `rgba(8,14,24,${id === now ? 0.75 : 0.35})`);
    line(ctx, id === now ? 0.32 : 0.18, id === now ? '#ffffff' : 'rgba(255,255,255,0.65)', id === now ? [] : [1, 0.8]);
    name(ctx, id, middle, id !== now);
  }
  if (cut && cut.path.length > 1) {
    trace(ctx, cut.path, false);
    line(ctx, 0.62, '#0c1815');
  }
  if (!cut?.at) return;
  dot(ctx, cut.at, 0.95, 'rgba(255,196,64,0.95)');
  dot(ctx, cut.at, 0.5, '#7a4a00');
}

function paintSeam(ctx: CanvasRenderingContext2D, { sewing: { cut: { shape, lay } }, stage }: OnBench, fabric: HTMLCanvasElement, seam: Seam, { through, to }: { through: number; to: Spot | null }): void {
  ctx.save();
  ctx.translate(KNIT_W / 2, KNIT_H / 2);
  /** A piece the right way up, with what is knitted on it; `under`: another lies on it. */
  const piece = (id: PieceId, under = false): void => {
    const { x, y, turn } = lay[id]!;
    ctx.save();
    if (seam.folded) {
      ctx.beginPath();
      ctx.rect(0, -KNIT_W, KNIT_W, 2 * KNIT_W);
      ctx.clip();
    }
    const edge = asCutOut(outlineOf(shape, id).spots, stage.edges[id]);
    trace(ctx, edge.map(([s, t]): Spot => [s + 0.4, t + 0.5]));
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    trace(ctx, edge);
    ctx.save();
    ctx.clip();
    ctx.rotate((-turn * TURN * Math.PI) / 180);
    ctx.drawImage(fabric, -x, -y, KNIT_W, KNIT_H);
    ctx.restore();
    if (under) {
      ctx.fillStyle = 'rgba(8,14,24,0.45)';
      ctx.fill();
    }
    line(ctx, 0.25, 'rgba(8,14,24,0.7)');
    ctx.restore();
  };
  if (seam.piece === 'front') piece('back', true);
  piece(seam.piece);
  if (seam.folded) {
    const { h } = outlineOf(shape, seam.piece).size;
    trace(ctx, [[0.1, -h / 2 + 0.4], [0.1, h / 2 - 0.2]], false);
    line(ctx, 0.35, 'rgba(8,14,24,0.6)');
  }
  // What is sewn of this garment here already.
  const done = seam.piece === 'front' && stage.sewn > 0 ? sewnHere(shape, stage.sewn) : [];
  for (const holes of done) thread(ctx, holes);
  thread(ctx, [...seam.holes.slice(0, through), ...(to && through > 0 ? [to] : [])]);
  seam.holes.forEach((hole, i) => {
    if (i < through) return;
    dot(ctx, hole, i === through ? 0.95 : 0.42, i === through ? 'rgba(255,196,64,0.95)' : 'rgba(255,255,255,0.9)');
    dot(ctx, hole, i === through ? 0.42 : 0.24, '#141a26');
  });
  ctx.restore();
}
/** The holes of the seams on the same piece that are done. */
const sewnHere = (shape: Shape, sewn: number): Spot[][] => seamsOf(shape).slice(0, sewn).filter(({ piece }) => piece === 'front').map(({ holes }) => holes);

function thread(ctx: CanvasRenderingContext2D, holes: readonly Spot[]): void {
  if (holes.length === 0) return;
  trace(ctx, holes, false);
  line(ctx, 0.5, 'rgba(8,14,24,0.8)');
  line(ctx, 0.26, '#ffe9b0');
}

/** What there is to see of it, in short: it is painted again when that changes. */
export const looksLike = (on: OnBench | null): string =>
  (on ? `${on.sewing.at} ${on.sewing.roll} ${on.stage.cut.join()} ${on.stage.lined ? 'lined' : ''} ${on.stage.sewn} ${on.stage.cutter?.id ?? ''}` : '');
