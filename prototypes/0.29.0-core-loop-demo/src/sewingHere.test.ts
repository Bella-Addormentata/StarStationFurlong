/**
 * ✂️ At a SEWING BENCH (sewingHere.ts): a roll is cut up and sewn piece by piece, by whose work it is, and comes out in its
 * box, once, whoever else was there; called off, nothing of it is lost.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { pickUp, type Around } from './armsHere';
import { takeApartBox, unpack } from './benchHere';
import { boxOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, noteThings, writeCrate } from './cratesDoc';
import { letOpen, mayPutOut, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { readyCuts } from './cuts';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { EDGE_SPOTS, GARMENT, piecesOf } from './garment';
import { lastTime } from './handwork';
import { FABRIC } from './knit';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { bindKnittingDoc } from './knittingDoc';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreTotal } from './ore';
import { cutBy, nextOf, type Sewing } from './sewing';
import { bindSewingDoc, cuttingAt, rollsOnBenches, sewingAt } from './sewingDoc';
import { asLastTime, callOffSewing, cutOut, freeCutters, letCut, mayCallOffSewing, ownAt, rollsHere, sewSeam, sewingBlocked, startSewing, stopCutter, tendSewing } from './sewingHere';
import { bindWarehouseDoc } from './warehouseDoc';
import { piecesOf as practised, skillLevel } from './skillsHere';

const [ann, bo]: Named[] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const [sweater, vest] = readyCuts();
const goods = goodsOf(KNITS[1]);
const stores = new Map<string, Map<string, string>>();
const play = (who: Named): void => {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
};
const edits = (): boolean => player.me === ann;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let [spots, arrived] = [0, true];
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;
const tend = (find = beside): void => tendSewing(() => find);

function enter(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindKnittingDoc(doc);
  bindSewingDoc(doc);
}
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
function meet(a: Y.Doc, b: Y.Doc): void {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
}
/** A roll of fabric in its box. */
function roll(id: string, by = ann): void {
  writeCrate(id, { by, at: 1, opens: [], holds: { kind: FABRIC, parts: noMaterials(), goods, knit: KNITS[1] } }, { id, kind: 'cargo-crate', pos: { x: 1 + spots++, z: 1 }, rot: 0, movable: true });
  noteCrateCount(id, `${by.name}knitted`, { in: goods, out: noOre() });
}
const T = 1_000_000;
const sweaterAt = (): Pick<Sewing, 'cut'> => ({ cut: sweater });
const edge = (off: number): number[] => Array(EDGE_SPOTS).fill(off);
/** Do so many steps of what is on it (all, unless told otherwise). */
function work(bench = 'bench', steps = Infinity, off = 1): void {
  for (let i = 0; i < steps; i++) {
    const on = ownAt(bench);
    const next = on && nextOf(on.sewing, on.stage);
    if (!next) return;
    if ('cut' in next) cutOut(bench, next.cut, edge(off));
    else sewSeam(bench, beside);
  }
}

let home: Y.Doc;
beforeEach(() => {
  stores.clear();
  arrived = true;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  play(ann);
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  for (const id of ['bench', 'other']) writeFurnitureItem({ id, kind: 'sewing-bench', pos: { x: id === 'bench' ? 0 : 6, z: 0 }, rot: 0, movable: true });
  roll('crate-a');
});

it('takes a roll that stands here, which is on the bench then', async () => {
  roll('crate-b', bo);
  expect(rollsHere().map(({ id }) => id)).toEqual(['crate-a']);
  expect(await startSewing('bench', 'crate-a', sweater, 5)).toBeNull();
  expect(sewingAt('bench')).toEqual({ sewing: { by: ann, at: 5, roll: 'crate-a', knit: KNITS[1], cut: sweater }, stage: { at: 5, cut: [], edges: {}, sewn: 0 } });
  expect([crateOf('crate-a')!.stands, crateOf('crate-a')!.ore, rollsHere()]).toEqual([false, goods, []]);
  // Nobody can put that out as if it had been put away.
  expect([mayPutOut(crateOf('crate-a')!, true), [...rollsOnBenches()]]).toEqual([false, ['crate-a']]);
});

it('says why nothing is begun, and takes nothing then', async () => {
  roll('crate-b', bo);
  const { left } = sweater.lay;
  const tries: Array<[string, string, typeof sweater]> = [['computer', 'crate-a', sweater], ['bench', 'crate-z', sweater], ['bench', 'crate-b', sweater], ['bench', 'crate-a', { ...sweater, lay: { ...sweater.lay, right: left } }]];
  const why = [];
  for (const [bench, id, cut] of tries) why.push(await startSewing(bench, id, cut));
  expect(why).toEqual(['gone', 'no roll', 'shut', 'crooked']);
  await startSewing('bench', 'crate-a', vest);
  play(bo);
  letOpen('crate-b', 'all');
  expect([await startSewing('bench', 'crate-b', vest), await startSewing('other', 'crate-a', vest)]).toEqual(['busy', 'no roll']);
  arrived = false;
  expect(await startSewing('other', 'crate-b', vest)).toBe('coming');
  arrived = true;
  expect(crateOf('crate-b')!.stands).toBe(true);
  // A rug is no roll.
  play(ann);
  expect(await unpack('crate-b', () => ({ x: 9, z: 9 }), around)).toMatchObject({ kind: 'knit-rug' });
  expect([await startSewing('other', 'crate-b', vest), rollsHere()]).toEqual(['no roll', []]);
});

it('is a garment in its box once all is cut out and sewn, of the same cotton, and as uneven as it was cut', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  // Not in another order, and no seam before that.
  cutOut('bench', 'left', edge(1));
  sewSeam('bench', beside);
  expect(sewingAt('bench')!.stage.cut).toEqual([]);
  work('bench', 7);
  expect(sewingAt('bench')!.stage).toMatchObject({ cut: piecesOf(sweater.shape), sewn: 3 });
  expect([practised('tailoring'), lastTime(sweater)]).toEqual([0, null]);
  work();
  expect([sewingAt('bench'), rollsHere()]).toEqual([null, []]);
  const box = crateOf('crate-a')!;
  expect([box.stands, box.ore, box.label.by]).toEqual([true, goods, ann]);
  expect(boxOf(box)).toMatchObject({ kind: GARMENT, garment: { by: ann, cut: sweater, knit: KNITS[1], edges: { front: edge(1), right: edge(1) } } });
  expect([practised('tailoring'), skillLevel('tailoring')]).toEqual([8, expect.any(Number)]);
  expect(await takeApartBox('crate-a')).toBeNull();
  expect([crateOf('crate-a')!.ore, crateOf('crate-a')!.label.holds]).toEqual([goods, undefined]);
});

it('goes as the last time from the second one on, and straighter with more practice', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  expect(asLastTime('bench', beside)).toBe(false);
  work();
  roll('crate-b');
  roll('crate-c');
  // Another name for the same, and one piece of it done by hand already.
  await startSewing('bench', 'crate-b', { ...sweater, name: 'MINE' }, 6);
  work('bench', 1, -1);
  expect(asLastTime('bench', beside)).toBe(true);
  const edges = boxOf(crateOf('crate-b')!)!.garment!.edges!;
  const level = skillLevel('tailoring');
  expect(level).toBeGreaterThan(0);
  expect([edges.front![0] < 0, edges.back![0] > 0.8, edges.back![0] < 1]).toEqual([true, true, true]);
  // What is remembered is their hand, not what practice made of it; and only of work that was all by hand.
  expect(lastTime(sweater)).toMatchObject({ front: edge(1), back: edge(1) });
  await startSewing('bench', 'crate-c', vest, 7);
  expect(asLastTime('bench', beside)).toBe(false);
  // Bo has never made one.
  play(bo);
  expect(lastTime(sweater)).toBeNull();
});

it('is its maker’s to go on with, on whichever computer, and anybody sees how far it is', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  work('bench', 2);
  play(bo);
  expect([ownAt('bench'), sewingAt('bench')!.stage.cut]).toEqual([null, ['front', 'back']]);
  work();
  cutOut('bench', 'left', edge(0));
  expect([sewingAt('bench')!.stage.cut.length, asLastTime('bench', beside)]).toEqual([2, false]);
  expect([mayCallOffSewing(sewingAt('bench')!.sewing, false), mayCallOffSewing(sewingAt('bench')!.sewing, true)]).toEqual([false, true]);
  play(ann);
  work();
  expect(boxOf(crateOf('crate-a')!)?.garment?.by).toEqual(ann);
});

it('called off it is the same roll again, or, once it was cut, a crate with the cotton and the dyes', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  callOffSewing('bench', beside);
  expect([sewingAt('bench'), rollsHere().map(({ id }) => id)]).toEqual([null, ['crate-a']]);
  await startSewing('bench', 'crate-a', sweater, 6);
  work('bench', 1);
  callOffSewing('bench', beside);
  expect([sewingAt('bench'), rollsHere(), crateOf('crate-a')!.stands, crateOf('crate-a')!.ore, crateOf('crate-a')!.label.holds]).toEqual([null, [], true, goods, undefined]);
  // Without floor for it: whose it is can put it out later.
  roll('crate-b');
  await startSewing('bench', 'crate-b', sweater, 7);
  work('bench', 1);
  callOffSewing('bench', nowhere);
  expect([sewingAt('bench'), crateOf('crate-b')!.stands, crateOf('crate-b')!.label.holds, mayPutOut(crateOf('crate-b')!, false)]).toEqual([null, false, undefined, true]);
});

it('waits where there is no floor for its box, and is called off if its bench is gone', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  work('bench', 7);
  sewSeam('bench', nowhere);
  tend(nowhere);
  expect([sewingBlocked('bench'), crateOf('crate-a')!.stands]).toEqual([expect.stringMatching(/no free floor/), false]);
  // Whoever is there puts it down.
  play(bo);
  tend();
  expect([sewingBlocked('bench'), sewingAt('bench'), boxOf(crateOf('crate-a')!)?.garment?.by]).toEqual([null, null, ann]);
  play(ann);
  roll('crate-b');
  await startSewing('bench', 'crate-b', sweater, 6);
  deleteFurnitureItem('bench');
  tend();
  expect([sewingAt('bench'), rollsHere().map(({ id }) => id)]).toEqual([null, ['crate-b']]);
});

it('two who were out of touch and took the same roll make one garment of it', async () => {
  letOpen('crate-a', 'all');
  const other = copyOf(home);
  await startSewing('bench', 'crate-a', sweater, 5);
  play(bo);
  enter(other);
  await startSewing('other', 'crate-a', vest, 6);
  work('other', 2);
  meet(home, other);
  play(ann);
  enter(home);
  expect([sewingAt('bench') !== null, sewingAt('other') !== null]).toEqual([true, true]);
  work();
  tend();
  expect([sewingAt('other'), crates().length, boxOf(crateOf('crate-a')!)?.garment?.cut.name]).toEqual([null, 1, 'SWEATER']);
  // Also once that is in somebody's arms: there is nothing left of it here.
  meet(home, other);
  expect(typeof (await pickUp('crate-a', around))).toBe('object');
  expect([readAllFurniture().has('crate-a'), oreTotal(crateOf('crate-a')?.ore ?? noOre())]).toEqual([false, 0]);
});

it('⚙️ has a FABRIC CUTTER in the room cut it out, exactly, and is sewn by hand then', async () => {
  await startSewing('bench', 'crate-a', sweater, 5);
  expect([freeCutters(), letCut('bench')]).toEqual([[], false]);
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  work('bench', 1);
  // Only its maker has it do that.
  play(bo);
  expect(letCut('bench', 'cutter', T)).toBe(false);
  play(ann);
  expect([freeCutters(), letCut('bench', 'cutter', T)]).toEqual([['cutter'], true]);
  expect([freeCutters(), cuttingAt('cutter')?.bench, letCut('bench', 'cutter', T)]).toEqual([[], 'bench', false]);
  // Nobody cuts it by hand meanwhile.
  cutOut('bench', 'back', edge(1));
  expect([sewingAt('bench')!.stage.cut, asLastTime('bench', beside)]).toEqual([['front'], false]);
  const { left } = cutBy(sweaterAt(), sewingAt('bench')!.stage, T)!;
  tendSewing(() => beside, T + left - 10);
  expect(cuttingAt('cutter')).not.toBeNull();
  // Whoever is there sees to it.
  play(bo);
  tendSewing(() => beside, T + left);
  play(ann);
  expect([cuttingAt('cutter'), sewingAt('bench')!.stage]).toEqual([null, { at: 5, cut: piecesOf(sweater.shape), edges: { front: expect.any(Array) }, sewn: 0 }]);
  work();
  const { garment } = boxOf(crateOf('crate-a')!)!;
  // One piece by hand, and four seams; the next one is not done without a hand.
  expect([Object.keys(garment!.edges!), practised('tailoring'), lastTime(sweater)]).toEqual([['front'], 5, null]);
});

it('⚙️ takes up by hand what a machine has not done, also if that is gone', async () => {
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await startSewing('bench', 'crate-a', sweater, 5);
  letCut('bench', 'cutter', T);
  const { left } = cutBy(sweaterAt(), sewingAt('bench')!.stage, T)!;
  stopCutter('bench', T + left - 100);
  expect(sewingAt('bench')!.stage).toEqual({ at: 5, cut: ['front', 'back', 'left'], edges: {}, sewn: 0 });
  letCut('bench', 'cutter', T);
  deleteFurnitureItem('cutter');
  tendSewing(() => beside, T + 10);
  expect([sewingAt('bench')!.stage.cutter, sewingAt('bench')!.stage.cut.length]).toEqual([undefined, 3]);
  // Called off before it was through the first piece, the roll is whole.
  roll('crate-b');
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await startSewing('other', 'crate-b', vest, 6);
  letCut('other', 'cutter', T);
  callOffSewing('other', beside, T + 500);
  expect([cuttingAt('cutter'), rollsHere().map(({ id }) => id)]).toEqual([null, ['crate-b']]);
});

it('🔧 is cut half as far off its line where the trunk has good shears in it', async () => {
  writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await startSewing('bench', 'crate-a', sweater, 5);
  work('bench', 1);
  noteThings('trunk', ['shears']);
  work('bench', 1);
  expect(sewingAt('bench')!.stage.edges).toEqual({ front: edge(1), back: edge(0.5) });
});
