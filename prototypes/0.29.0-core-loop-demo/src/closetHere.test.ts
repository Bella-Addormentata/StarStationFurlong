/**
 * 🧵 A player's clothes (closetHere.ts): one is put on out of its box, goes along, and is in its box again, there once all the
 * while, whoever else looks at it.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { pickUp, setDown, type Around } from './armsHere';
import { takeApartBox } from './benchHere';
import { change, clothes, inHand, pack, putOn, putOnFromHand, worn } from './closetHere';
import { boxOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { letOpen, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { GARMENT, asGarment, nest, type Garment, type Shape } from './garment';
import { bindKnittingDoc } from './knittingDoc';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreTotal } from './ore';
import { MAX_CLOTHES, inArms } from './orePack';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo]: Named[] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const shape: Shape = { length: 5, hem: 0, sleeve: 6, cuff: 0, neck: 1, vee: 0, wide: 1, collar: 0 };
const garment: Garment = { cut: { name: 'SWEATER', by: ann, shape, lay: nest(shape)! }, knit: KNITS[1], by: ann };
const goods = goodsOf(KNITS[1]);
const stores = new Map<string, Map<string, string>>();
const play = (who: Named): void => {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
};
const around: Around = { editsRoom: () => player.me === ann, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });

function enter(doc: Y.Doc, room = 'home'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, room);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindKnittingDoc(doc);
}
/** A room with something in it. */
function room(name = 'home'): Y.Doc {
  const doc = new Y.Doc();
  enter(doc, name);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  return doc;
}
/** A garment in its box. */
function box(id: string, by = ann): void {
  writeCrate(id, { by, at: 1, opens: [], holds: { kind: GARMENT, parts: noMaterials(), goods, garment } }, { id, kind: 'cargo-crate', pos: { x: 1, z: 1 }, rot: 0, movable: true });
  noteCrateCount(id, `${by.name}sewed`, { in: goods, out: noOre() });
}
const standing = (): string[] => crates().filter(({ stands }) => stands).map(({ id }) => id);

let home: Y.Doc;
beforeEach(() => {
  stores.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => true);
  play(ann);
  home = room();
});

it('is put on out of its box, taken off and put on again, and is in its box once it is set down', async () => {
  box('crate-a');
  expect(boxOf(crateOf('crate-a')!)?.garment).toEqual(garment);
  expect(await putOn('crate-a', around)).toBeNull();
  expect([worn(), standing(), oreTotal(crateOf('crate-a')!.ore), inArms()]).toEqual([garment, [], 0, null]);
  expect(await change(null)).toBe(true);
  expect([worn(), clothes().map(({ id, on }) => [id, on])]).toEqual([null, [['crate-a', false]]]);
  expect(await change('crate-a')).toBe(true);
  expect(worn()).toEqual(garment);
  expect(await change('crate-other')).toBe(false);
  // Into their arms: they have it off then.
  expect(await pack('crate-a')).toBeNull();
  expect([worn(), clothes(), inHand()]).toEqual([null, [], garment]);
  expect(await setDown(beside, around)).toMatchObject({ id: 'crate-a' });
  expect([standing(), crateOf('crate-a')!.ore, boxOf(crateOf('crate-a')!)?.garment]).toEqual([['crate-a'], goods, garment]);
});

it('goes along into another room, and is there once', async () => {
  box('crate-a');
  await putOn('crate-a', around);
  const away = room('annex');
  expect(worn()).toEqual(garment);
  await pack('crate-a');
  await setDown(beside, around);
  expect(crates().filter(({ stands }) => stands).map((crate) => [crate.ore, boxOf(crate)?.garment])).toEqual([[goods, garment]]);
  enter(home);
  expect(standing()).toEqual([]);
  expect(away.getMap('furniture').size).toBe(2);
});

it('is for who may open its box, and a friend who gets it wears it', async () => {
  box('crate-a');
  play(bo);
  expect(await putOn('crate-a', around)).toBe('shut');
  play(ann);
  letOpen('crate-a', bo);
  play(bo);
  expect(await putOn('crate-a', around)).toBeNull();
  expect(worn()).toEqual(garment);
  play(ann);
  expect([worn(), await putOn('crate-a', around)]).toEqual([null, 'gone']);
});

it('needs empty hands, and there is an end to how many go along', async () => {
  box('crate-a');
  box('crate-b');
  await pickUp('crate-a', around);
  expect(await putOn('crate-b', around)).toBe('full');
  expect(await putOnFromHand()).toBeNull();
  expect(worn()).toEqual(garment);
  expect(await putOn('crate-b', around)).toBeNull();
  // (The last one is on.)
  expect(clothes().map(({ id, on }) => [id, on])).toEqual([['crate-a', false], ['crate-b', true]]);
  await pack('crate-a');
  expect(await pack('crate-b')).toBe('full');
  await setDown(beside, around);
  for (let i = 1; i < MAX_CLOTHES; i++) {
    box(`crate-n${i}`);
    expect(await putOn(`crate-n${i}`, around)).toBeNull();
  }
  expect([clothes().length, await putOn('crate-a', around), standing()]).toEqual([MAX_CLOTHES, 'clothes', ['crate-a']]);
});

it('is only cotton and dyes once it is unraveled', async () => {
  box('crate-a');
  expect(await takeApartBox('crate-a')).toBeNull();
  expect([crateOf('crate-a')!.ore, crateOf('crate-a')!.label.holds]).toEqual([goods, undefined]);
  expect(await putOn('crate-a', around)).not.toBe('clothes');
  expect([worn(), inArms()?.id ?? null]).toEqual([null, 'crate-a']);
});

it('makes nothing of what is no garment', () => {
  expect(asGarment(garment)).toEqual(garment);
  expect(asGarment({ ...garment, edges: { front: [1, 2], back: Array(32).fill(0.5), collar: Array(32).fill(0) } })).toEqual({ ...garment, edges: { back: Array(32).fill(0.5) } });
  for (const odd of [null, {}, { ...garment, knit: null }, { ...garment, cut: { ...garment.cut, shape: { ...shape, sleeve: 7 } } }, { ...garment, cut: { ...garment.cut, lay: {} } }, { ...garment, cut: { ...garment.cut, lay: { ...garment.cut.lay, front: { x: 99, y: 1, turn: 0 } } } }]) expect(asGarment(odd)).toBeNull();
});
