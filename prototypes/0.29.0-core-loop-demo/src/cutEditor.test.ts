/**
 * 🧵 Drawing a garment: its shape, and its pieces on the fabric (cutEditor.ts), and the ones that there are to begin with
 * (cuts.ts).
 */
import { beforeEach, expect, it } from 'vitest';
import { createCutEditor, type CutEditor } from './cutEditor';
import { READY, READY_NAMES, isReady, readyCuts } from './cuts';
import { asCut, piecesOf, wrongIn, yieldOf } from './garment';

const ROBIN = { key: 'robin', name: 'Robin' };
let edit: CutEditor;
beforeEach(() => { edit = createCutEditor(); });

it('all that there is to begin with can be cut out of one roll', () => {
  for (const cut of readyCuts()) {
    expect([cut.name, [...wrongIn(cut)], asCut(cut), isReady(cut)]).toEqual([cut.name, [], cut, true]);
    expect(yieldOf(cut)).toBeGreaterThan(0.25);
  }
  expect(readyCuts().map(({ name }) => name)).toEqual(READY_NAMES);
});

it('begins with a sweater that is laid out, and nothing to keep', () => {
  expect([edit.shape, edit.auto, edit.fits, edit.wrong.size, edit.changed, edit.canUndo, edit.piece]).toEqual([READY.SWEATER, true, true, 0, false, false, null]);
});

it('AUTO NEST lays it out whatever its shape, and says so where that is too much for a roll', () => {
  edit.change('collar', 1);
  expect([edit.shape.collar, edit.lay.collar, edit.fits, edit.wrong.size]).toEqual([1, expect.anything(), true, 0]);
  for (let i = 0; i < 12; i++) for (const trait of ['length', 'hem'] as const) edit.change(trait, 1);
  // (It can't be longer than that.)
  expect([edit.shape.length, edit.shape.hem, edit.fits, edit.wrong.size > 0]).toEqual([10, 6, false, true]);
  edit.undo();
  edit.undo();
  expect(edit.shape.length + edit.shape.hem).toBe(14);
});

it('a piece that is moved by hand stays there, a move is one step, and Esc leaves it', () => {
  const [was, from] = [edit.lay, edit.lay.front!];
  edit.down([from.x, from.y]);
  expect([edit.piece, edit.changed]).toEqual(['front', false]);
  edit.move([from.x + 0.2, from.y]);
  expect(edit.auto).toBe(true);
  edit.move([from.x - 3, from.y + 1]);
  edit.move([from.x - 9.6, from.y + 2]);
  expect([edit.lay.front, edit.auto]).toEqual([{ ...from, x: from.x - 10, y: from.y + 2 }, false]);
  expect([edit.drop(), edit.lay, edit.auto, edit.canUndo, edit.drop()]).toEqual([true, was, true, false, false]);

  edit.down([from.x, from.y]);
  edit.move([-90, from.y]);
  edit.up();
  // (Its middle is on the fabric, always.)
  expect([edit.lay.front!.x, [...edit.wrong].includes('front')]).toEqual([0, true]);
  edit.change('neck', 1);
  expect(edit.lay.front!.x).toBe(0);
  edit.nest(true);
  expect([edit.wrong.size, edit.auto]).toEqual([0, true]);
  edit.undo();
  edit.undo();
  edit.undo();
  expect([edit.lay, edit.auto, edit.fits, edit.canUndo]).toEqual([was, true, true, false]);
});

it('takes the piece that lies there, or none, and turns and shifts only that', () => {
  edit.down([63.5, 47.5]);
  edit.up();
  expect(edit.piece).toBeNull();
  const before = edit.lay;
  edit.turn(1);
  edit.shift(1, 0);
  expect([edit.lay, edit.canUndo]).toEqual([before, false]);
  edit.select('left');
  edit.turn(-1);
  edit.shift(1, 0);
  expect(edit.lay).toEqual({ ...before, left: { x: before.left!.x + 1, y: before.left!.y, turn: (before.left!.turn + 71) % 72 } });
  // Without sleeves there is none in hand, and with them again they are somewhere.
  for (let i = 0; i < 6; i++) edit.change('sleeve', -1);
  expect([edit.piece, piecesOf(edit.shape)]).toEqual([null, ['front', 'back']]);
  edit.select('left');
  expect(edit.piece).toBeNull();
  edit.change('sleeve', 1);
  expect(asCut(edit.cut(ROBIN))).toEqual(edit.cut(ROBIN));
});

it('is kept with a name and whose it is, and taken up again as it lies', () => {
  edit.begin('VEST');
  edit.rename(' my  vest ');
  edit.select('back');
  edit.turn(3);
  const cut = edit.cut(ROBIN);
  expect([cut.name, cut.by, asCut(cut)]).toEqual(['MY VEST', ROBIN, cut]);
  edit.kept('one');
  expect([edit.id, edit.changed]).toEqual(['one', false]);
  edit.begin('DRESS');
  expect([edit.id, edit.name, edit.shape, edit.changed]).toEqual([null, 'NEW GARMENT', READY.DRESS, false]);
  edit.open(cut, 'one');
  expect([edit.id, edit.name, edit.lay, edit.auto]).toEqual(['one', 'MY VEST', cut.lay, false]);
  edit.undo();
  expect([edit.id, edit.name, edit.shape]).toEqual([null, 'NEW GARMENT', READY.DRESS]);
  edit.rename('');
  expect(edit.cut(ROBIN).name).toBe('NEW GARMENT');
});
