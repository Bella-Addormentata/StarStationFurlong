/**
 * 🧶 Drawing a knit: the tools, one step at a time (knitEditor.ts).
 */
import { beforeEach, expect, it } from 'vitest';
import { KNIT_W, PURL, asKnit, at, packStitches, startWith } from './knit';
import { createKnitEditor, type KnitEditor, type Spot } from './knitEditor';

const ROBIN = { key: 'robin', name: 'Robin' };
let edit: KnitEditor;
beforeEach(() => {
  edit = createKnitEditor();
  edit.begin('BLANK');
});
const press = (...spots: Spot[]): void => {
  edit.down(spots[0]);
  for (const spot of spots.slice(1)) edit.move(spot);
  edit.up();
};
/** What is not the first yarn, as x, y and what it is. */
const marks = (): Array<[number, number, number]> => [...edit.stitches].flatMap((stitch, i) => (stitch > 0 ? [[i % KNIT_W, Math.floor(i / KNIT_W), stitch] as [number, number, number]] : []));

it('begins with a pattern to play with, and nothing to keep', () => {
  const fresh = createKnitEditor();
  expect([fresh.stitches, fresh.changed, fresh.canUndo, fresh.tool]).toEqual([startWith('FAIR ISLE'), false, false, 'pencil']);
});

it('the pencil leaves no gaps, and a stroke of it is one step', () => {
  press([1, 1], [3, 1], [3, 3]);
  expect(marks()).toEqual([[1, 1, 1], [2, 1, 1], [3, 1, 1], [3, 2, 1], [3, 3, 1]]);
  expect([edit.changed, edit.canUndo]).toEqual([true, true]);
  edit.undo();
  expect(marks()).toEqual([]);
});

it('a line follows the pointer until that lets go, and can be left', () => {
  edit.pick({ tool: 'line', yarn: 2, purl: true });
  edit.down([5, 5]);
  edit.move([5, 9]);
  edit.move([7, 5]);
  expect(marks()).toEqual([[5, 5, PURL | 2], [6, 5, PURL | 2], [7, 5, PURL | 2]]);
  // (What is kept meanwhile is what was there before.)
  expect(asKnit(edit.knit(ROBIN))?.stitches).toMatch(/^A+$/);
  expect([edit.drop(), marks(), edit.drop()]).toEqual([true, [], false]);
});

it('a fill and the eraser, on both sides with the mirror', () => {
  edit.pick({ mirror: true });
  press([10, 0], [10, 47]);
  edit.pick({ tool: 'fill', yarn: 3 });
  press([0, 0]);
  const row = (y: number): number[] => [0, 9, 10, 11, 52, 53, 54, 63].map((x) => edit.stitches[at(x, y)]);
  expect(row(20)).toEqual([3, 3, 1, 0, 0, 1, 3, 3]);
  edit.pick({ tool: 'erase' });
  press([0, 20]);
  expect(row(20)).toEqual([0, 3, 1, 0, 0, 1, 3, 0]);
  // Whoever takes a yarn draws again.
  edit.pick({ yarn: 2 });
  expect(edit.tool).toBe('pencil');
});

it('nothing drawn is no step', () => {
  edit.begin('BLANK');
  const before = edit.changed;
  edit.pick({ tool: 'erase' });
  press([4, 4], [9, 9]);
  expect([before, edit.changed]).toEqual([false, false]);
  edit.up();
  edit.move([3, 3]);
  expect(marks()).toEqual([]);
});

it('a yarn is dyed wherever it is, and that can be undone too', () => {
  edit.pick({ yarn: 1 });
  edit.dye('blue');
  expect(edit.yarns).toEqual(['white', 'blue', 'green', 'black']);
  edit.undo();
  expect(edit.yarns).toEqual(['white', 'rust', 'green', 'black']);
});

it('is kept with a name and whose it is, and taken up again', () => {
  edit.rename('  my   first knit of all of them');
  press([2, 2]);
  edit.repeat(8);
  const knit = edit.knit(ROBIN);
  expect(asKnit(knit)).toEqual(knit);
  expect([edit.name, knit.name]).toEqual(['MY FIRST KNIT OF ALL OF ', 'MY FIRST KNIT OF ALL OF']);
  edit.kept('one');
  expect(edit.changed).toBe(false);
  const other = createKnitEditor();
  other.open(knit);
  expect([other.stitches, other.name, other.changed]).toEqual([edit.stitches, knit.name, false]);
  expect(marks()).toHaveLength(48);
  edit.rename(' ');
  expect(edit.knit(ROBIN).name).toBe('NEW KNIT');
});

it('a step back from another that was opened is the one before, with its name and its place among the kept', () => {
  const edit = createKnitEditor();
  edit.rename('mine');
  edit.kept('one');
  const mine = edit.stitches;
  edit.open({ ...edit.knit(ROBIN), name: 'OTHER', stitches: packStitches(startWith('STRIPES')) }, 'two');
  expect([edit.name, edit.id, edit.changed]).toEqual(['OTHER', 'two', false]);
  // (A step in it is only that.)
  edit.repeat(8);
  edit.undo();
  expect([edit.name, edit.id]).toEqual(['OTHER', 'two']);
  edit.undo();
  expect([edit.name, edit.id, edit.changed, edit.stitches === mine]).toEqual(['MINE', 'one', true, true]);
  edit.begin('BLANK');
  expect(edit.id).toBeNull();
});
