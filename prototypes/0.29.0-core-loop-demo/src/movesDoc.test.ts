// movesDoc.ts tests: the pieces that a player moved are done in the room, with whose move it
// was, all in one go, and games that write at the same time come to one end.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import type { Move } from './arms';
import { bindCratesDoc, crateOf } from './cratesDoc';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bindMovesDoc, doMoves, isDone, lastMove, moveOfOthers, writersOf } from './movesDoc';

const label = { by: { key: 'ann-key', name: 'Ann' }, at: 1, opens: [] };
let doc: Y.Doc;

beforeEach(() => {
  doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  writeFurnitureItem({ id: 'chair', kind: 'armchair-left', pos: { x: 1, z: 1 }, rot: 0, movable: true });
});

it('does them one after the other, with whose they were, in one go', () => {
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

it('🏬 puts a crate in the bay of a rack', () => {
  writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: -3, z: 1 }, rot: 0, movable: true });
  const put = { kind: 'cargo-crate' as const, x: -2.5, z: 1, rot: 0 as const, label };
  doMoves('pack1', [{ n: 1, room: 'home', id: 'crate-a', put: { ...put, bay: 'rack:2' } }, { n: 2, room: 'home', id: 'crate-b', put }], () => {});
  expect([readAllFurniture().get('crate-a'), readAllFurniture().get('crate-b')]).toEqual([
    { kind: 'cargo-crate', x: -2.5, z: 1, rot: 0, movable: true, bay: 'rack:2' }, { kind: 'cargo-crate', x: -2.5, z: 1, rot: 0, movable: true }]);
});

it('has nothing to do for no moves, or in a room that is gone', () => {
  const nothing = vi.fn();
  doMoves('pack1', [], nothing);
  doc.destroy();
  doMoves('pack1', [{ n: 1, room: 'home', id: 'chair' }], nothing);
  expect([nothing.mock.calls.length, lastMove('pack1')]).toEqual([0, 0]);
});

/** Two tabs of one player, which is two games with one pack, and somebody else's. */
function games(ids: readonly [number, number, number]): Y.Doc[] {
  return ids.map((clientID) => {
    const game = Object.assign(new Y.Doc(), { clientID });
    Y.applyUpdate(game, Y.encodeStateAsUpdate(doc));
    return game;
  });
}
const play = (game: Y.Doc): void => { for (const bind of [bindFurnitureDoc, bindCratesDoc, bindMovesDoc]) bind(game); };
const hear = (game: Y.Doc, from: Y.Doc): void => Y.applyUpdate(game, Y.encodeStateAsUpdate(from));
const up = (n: number, id = 'chair', after?: string): Move => ({ n, room: 'home', id, ...(after && { after }) });
const down = (n: number, id = 'chair', after?: string): Move => ({ ...up(n, id, after), put: { kind: 'armchair-left', x: n, z: 0, rot: 0 } });
const does = (game: Y.Doc, pack: string, ...moves: Move[]): void => { play(game); doMoves(pack, moves, () => undefined); };

it('knows of each piece whose move was the last, whoever wrote of another at the same time', () => {
  for (const ids of [[5, 9, 7], [9, 5, 7]] as const) {
    const [tab, other, bo] = games(ids);
    does(tab, 'ann', up(1));
    does(other, 'ann', down(2, 'stool'));
    for (const from of [tab, other]) hear(bo, from);
    // Bo picks up the stool, and the player's own tab hears of the rest only then.
    does(bo, 'bo', up(4, 'stool', 'ann:2'));
    hear(tab, bo);
    play(tab);
    expect([ids, isDone('ann', up(1)), isDone('ann', down(2, 'stool'))]).toEqual([ids, true, true]);
    expect([lastMove('ann'), lastMove('bo'), lastMove('an'), moveOfOthers('stool', 'ann'), moveOfOthers('stool', 'bo'), moveOfOthers('lamp', 'bo')]).toEqual([1, 4, 0, 'bo:4', undefined, undefined]);
    expect(writersOf([up(1), down(2, 'stool'), up(3, 'lamp'), up(4)])).toEqual([ids[0], 7]);
  }
});

it('has the same last word on a piece as the layout, whoever moved it at the same time, by hand or in edit mode', () => {
  for (const ids of [[3, 5, 7], [3, 7, 5], [5, 3, 7], [5, 7, 3], [7, 3, 5], [7, 5, 3]] as const) for (const edits of [false, true]) {
    const [first, second, bo] = games(ids);
    play(first);
    if (edits) writeFurnitureItem({ id: 'chair', kind: 'armchair-left', pos: { x: 9, z: 9 }, rot: 0, movable: true });
    else doMoves('ann', [up(1)], () => undefined);
    hear(second, first);
    does(second, 'ann', up(1), down(2));
    // Bo has it, and nobody heard of that.
    does(bo, 'bo', up(5));
    hear(bo, second);
    play(bo);
    const last = moveOfOthers('chair', 'ann') ?? 'ann:2';
    expect([ids, edits, last, readAllFurniture().get('chair')?.x]).toEqual([ids, edits, ...(last === 'bo:5' ? [last, undefined] : ['ann:2', 2])]);
  }
});

it('is written once more for a piece that somebody moves in edit mode, once in a go, and not at all for a new one', () => {
  does(doc, 'bo', up(6), down(7), down(8, 'stool'));
  const map = doc.getMap('moves');
  const was = { ...map.toJSON() };
  const set = vi.spyOn(map, 'set');
  const about = (id: string) => writeFurnitureItem({ id, kind: 'armchair-left', pos: { x: 5, z: 5 }, rot: 1, movable: true });
  about('lamp');
  expect(set).not.toHaveBeenCalled();
  doc.transact(() => { for (const id of ['chair', 'stool', 'lamp', 'chair']) about(id); });
  expect(set.mock.calls.map(([id]) => id)).toEqual(['chair', 'stool', 'lamp']);
  expect(map.toJSON()).toEqual({ ...was, lamp: '' });
  expect([isDone('bo', down(7)), isDone('ann', up(1, 'lamp'))]).toEqual([true, false]);
  // And there is nothing to say of one that is gone.
  deleteFurnitureItem('lamp');
  expect(set).toHaveBeenCalledTimes(3);
});

it('says so when what became of a piece is not what its player did last, in one tab or the other', () => {
  for (const ids of [[5, 9, 7], [9, 5, 7]] as const) {
    const [tab, other] = games(ids);
    // One picks it up. The other does that as well, not having heard of it, and sets it down.
    does(tab, 'ann', up(1), down(2), up(3));
    does(other, 'ann', up(3), down(4));
    hear(tab, other);
    play(tab);
    const stands = readAllFurniture().has('chair');
    expect([ids, isDone('ann', down(4))]).toEqual([ids, stands]);
    // Done again it stands there in any case, and in both.
    does(tab, 'ann', down(4));
    hear(other, tab);
    for (const game of [tab, other]) { play(game); expect([readAllFurniture().get('chair')?.x, isDone('ann', down(4))]).toEqual([4, true]); }
  }
});

it('knows a move that nobody heard of, whatever others did before it, and one that others have gone on from', () => {
  does(doc, 'bo', up(6), down(7));
  play(doc);
  const after = moveOfOthers('chair', 'ann');
  expect([after, isDone('ann', up(1, 'chair', after)), isDone('ann', up(1, 'lamp'))]).toEqual(['bo:7', false, false]);
  does(doc, 'ann', up(1, 'chair', after));
  expect([isDone('ann', up(1, 'chair', after)), isDone('ann', down(2, 'chair', after))]).toEqual([true, false]);
  // (With a later one of the same player's it is done, too.)
  does(doc, 'ann', down(3));
  expect([isDone('ann', down(2, 'chair', after)), isDone('ann', up(4, 'chair', after))]).toEqual([true, false]);
  does(doc, 'bo', down(8));
  expect([isDone('ann', down(2, 'chair', after)), moveOfOthers('chair', 'ann')]).toEqual([true, 'bo:8']);
});

it('takes nothing that makes no sense', () => {
  for (const junk of [7, null, '', 'ann', 'ann:3', 'ann:3:', 'ann:-3:5', 'ann:1.5:5', ':3:5', 'ann:3:5:6', `ann:${'9'.repeat(20)}:5`, { pack: 'ann', n: 3, client: 5 }]) {
    doc.getMap('moves').set('chair', junk);
    expect([junk, lastMove('ann'), isDone('ann', up(1)), moveOfOthers('chair', 'bo'), writersOf([up(1)])]).toEqual([junk, 0, false, undefined, []]);
  }
});
