/**
 * 📐 What the blueprint of a room looks like (blueprints.ts): white lines on blue paper, or the ink of a screen on its paper. The room from above, with a dot
 * for each metre, and the floor under each piece of furniture.
 *
 * Pinned by blueprints.test.ts.
 */

import { boxAround, countOf, piecesOn, sizeWords, type Blueprint, type PlanBox } from './blueprints';
import { PIXEL_LINE, type PixelSurface } from './pixelFont';
import { SHEET, heightOf, penOn, setIn, type Colours } from './sheetKit';

/** Nobody picks an ink for it. */
export const PLAN_COLOURS: Colours = { paper: '#1f4f8f', ink: '#e6f0ff' };

const EDGE = 12;
const INSIDE = SHEET.w - 2 * EDGE;
/** From its title down to what is under the drawing. */
const [TOP, FOOT] = [50, SHEET.h - EDGE - 2 * PIXEL_LINE - 8];
const WALL = 3;

/** So many pixels a metre takes, and where the room begins. */
export function planScale([halfX, halfZ]: Blueprint['half']): { by: number; x: number; y: number } {
  const by = Math.min((INSIDE - 2 * WALL) / (2 * halfX), (FOOT - TOP - 2 * WALL) / (2 * halfZ));
  return { by, x: Math.round((SHEET.w - 2 * halfX * by) / 2), y: Math.round(TOP + (FOOT - TOP - 2 * halfZ * by) / 2) };
}

export function paintPlan(c2d: PixelSurface, plan: Blueprint, { paper, ink }: Colours = PLAN_COLOURS): void {
  const pen = penOn(c2d);
  const [halfX, halfZ] = plan.half;
  const { by, x, y } = planScale(plan.half);
  const [wide, high] = [Math.round(2 * halfX * by), Math.round(2 * halfZ * by)];
  /** The edge of a box, so thick, inside it. */
  const frame = (x0: number, y0: number, w: number, h: number, thick: number): void => {
    pen.fill(ink, x0, y0, w, thick);
    pen.fill(ink, x0, y0 + h - thick, w, thick);
    pen.fill(ink, x0, y0, thick, h);
    pen.fill(ink, x0 + w - thick, y0, thick, h);
  };
  pen.fill(paper, 0, 0, SHEET.w, SHEET.h);
  frame(4, 4, SHEET.w - 8, SHEET.h - 8, 1);
  const title = setIn(plan.title, INSIDE, TOP - EDGE - 6, 3);
  pen.set(title, ink, EDGE, EDGE + Math.floor((TOP - EDGE - 6 - heightOf(title)) / 2), INSIDE);
  // The floor, a dot at each metre, and its walls around that.
  for (let i = 1; i < 2 * halfX; i++) for (let j = 1; j < 2 * halfZ; j++) pen.fill(ink, Math.round(x + i * by), Math.round(y + j * by), 1, 1);
  frame(x - WALL, y - WALL, wide + 2 * WALL, high + 2 * WALL, WALL);
  const clip = (at: number, most: number): number => Math.max(0, Math.min(most, Math.round(at)));
  // (The largest first: what stands on the sand by the sea is within the box around all of that.)
  const areaOf = (box: PlanBox | null): number => (box ? (box.x1 - box.x0) * (box.z1 - box.z0) : 0);
  for (const { piece, box } of piecesOn(plan).map((one) => ({ piece: one, box: boxAround(one) })).sort((a, b) => areaOf(b.box) - areaOf(a.box))) {
    if (!box) {
      // A lamp or a tree, that nobody bumps into.
      const [cx, cy] = [x + clip((piece.x + halfX) * by, wide), y + clip((piece.z + halfZ) * by, high)];
      pen.fill(ink, cx - 2, cy, 5, 1);
      pen.fill(ink, cx, cy - 2, 1, 5);
      continue;
    }
    const [x0, y0, x1, y1] = [clip((box.x0 + halfX) * by, wide), clip((box.z0 + halfZ) * by, high), clip((box.x1 + halfX) * by, wide), clip((box.z1 + halfZ) * by, high)];
    const [w, h] = [Math.max(2, x1 - x0), Math.max(2, y1 - y0)];
    // (What is on a wall is a thick line.)
    if (Math.min(w, h) < 5) pen.fill(ink, x + x0, y + y0, w, h);
    else {
      pen.fill(paper, x + x0, y + y0, w, h);
      frame(x + x0, y + y0, w, h, 1);
    }
  }
  const many = countOf(plan);
  pen.line(`${sizeWords(plan.half)}, ${many} ${many === 1 ? 'piece' : 'pieces'}`.toUpperCase(), ink, EDGE, FOOT + 8, INSIDE);
  pen.line(`BY ${plan.by.name.toUpperCase()}`, ink, EDGE, FOOT + 8 + PIXEL_LINE, INSIDE);
}
