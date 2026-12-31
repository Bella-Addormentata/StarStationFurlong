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
import { takeApartBox } from './benchHere';
import { boxOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteThings } from './cratesDoc';
import { mayPutOut, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { readyCuts } from './cuts';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { EDGE_SPOTS, GARMENT, piecesOf } from './garment';
import { lastTime } from './handwork';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { bindKnittingDoc } from './knittingDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreTotal, rollsIn } from './ore';
import { readPack } from './orePack';
import { ownRolls } from './pilesHere';
import { rollOf } from './rolls';
import type { RollKind } from './rollKinds';
import { cutBy, nextOf, type Sewing } from './sewing';
import { suitCuts } from './cuts';
import { TIGHT } from './suitTestKit';
import { addMaterials } from './moduleBuildDoc';
import { noMaterials } from './moduleBuild';
import { bindSewingDoc, cuttingAt, rollsOnBenches, sewingAt } from './sewingDoc';
import { asLastTime, callOffSewing, cutOut, freeCutters, letCut, lineIt, mayCallOffSewing, ownAt, sewSeam, sewingBlocked, startSewing, stopCutter, tendSewing } from './sewingHere';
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
const [ROLL, OTHER] = [KNITS[1], KNITS[2]].map(rollOf);
/** Give the player these rolls, in their pack. */
function has(...rolls: RollKind[]): void {
  const pack = JSON.parse(stores.get(player.me.key)!.get('ssf-ore-pack') ?? '{}') as Record<string, unknown>;
  for (const kind of rolls) pack[kind] = Number(pack[kind] ?? 0) + 1;
  stores.get(player.me.key)!.set('ssf-ore-pack', JSON.stringify({ ...pack, id: player.me.name }));
}
const inPack = (): RollKind[] => rollsIn(readPack());
/** Put a roll out of the pack on a bench, and the box that it is in then. */
let last = '';
async function start(bench: string, cut = sweater, at = 5): Promise<void> {
  expect(await startSewing(bench, ROLL, cut, at)).toBeNull();
  last = sewingAt(bench)!.sewing.roll;
}
const box = () => crateOf(last)!;
/** The piles that lie here, with what is on them. */
const piles = () => crates().filter(({ stands, label }) => stands && label.pile).map(({ ore }) => rollsIn(ore));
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
  has(ROLL);
});

it('takes a roll out of the player’s pack, which is on the bench then', async () => {
  has(OTHER);
  await start('bench');
  expect(sewingAt('bench')).toEqual({ sewing: { by: ann, at: 5, roll: last, knit: KNITS[1], cut: sweater }, stage: { at: 5, cut: [], edges: {}, sewn: 0 } });
  expect([box().stands, box().ore, inPack()]).toMatchObject([false, goods, [OTHER]]);
  // Nobody can put that out as if it had been put away.
  expect([mayPutOut(box(), true), [...rollsOnBenches()]]).toEqual([false, [last]]);
});

it('says why nothing is begun, and takes nothing then', async () => {
  const { left } = sweater.lay;
  const tries: Array<[string, RollKind, typeof sweater]> = [['computer', ROLL, sweater], ['bench', OTHER, sweater], ['bench', ROLL, { ...sweater, lay: { ...sweater.lay, right: left } }]];
  const why = [];
  for (const [bench, roll, cut] of tries) why.push(await startSewing(bench, roll, cut));
  expect([why, inPack(), crates()]).toEqual([['gone', 'no roll', 'crooked'], [ROLL], []]);
  await start('bench', vest);
  // Somebody else: the bench is in use, and what lies on it is not in their pack.
  play(bo);
  has(OTHER);
  expect([await startSewing('bench', OTHER, vest), await startSewing('other', ROLL, vest)]).toEqual(['busy', 'no roll']);
  arrived = false;
  expect(await startSewing('other', OTHER, vest)).toBe('coming');
  arrived = true;
  expect(inPack()).toEqual([OTHER]);
  // A roll that nobody has told this game of can't be cut, and stays what it is.
  const strange: RollKind = 'rollaaaaaaaaaaaa';
  has(strange);
  expect([await startSewing('other', strange, vest), inPack().includes(strange)]).toEqual(['no roll', true]);
});

it('is one roll of the pack, also if there are more alike', async () => {
  has(ROLL, ROLL);
  await start('bench');
  expect([readPack()[ROLL], ownRolls()]).toEqual([2, [ROLL]]);
});

it('is a garment in its box once all is cut out and sewn, of the same cotton, and as uneven as it was cut', async () => {
  await start('bench');
  // Not in another order, and no seam before that.
  cutOut('bench', 'left', edge(1));
  sewSeam('bench', beside);
  expect(sewingAt('bench')!.stage.cut).toEqual([]);
  work('bench', 7);
  expect(sewingAt('bench')!.stage).toMatchObject({ cut: piecesOf(sweater.shape), sewn: 3 });
  expect([practised('tailoring'), lastTime(sweater)]).toEqual([0, null]);
  work();
  expect([sewingAt('bench'), piles()]).toEqual([null, []]);
  expect([box().stands, box().ore, box().label.by]).toMatchObject([true, goods, ann]);
  expect(boxOf(box())).toMatchObject({ kind: GARMENT, garment: { by: ann, cut: sweater, knit: KNITS[1], edges: { front: edge(1), right: edge(1) } } });
  expect([practised('tailoring'), skillLevel('tailoring')]).toEqual([8, expect.any(Number)]);
  expect(await takeApartBox(last)).toBeNull();
  expect([box().ore, box().label.holds]).toMatchObject([goods, undefined]);
});

it('goes as the last time from the second one on, and straighter with more practice', async () => {
  await start('bench');
  expect(asLastTime('bench', beside)).toBe(false);
  work();
  has(ROLL, ROLL);
  // Another name for the same, and one piece of it done by hand already.
  await start('bench', { ...sweater, name: 'MINE' }, 6);
  work('bench', 1, -1);
  expect(asLastTime('bench', beside)).toBe(true);
  const edges = boxOf(box())!.garment!.edges!;
  const level = skillLevel('tailoring');
  expect(level).toBeGreaterThan(0);
  expect([edges.front![0] < 0, edges.back![0] > 0.8, edges.back![0] < 1]).toEqual([true, true, true]);
  // What is remembered is their hand, not what practice made of it; and only of work that was all by hand.
  expect(lastTime(sweater)).toMatchObject({ front: edge(1), back: edge(1) });
  await start('bench', vest, 7);
  expect(asLastTime('bench', beside)).toBe(false);
  // Bo has never made one.
  play(bo);
  expect(lastTime(sweater)).toBeNull();
});

it('is its maker’s to go on with, on whichever computer, and anybody sees how far it is', async () => {
  await start('bench');
  work('bench', 2);
  play(bo);
  expect([ownAt('bench'), sewingAt('bench')!.stage.cut]).toEqual([null, ['front', 'back']]);
  work();
  cutOut('bench', 'left', edge(0));
  expect([sewingAt('bench')!.stage.cut.length, asLastTime('bench', beside)]).toEqual([2, false]);
  expect([mayCallOffSewing(sewingAt('bench')!.sewing, false), mayCallOffSewing(sewingAt('bench')!.sewing, true)]).toEqual([false, true]);
  play(ann);
  work();
  expect(boxOf(box())?.garment?.by).toEqual(ann);
});

it('called off it is the same roll again, or, once it was cut, a crate with the cotton and the dyes', async () => {
  await start('bench');
  callOffSewing('bench', beside);
  expect([sewingAt('bench'), piles(), inPack()]).toEqual([null, [[ROLL]], []]);
  has(ROLL);
  await start('bench', sweater, 6);
  work('bench', 1);
  callOffSewing('bench', beside);
  expect([sewingAt('bench'), piles().length, box().stands, box().ore, box().label.holds]).toMatchObject([null, 1, true, goods, undefined]);
  // Without floor for it: whose it is can put it out later.
  has(ROLL);
  await start('bench', sweater, 7);
  work('bench', 1);
  callOffSewing('bench', nowhere);
  expect([sewingAt('bench'), box().stands, box().label.holds, mayPutOut(box(), false)]).toEqual([null, false, undefined, true]);
});

it('waits where there is no floor for its box, and is called off if its bench is gone', async () => {
  await start('bench');
  work('bench', 7);
  sewSeam('bench', nowhere);
  tend(nowhere);
  expect([sewingBlocked('bench'), box().stands]).toEqual([expect.stringMatching(/no free floor/), false]);
  // Whoever is there puts it down.
  play(bo);
  tend();
  expect([sewingBlocked('bench'), sewingAt('bench'), boxOf(box())?.garment?.by]).toEqual([null, null, ann]);
  play(ann);
  has(ROLL);
  await start('bench', sweater, 6);
  deleteFurnitureItem('bench');
  tend();
  expect([sewingAt('bench'), piles()]).toEqual([null, [[ROLL]]]);
});

it('is a garment or the roll again, never both, if it was called off by somebody who was out of touch', async () => {
  await start('bench');
  const other = copyOf(home);
  work();
  expect(boxOf(box())?.garment?.cut.name).toBe('SWEATER');
  play(bo);
  enter(other);
  callOffSewing('bench', beside);
  expect(piles()).toEqual([[ROLL]]);
  meet(home, other);
  for (const doc of [home, other]) {
    enter(doc);
    tend();
    // (Whichever of the two was written last, there is one roll, and nothing else.)
    expect([sewingAt('bench'), crates().length, box().ore[ROLL], oreTotal(box().ore), boxOf(box())]).toEqual([null, 1, 1, 1, null]);
  }
  play(ann);
  expect(await pickUp(last, around)).toMatchObject({ id: last });
  expect([readAllFurniture().has(last), oreTotal(crateOf(last)?.ore ?? noOre())]).toEqual([false, 0]);
});

it('⚙️ has a FABRIC CUTTER in the room cut it out, exactly, and is sewn by hand then', async () => {
  await start('bench');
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
  const { garment } = boxOf(box())!;
  // One piece by hand, and four seams; the next one is not done without a hand.
  expect([Object.keys(garment!.edges!), practised('tailoring'), lastTime(sweater)]).toEqual([['front'], 5, null]);
});

it('⚙️ takes up by hand what a machine has not done, also if that is gone', async () => {
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await start('bench');
  letCut('bench', 'cutter', T);
  const { left } = cutBy(sweaterAt(), sewingAt('bench')!.stage, T)!;
  stopCutter('bench', T + left - 100);
  expect(sewingAt('bench')!.stage).toEqual({ at: 5, cut: ['front', 'back', 'left'], edges: {}, sewn: 0 });
  letCut('bench', 'cutter', T);
  deleteFurnitureItem('cutter');
  tendSewing(() => beside, T + 10);
  expect([sewingAt('bench')!.stage.cutter, sewingAt('bench')!.stage.cut.length]).toEqual([undefined, 3]);
  // Called off before it was through the first piece, the roll is whole.
  has(ROLL);
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await start('other', vest, 6);
  letCut('other', 'cutter', T);
  callOffSewing('other', beside, T + 500);
  expect([cuttingAt('cutter'), piles()]).toEqual([null, [[ROLL]]]);
});

it('🔧 is cut half as far off its line where the trunk has good shears in it', async () => {
  writeFurnitureItem({ id: 'trunk', kind: 'storage-trunk', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  await start('bench');
  work('bench', 1);
  noteThings('trunk', ['shears']);
  work('bench', 1);
  expect(sewingAt('bench')!.stage.edges).toEqual({ front: edge(1), back: edge(0.5) });
});

it('👩‍🚀 sews a layer of a space suit by hand alone, with what belongs into it', async () => {
  const [cooling, pressure] = suitCuts();
  // Not of cotton.
  expect(await startSewing('bench', ROLL, cooling, 5)).toBe('fabric');
  const tight = rollOf(TIGHT);
  has(tight, tight);
  expect(await startSewing('bench', tight, pressure, 5)).toBeNull();
  last = sewingAt('bench')!.sewing.roll;
  writeFurnitureItem({ id: 'cutter', kind: 'fabric-cutter', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  expect([letCut('bench'), asLastTime('bench', beside)]).toEqual([false, false]);
  work('bench', 6, 0.5);
  expect(nextOf(ownAt('bench')!.sewing, ownAt('bench')!.stage)).toEqual({ line: { ...noMaterials(), insulation: 2 } });
  // There is no seam before that is in.
  sewSeam('bench', beside);
  expect(ownAt('bench')!.stage.sewn).toBe(0);
  expect(await lineIt('bench', edits)).toBe('lacks');
  addMaterials({ ...noMaterials(), insulation: 3 });
  expect(await lineIt('bench', edits)).toBeNull();
  expect([ownAt('bench')!.stage.lined, box().ore.insulation, boxOf(box())?.parts.insulation, await lineIt('bench', edits)]).toEqual([true, 2, 2, 'gone']);
  work();
  expect(box()).toMatchObject({ stands: true, label: { holds: { kind: GARMENT, garment: { cut: pressure, by: ann } } } });
  // It is no pattern that a machine learns.
  expect(lastTime(pressure)).toBeNull();
});
