/**
 * 🧵 What SEW-CAD does (crtSewApp.ts), without its window: a garment whose shape can be chosen, and whose pieces lie on the
 * fabric, to be moved and turned there.
 *
 * As long as AUTO NEST is on it lays the pieces out by itself, whatever the shape. Who moves a piece by hand has taken that
 * over: the pieces stay where they are then, also when the shape changes, and those that can't be cut out there are marked.
 *
 * Pure: no DOM. Pinned by cutEditor.test.ts.
 */

import type { Named } from './crates';
import { READY, type ReadyCut } from './cuts';
import { MAX_CUT_NAME, MOST, TURN, isInside, lyingAt, nest, piecesOf, wrongIn, type Cut, type Lay, type PieceId, type Shape, type Spot, type Trait } from './garment';
import { KNIT_H, KNIT_W, type Pattern, type Seen } from './knit';
import { PATTERNS } from './knitting';

/** Steps that can be taken back. */
const UNDOES = 40;
const A_NAME = 'NEW GARMENT';
const TURNS = 360 / TURN;

/** A roll in the colours that it has, or a pattern that has none yet. */
export type Fabric = Pick<Pattern, 'name'> & Seen;

export interface CutEditor {
  readonly shape: Shape;
  /** Where its pieces lie, with the one that is being moved. */
  readonly lay: Cut['lay'];
  /** The piece in hand, or null for none. */
  readonly piece: PieceId | null;
  /** AUTO NEST is on. */
  readonly auto: boolean;
  /** All its pieces fit on one roll as AUTO NEST would lay them; null while it is off. */
  readonly fits: boolean | null;
  /** What can't be cut out as it lies. */
  readonly wrong: ReadonlySet<PieceId>;
  readonly name: string;
  readonly changed: boolean;
  readonly canUndo: boolean;
  readonly id: string | null;
  /** The fabric that it is shown on. It isn't kept with the garment, that can be cut out of any. */
  fabric: Fabric;
  /** The pointer goes down on the fabric, and takes the piece there; it moves and lets go. */
  down(at: Spot): void;
  move(at: Spot): void;
  up(): void;
  drop(): boolean;
  undo(): void;
  select(piece: PieceId | null): void;
  /** One more or one less of something. */
  change(trait: Trait, by: 1 | -1): void;
  /** Move the piece in hand by so many stitches, or turn it by so many steps. */
  shift(x: number, y: number): void;
  turn(by: number): void;
  nest(on: boolean): void;
  rename(name: string): void;
  begin(ready: ReadyCut): void;
  open(cut: Pick<Cut, 'name' | 'shape' | 'lay'>, id?: string | null): void;
  cut(by: Named): Cut;
  kept(id: string): void;
}

const held = (at: number, most: number): number => Math.min(most, Math.max(0, at));

export function createCutEditor(): CutEditor {
  type Was = { shape: Shape; lay: Cut['lay']; auto: boolean; name?: string; id?: string | null };
  let shape: Shape = READY.SWEATER;
  let lay: Cut['lay'] = {};
  let [piece, auto, fits, name, changed, id] = [null as PieceId | null, true, null as boolean | null, A_NAME, false, null as string | null];
  let fabric: Fabric = PATTERNS[1];
  let past: Was[] = [];
  /** The piece that is being moved: where it was, and where on it the pointer is. */
  let drag: { at: Lay; from: Spot; moved: boolean } | null = null;
  let wrong: Set<PieceId> | null = null;

  const step = (more: Pick<Was, 'name' | 'id'> = {}): void => {
    past = [...past, { shape, lay, auto, ...more }].slice(-UNDOES);
    changed = true;
  };
  /** Lay the pieces out if that is what is wanted; and have none of them nowhere. */
  const layOut = (): void => {
    const best = auto ? nest(shape) : null;
    fits = auto ? best !== null : null;
    const ids = piecesOf(shape);
    lay = best ?? Object.fromEntries(ids.map((one, i) => [one, lay[one] ?? { x: 8 + 12 * i, y: KNIT_H / 2, turn: 0 }]));
    if (piece && !ids.includes(piece)) piece = null;
    wrong = null;
  };
  const put = (one: PieceId, to: Lay): void => {
    lay = { ...lay, [one]: { x: held(Math.round(to.x), KNIT_W), y: held(Math.round(to.y), KNIT_H), turn: ((to.turn % TURNS) + TURNS) % TURNS } };
    [auto, fits, wrong] = [false, null, null];
  };
  const back = (was: Was): void => {
    ({ shape, lay, auto } = was);
    [fits, wrong, drag] = [auto ? wrongIn({ shape, lay }).size === 0 : null, null, null];
    if (piece && !piecesOf(shape).includes(piece)) piece = null;
  };
  layOut();

  return {
    get shape() { return shape; },
    get lay() { return lay; },
    get piece() { return piece; },
    get auto() { return auto; },
    get fits() { return fits; },
    get wrong() { return (wrong ??= wrongIn({ shape, lay })); },
    get name() { return name; },
    get changed() { return changed; },
    get canUndo() { return past.length > 0; },
    get id() { return id; },
    get fabric() { return fabric; },
    set fabric(to) { fabric = to; },
    down(at) {
      // (The one in hand first, then the ones that are drawn last.)
      const ids = piecesOf(shape).reverse().sort((a, b) => Number(b === piece) - Number(a === piece));
      piece = ids.find((one) => isInside(lyingAt(shape, one, lay[one]!), at)) ?? null;
      drag = piece ? { at: lay[piece]!, from: at, moved: false } : null;
    },
    move([x, y]) {
      if (!drag || !piece) return;
      const to = { ...drag.at, x: drag.at.x + x - drag.from[0], y: drag.at.y + y - drag.from[1] };
      if (!drag.moved && Math.hypot(x - drag.from[0], y - drag.from[1]) < 0.5) return;
      if (!drag.moved) step();
      drag.moved = true;
      put(piece, to);
    },
    up() { drag = null; },
    drop() {
      if (!drag?.moved) return false;
      back(past.pop()!);
      return true;
    },
    undo() {
      const last = past.pop();
      if (!last) return;
      back(last);
      changed = true;
      if (last.name !== undefined) [name, id] = [last.name, last.id ?? null];
    },
    select(to) { piece = to && piecesOf(shape).includes(to) ? to : null; },
    change(trait, by) {
      const to = shape[trait] + by;
      if (to < 0 || to > MOST[trait]) return;
      step();
      shape = { ...shape, [trait]: to };
      layOut();
    },
    shift(x, y) {
      if (!piece) return;
      step();
      put(piece, { ...lay[piece]!, x: lay[piece]!.x + x, y: lay[piece]!.y + y });
    },
    turn(by) {
      if (!piece) return;
      step();
      put(piece, { ...lay[piece]!, turn: lay[piece]!.turn + by });
    },
    nest(on) {
      if (on === auto) return;
      step();
      auto = on;
      if (on) layOut();
      else fits = null;
    },
    rename(to) {
      const next = to.toUpperCase().replace(/\s+/g, ' ').trimStart().slice(0, MAX_CUT_NAME);
      if (next !== name) changed = true;
      name = next;
    },
    begin(ready) {
      step({ name, id });
      [shape, auto, piece, name, id, changed] = [READY[ready], true, null, A_NAME, null, false];
      layOut();
    },
    open(cut, as = null) {
      step({ name, id });
      [shape, lay, auto, fits, piece, wrong, name, id, changed] = [cut.shape, cut.lay, false, null, null, null, cut.name, as, false];
    },
    cut: (by) => ({ name: name.trim() || A_NAME, by, shape, lay }),
    kept(as) { [id, changed] = [as, false]; },
  };
}
