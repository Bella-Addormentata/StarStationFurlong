// movesDoc.ts tests: the pieces that a player moved are done in the room, with the number of
// the last, all in one go.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import { bindCratesDoc, crateOf } from './cratesDoc';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindMovesDoc, doMoves, lastMove } from './movesDoc';

const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
let doc: Y.Doc;

beforeEach(() => {
  doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  writeFurnitureItem({ id: 'chair', kind: 'armchair-left', pos: { x: 1, z: 1 }, rot: 0, movable: true });
});

it('does them one after the other, with the number of the last, in one go', () => {
  let heard = 0;
  doc.on('update', () => { heard++; });
  let also = 0;
  doMoves('pack1', [
    { n: 4, room: 'home', id: 'chair' },
    { n: 5, room: 'home', id: 'crate-abcdefghij', put: { kind: 'cargo-crate', x: 2, z: 3, rot: 1, label } },
    { n: 7, room: 'home', id: 'chair', put: { kind: 'armchair-left', x: -2, z: 0.5, rot: 3 } },
  ], () => { also++; });
  expect([heard, also, lastMove('pack1'), lastMove('pack2')]).toEqual([1, 1, 7, 0]);
  expect(readAllFurniture().get('chair')).toEqual({ kind: 'armchair-left', x: -2, z: 0.5, rot: 3, movable: true });
  expect(readAllFurniture().get('crate-abcdefghij')).toEqual({ kind: 'cargo-crate', x: 2, z: 3, rot: 1, movable: true });
  expect(crateOf('crate-abcdefghij')).toMatchObject({ label, stands: true });
});

it('has nothing to do for no moves, or in a room that is gone', () => {
  const nothing = vi.fn();
  doMoves('pack1', [], nothing);
  doc.destroy();
  doMoves('pack1', [{ n: 1, room: 'home', id: 'chair' }], nothing);
  expect([nothing.mock.calls.length, lastMove('pack1')]).toEqual([0, 0]);
});

it('takes no number that makes no sense', () => {
  for (const junk of [-3, 1.5, '4', null, NaN, Infinity, 2 ** 60]) {
    doc.getMap('moves').set('pack1', junk);
    expect(lastMove('pack1')).toBe(0);
  }
});
