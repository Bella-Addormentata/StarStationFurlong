/**
 * 🧶 Rolls of fabric in a room (pilesHere.ts): they lie on one another in a pile, up to ten of them, on the floor or in a rack, go
 * in and out of crates and packs, and become a rug or yarn again, with nothing lost and nothing there twice.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { pickUp, setDown, type Around } from './armsHere';
import { PILE_LIMIT, boxOf, isPile, limitOf, type Crate, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import { isRug, letOpen, movable, moveCargo, type AtCrate, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { readyCuts } from './cuts';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { GARMENT } from './garment';
import { FABRIC, type Knit } from './knit';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreTotal, rollsIn, type SomeOre } from './ore';
import { PACK_LIMIT, readPack } from './orePack';
import { layDown, layOutRoll, ownRolls, pilesFor, tendPiles, unravel } from './pilesHere';
import type { RollKind } from './rollKinds';
import { rollOf } from './rolls';
import { takeInPaws } from './spoolHere';
import { isStock } from './stall';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const [PLAIN, STRIPES, ISLE] = KNITS;
const [plain, stripes, isle] = [PLAIN, STRIPES, ISLE].map(rollOf);
const stores = new Map<string, Map<string, string>>();
let [full, arrived, spots] = [false, true, 0];

function play(who: Named, ore?: SomeOre): void {
  player.me = who;
  const store = stores.get(who.key) ?? stores.set(who.key, new Map()).get(who.key)!;
  if (ore) store.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(store.get('ssf-ore-pack') ?? '{}'), ...ore, id: who.name }));
}
const editsRoom = (): boolean => player.me === ann;
const around: Around = { editsRoom, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
const at = (): AtCrate => ({ editsRoom, left: () => Infinity, back: noOre() });
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;
function enter(doc: Y.Doc, room = 'home'): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, room);
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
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
/** What a KNITTING MACHINE makes, and what one of an older version left here: a box with the knit in it, of so much yarn. */
function box(id: string, knit: Knit, by = ann): void {
  writeCrate(id, { by, at: 1, opens: [], holds: { kind: FABRIC, parts: noMaterials(), goods: goodsOf(knit), knit } }, { id, kind: 'cargo-crate', pos: { x: 1 + spots++, z: 1 }, rot: 0, movable: true });
  noteCrateCount(id, `${by.name}knitted`, { in: goodsOf(knit), out: noOre() });
}
/** All that stands or lies here. */
const here = (): Crate[] => crates().filter(({ stands }) => stands);
const pile = (): Crate => here().find(isPile)!;
/** What is in it, but for what there is none of. */
const inIt = ({ ore }: Pick<Crate, 'ore'>): SomeOre => Object.fromEntries(Object.entries(ore).filter(([, n]) => n > 0));

let home: Y.Doc;
beforeEach(() => {
  stores.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full');
      stores.get(player.me.key)!.set(key, value);
    },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  takeInPaws(null);
  play(ann, {});
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
});

describe('a box with a knit in it', () => {
  it('is a roll of fabric by itself, that lies where it stood', () => {
    box('crate-a', ISLE);
    box('crate-b', PLAIN, bo);
    tendPiles();
    expect(here().map(({ id, label, ore }) => [id, label.by, label.pile, label.holds, inIt({ ore })])).toEqual([['crate-a', ann, true, undefined, { [isle]: 1 }], ['crate-b', bo, true, undefined, { [plain]: 1 }]]);
    // The room knows what is on them, for whoever comes.
    expect(home.getMap('rolls').toJSON()).toEqual({ [isle]: ISLE, [plain]: PLAIN });
    const before = Y.encodeStateVector(home);
    tendPiles();
    expect(Y.encodeStateVector(home)).toEqual(before);
  });

  it('is one roll, though two who were out of touch both saw to it', () => {
    box('crate-a', ISLE);
    const other = copyOf(home);
    tendPiles();
    enter(other);
    play(bo, {});
    tendPiles();
    meet(home, other);
    for (const doc of [home, other]) {
      enter(doc);
      expect(here().map(inIt)).toEqual([{ [isle]: 1 }]);
    }
  });

  it('stays what it is as a rug, or with a garment in it', () => {
    const [sweater] = readyCuts();
    writeCrate('crate-g', { by: ann, at: 1, opens: [], holds: { kind: GARMENT, parts: noMaterials(), goods: goodsOf(ISLE), garment: { by: ann, cut: sweater, knit: ISLE } } }, { id: 'crate-g', kind: 'cargo-crate', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    noteCrateCount('crate-g', 'p', { in: goodsOf(ISLE), out: noOre() });
    box('crate-r', ISLE);
    writeFurnitureItem({ id: 'crate-r', kind: 'knit-rug', pos: { x: 5, z: 5 }, rot: 0, movable: true });
    tendPiles();
    expect([boxOf(crateOf('crate-g')!)?.kind, isRug('crate-r'), boxOf(crateOf('crate-r')!)?.knit]).toEqual([GARMENT, true, ISLE]);
  });
});

describe('a pile', () => {
  it('begins with one roll out of the pack, and takes others on top, up to ten, and nothing else', async () => {
    play(ann, { iron: 5, [isle]: 1, [plain]: 6, [stripes]: 5 });
    expect(await layDown(isle, beside, at())).toBeNull();
    expect([inIt(pile()), readPack()[isle], limitOf(pile())]).toEqual([{ [isle]: 1 }, 0, PILE_LIMIT]);
    const { id } = pile();
    expect([movable(pile(), 'in', 'iron', at()), movable(pile(), 'in', plain, at())]).toEqual([0, 6]);
    expect([await moveCargo(id, 'in', 'iron', 5, at()), await moveCargo(id, 'in', plain, 6, at()), await moveCargo(id, 'in', stripes, 5, at())]).toEqual([0, 6, 3]);
    expect([oreTotal(pile().ore), readPack()[stripes], readPack().iron, pilesFor(stripes, at())]).toEqual([PILE_LIMIT, 2, 5, []]);
    // The next one begins another pile.
    expect(await layDown(stripes, beside, at())).toBeNull();
    expect([here().length, pilesFor(stripes, at()).map(inIt)]).toEqual([2, [{ [stripes]: 1 }]]);
  });

  it('lies in the bay of a rack, too, and is gone with its last roll', async () => {
    writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 8, z: 8 }, rot: 0, movable: true });
    play(ann, { [isle]: 2 });
    await layDown(isle, () => ({ x: 8, z: 8, bay: 'rack:1' }), at());
    const { id } = pile();
    expect(readAllFurniture().get(id)).toMatchObject({ kind: 'cargo-crate', bay: 'rack:1' });
    await moveCargo(id, 'in', isle, 1, at());
    expect(await moveCargo(id, 'out', isle, 1, at())).toBe(1);
    expect(readAllFurniture().has(id)).toBe(true);
    expect(await moveCargo(id, 'out', isle, 1, at())).toBe(1);
    expect([readAllFurniture().has(id), here(), readPack()[isle]]).toEqual([false, [], 2]);
  });

  it('is gone after a while if somebody who was out of touch has taken the last one', async () => {
    play(ann, { [isle]: 1 });
    await layDown(isle, beside, at(), 1000);
    const { id } = pile();
    noteCrateCount(id, 'other', { in: noOre(), out: { ...noOre(), [isle]: 1 } });
    tendPiles(5000);
    expect(readAllFurniture().has(id)).toBe(true);
    tendPiles(20_000);
    expect(readAllFurniture().has(id)).toBe(false);
  });

  it('is its owner’s, and of whom they let: anybody may lay one on top', async () => {
    play(ann, { [isle]: 1 });
    await layDown(isle, beside, at());
    const { id } = pile();
    play(bo, { [plain]: 1 });
    expect([await moveCargo(id, 'out', isle, 1, at()), await moveCargo(id, 'in', plain, 1, at())]).toEqual([0, 1]);
    expect([await unravel(isle, id, beside), await layOutRoll(isle, id, beside)]).toEqual(['shut', 'shut']);
    play(ann);
    letOpen(id, 'all');
    play(bo);
    expect([await moveCargo(id, 'out', isle, 1, at()), inIt(pile())]).toEqual([1, { [plain]: 1 }]);
  });

  it('is carried in the arms, with all that lies in it, also into another room', async () => {
    play(ann, { [isle]: 2, [plain]: 1 });
    await layDown(isle, beside, at());
    await moveCargo(pile().id, 'in', isle, 1, at());
    await moveCargo(pile().id, 'in', plain, 1, at());
    expect(await pickUp(pile().id, around)).toMatchObject({ kind: 'cargo-crate', crate: { label: { pile: true } } });
    expect(here()).toEqual([]);
    const ship = new Y.Doc();
    enter(ship, 'ship');
    writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
    expect(await setDown(beside, around)).toBeTypeOf('object');
    expect([isPile(pile()), inIt(pile())]).toEqual([true, { [isle]: 2, [plain]: 1 }]);
    tendPiles();
    expect(Object.keys(ship.getMap('rolls').toJSON()).sort()).toEqual([isle, plain].sort());
  });

  it('is a crate, with all of that in it, once a game that knows no piles has put something else in', () => {
    writeCrate('crate-p', { by: ann, at: 1, opens: [], pile: true }, { id: 'crate-p', kind: 'cargo-crate', pos: { x: 3, z: 3 }, rot: 0, movable: true });
    noteCrateCount('crate-p', 'p', { in: { ...noOre(), [isle]: 2 }, out: noOre() });
    expect(isPile(crateOf('crate-p')!)).toBe(true);
    noteCrateCount('crate-p', 'q', { in: { ...noOre(), iron: 2 }, out: noOre() });
    expect([isPile(crateOf('crate-p')!), limitOf(crateOf('crate-p')!) > PILE_LIMIT, inIt(crateOf('crate-p')!)]).toEqual([false, true, { iron: 2, [isle]: 2 }]);
  });

  it('is not what a stall sells out of', async () => {
    play(ann, { [isle]: 1 });
    await layDown(isle, beside, at());
    expect(isStock(pile())).toBe(false);
    expect(isStock({ ...pile(), label: { by: ann, at: 1, opens: [] } })).toBe(true);
  });

  it('is not put down without a roll, or where there is no floor', async () => {
    expect(await layDown(isle, beside, at())).toBe('gone');
    play(ann, { [isle]: 1 });
    expect(await layDown(isle, nowhere, at())).toBe('no floor');
    full = true;
    expect(await layDown(isle, beside, at())).toBe('unsaved');
    full = false;
    arrived = false;
    expect(await layDown(isle, beside, at())).toBe('coming');
    arrived = true;
    expect([here(), readPack()[isle]]).toEqual([[], 1]);
  });
});

describe('what becomes of a roll', () => {
  it('is a rug, or the yarn that it was knitted of, out of the pack or off a pile', async () => {
    play(ann, { [isle]: 3 });
    await layDown(isle, beside, at());
    await moveCargo(pile().id, 'in', isle, 1, at());
    expect(await layOutRoll(isle, null, () => ({ x: 4, z: 4, rot: 1 }))).toBeNull();
    expect([readPack()[isle] ?? 0, pile().ore[isle]]).toEqual([0, 2]);
    expect(await unravel(isle, pile().id, beside)).toBeNull();
    const [rug] = crates().filter(({ id }) => isRug(id));
    expect([boxOf(rug)?.knit, readAllFurniture().get(rug.id)]).toEqual([ISLE, expect.objectContaining({ x: 4, z: 4, rot: 1 })]);
    const yarn = here().find((crate) => !isPile(crate))!;
    expect([inIt(yarn), yarn.label.holds, yarn.label.pile]).toEqual([inIt({ ore: goodsOf(ISLE) }), undefined, undefined]);
    // The last one of the pile.
    expect(await layOutRoll(isle, pile().id, beside)).toBeNull();
    expect([here().filter(isPile), crates().filter(({ id }) => isRug(id)).length]).toEqual([[], 2]);
  });

  it('is refused with a word, and nothing is taken then', async () => {
    const strange: RollKind = 'rollaaaaaaaaaaaa';
    play(ann, { [isle]: 1, [strange]: 1 });
    expect([await unravel(plain, null, beside), await unravel(isle, 'crate-none', beside), await unravel(strange, null, beside), await layOutRoll(strange, null, beside)]).toEqual(['gone', 'gone', 'unknown', 'unknown']);
    expect([await unravel(isle, null, nowhere), await layOutRoll(isle, null, nowhere)]).toEqual(['no floor', 'no floor']);
    full = true;
    expect([await unravel(isle, null, beside), await layOutRoll(isle, null, beside)]).toEqual(['unsaved', 'unsaved']);
    full = false;
    arrived = false;
    expect([await unravel(isle, null, beside), await layOutRoll(isle, null, beside)]).toEqual(['coming', 'coming']);
    arrived = true;
    expect([crates().filter(({ ore }) => oreTotal(ore) > 0), rollsIn(readPack()).length]).toEqual([[], 2]);
    expect([...readAllFurniture()].map(([, { kind }]) => kind)).toEqual(['wall-computer']);
  });

  it('leaves room in a full pack, and takes none there', async () => {
    play(ann, { iron: PACK_LIMIT - 1, [isle]: 1 });
    expect(await unravel(isle, null, beside)).toBeNull();
    expect([oreTotal(readPack()), here().map(inIt)]).toEqual([PACK_LIMIT - 1, [inIt({ ore: goodsOf(ISLE) })]]);
  });
});

it('the rolls that the player has with them: the one in their paws first', () => {
  play(ann, { [isle]: 1, [plain]: 2, iron: 3 });
  expect(ownRolls()).toEqual([isle, plain]);
  takeInPaws(plain);
  expect(ownRolls()).toEqual([plain, isle]);
});
