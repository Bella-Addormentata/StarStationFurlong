/**
 * 🧶 What KNIT-CAD does (crtKnitApp.ts), without its window: a knit under the pencil, with the tools of the owner's
 * picture of it: PENCIL, LINE, FILL, MIRROR, REPEAT and ERASE.
 *
 * What a press leaves behind is one step, which UNDO takes back: a whole stroke of the pencil too.
 *
 * Pure: no DOM. Pinned by knitEditor.test.ts.
 */

import type { Named } from './crates';
import {
  MAX_KNIT_NAME, PURL, REPEATS, blank, drawn, lineOf, mirrored, packStitches, patchOf, repeated, startWith, unpackStitches,
  type DyeId, type Knit, type Start, type Stitches, type YarnNo,
} from './knit';

export type Tool = 'pencil' | 'line' | 'fill' | 'erase';
export const TOOLS: readonly Tool[] = ['pencil', 'line', 'fill', 'erase'];
export type Spot = readonly [x: number, y: number];

/** Steps that can be taken back. */
const UNDOES = 40;

export interface KnitEditor {
  /** What is on the screen now, with the line or the stroke that is still being drawn. */
  readonly stitches: Stitches;
  readonly tool: Tool;
  readonly yarn: YarnNo;
  readonly purl: boolean;
  readonly mirror: boolean;
  readonly yarns: Knit['yarns'];
  readonly name: string;
  /** Something is on it that was not kept yet. */
  readonly changed: boolean;
  readonly canUndo: boolean;
  /** Which of the kept knits it is, or null for one that never was kept (knitsHere.ts). */
  readonly id: string | null;
  /** The pointer goes down on a stitch, moves to another, and lets go. */
  down(at: Spot): void;
  move(at: Spot): void;
  up(): void;
  /** Leave what is being drawn, and put back what was there. */
  drop(): boolean;
  undo(): void;
  pick(what: { tool?: Tool; yarn?: YarnNo; purl?: boolean; mirror?: boolean }): void;
  /** The yarn in hand is of this colour from now on, wherever it is in the knit. */
  dye(id: DyeId): void;
  rename(name: string): void;
  repeat(size: (typeof REPEATS)[number]): void;
  begin(start: Start): void;
  /** Take up one that was kept. */
  open(knit: Pick<Knit, 'name' | 'yarns' | 'stitches'>, id?: string | null): void;
  /** What there is, as `by`'s. */
  knit(by: Named): Knit;
  /** It is kept as this one now. */
  kept(id: string): void;
}

const YARNS_AT_FIRST: Knit['yarns'] = ['white', 'rust', 'green', 'black'];
const A_NAME = 'NEW KNIT';

export function createKnitEditor(): KnitEditor {
  let [all, tool, yarn, purl, mirror, yarns, name, changed] = [startWith('FAIR ISLE'), 'pencil' as Tool, 1 as YarnNo, false, false, YARNS_AT_FIRST, A_NAME, false];
  let id: string | null = null;
  /** What there was before each step, and before another was taken up also which one it was. */
  let past: Array<{ all: Stitches; yarns: Knit['yarns']; was?: { name: string; id: string | null } }> = [];
  /** What is being drawn: where it began, where it is now, and all there was before. */
  let stroke: { from: Spot; last: Spot; before: Stitches } | null = null;

  const step = (before = all, was?: { name: string; id: string | null }): void => {
    past = [...past, { all: before, yarns, was }].slice(-UNDOES);
    changed = true;
  };
  const inHand = (): number => (tool === 'erase' ? 0 : yarn | (purl ? PURL : 0));
  const put = (on: Stitches, spots: ReadonlyArray<Spot>): Stitches => drawn(on, mirror ? mirrored(spots) : spots, inHand());
  /** Something else in the place of what there was. */
  const fresh = (stitches: Stitches, was?: { name: string; id: string | null }): void => {
    stroke = null;
    step(all, was);
    all = stitches;
  };

  return {
    get stitches() { return all; },
    get tool() { return tool; },
    get yarn() { return yarn; },
    get purl() { return purl; },
    get mirror() { return mirror; },
    get yarns() { return yarns; },
    get name() { return name; },
    get changed() { return changed; },
    get canUndo() { return past.length > 0; },
    get id() { return id; },
    down(at) {
      const before = all;
      if (tool === 'fill') {
        const filled = put(all, patchOf(all, at[0], at[1]));
        step();
        all = filled;
        return;
      }
      stroke = { from: at, last: at, before };
      all = put(all, [at]);
    },
    move(at) {
      if (!stroke) return;
      all = tool === 'line' ? put(stroke.before, lineOf(stroke.from, at)) : put(all, lineOf(stroke.last, at));
      stroke.last = at;
    },
    up() {
      if (!stroke) return;
      if (stroke.before.some((stitch, i) => stitch !== all[i])) step(stroke.before);
      stroke = null;
    },
    drop() {
      if (!stroke) return false;
      all = stroke.before;
      stroke = null;
      return true;
    },
    undo() {
      const last = past.pop();
      if (!last) return;
      stroke = null;
      [all, yarns, changed] = [last.all, last.yarns, true];
      if (last.was) ({ name, id } = last.was);
    },
    pick(what) {
      tool = what.tool ?? tool;
      yarn = what.yarn ?? yarn;
      purl = what.purl ?? purl;
      mirror = what.mirror ?? mirror;
      // (Who takes a yarn wants to draw with it.)
      if (what.yarn !== undefined && tool === 'erase') tool = 'pencil';
    },
    dye(id) {
      if (yarns[yarn] === id) return;
      step();
      yarns = yarns.map((was, i) => (i === yarn ? id : was)) as unknown as Knit['yarns'];
    },
    rename(to) {
      const next = to.toUpperCase().replace(/\s+/g, ' ').trimStart().slice(0, MAX_KNIT_NAME);
      if (next !== name) changed = true;
      name = next;
    },
    repeat(size) { fresh(repeated(all, size)); },
    begin(start) {
      fresh(startWith(start), { name, id });
      [yarns, name, id, changed] = [YARNS_AT_FIRST, A_NAME, null, false];
    },
    open(knit, as = null) {
      fresh(unpackStitches(knit.stitches) ?? blank(), { name, id });
      [yarns, name, id, changed] = [knit.yarns, knit.name, as, false];
    },
    knit: (by) => ({ name: name.trim() || A_NAME, by, yarns, stitches: packStitches(stroke?.before ?? all) }),
    kept(as) { [id, changed] = [as, false]; },
  };
}
