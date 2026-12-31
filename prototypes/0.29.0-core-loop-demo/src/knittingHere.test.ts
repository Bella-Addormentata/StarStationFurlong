/**
 * 🧶 At a KNITTING MACHINE (knittingHere.ts): players put spools of yarn on its four places by hand, and take them off again.
 * What it knits is made of those, comes out in a box, once, whoever is there, and lies as a rug and is rolled up again with
 * nothing of it lost.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { pickUp, setDown, whyStays, type Around } from './armsHere';
import { armsWords } from './arms';
import { tendSkills } from './benchHere';
import { boxOf, isPile, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, writeCrate } from './cratesDoc';
import { isRug, letOpen, mayPutOut, moveCargo, newCrate, putOutAgain, type AtCrate, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { NO_YARNS, type YarnNo } from './knit';
import { COLOURS, KNITS } from './knitTestKit';
import { KNIT_MS, goodsOf } from './knitting';
import { callOffKnit, knitBlocked, mayCallOffKnit, putSpool, startKnitting, takeSpool, tendKnitting } from './knittingHere';
import { onMachine } from './knitterState';
import { bindKnittingDoc, boxesInMachines, knittingAt, noteKnitting } from './knittingDoc';
import { bindLoadsDoc, loadOf } from './loadsDoc';
import { isLoaded, tendLoads } from './loadsHere';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, oreTotal, type SomeOre } from './ore';
import { readPack } from './orePack';
import { layOutRoll, tendPiles, unravel } from './pilesHere';
import { knitOn, rollOf } from './rolls';
import { bindWarehouseDoc } from './warehouseDoc';
import { plain, type YarnKind } from './yarn';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const [PLAIN, , ISLE] = KNITS;
const [WHITE, RUST, BLUE, BLACK] = COLOURS;
const stores = new Map<string, Map<string, string>>();
let [full, arrived] = [false, true];
const T = 1_000_000;

function play(who: Named, ore?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me.key === ann.key;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
const at: AtCrate = { editsRoom: edits, left: () => Infinity, back: noOre() };
/** A roll of PLAIN in white. (Of the yarns that are not in it, it says no more than that they are white, too.) */
const PLAIN_WHITE = { ...PLAIN, yarns: [WHITE, WHITE, WHITE, WHITE] } as const;
const WOVEN = rollOf(PLAIN_WHITE);
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;
const tend = (now = T, find = beside): string[] => tendKnitting(() => find, now);
/** Put yarn on the machine, each on the next place. */
async function load(...kinds: YarnKind[]): Promise<void> {
  for (const [no, kind] of kinds.entries()) expect(await putSpool('knitter', no as YarnNo, kind, edits())).toBeNull();
}
/** The pile that lies here. */
const roll = () => crates().find((crate) => crate.stands && isPile(crate))!;

function enter(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindKnittingDoc(doc);
  bindLoadsDoc(doc);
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

let home: Y.Doc;
beforeEach(() => {
  vi.restoreAllMocks();
  stores.clear();
  [full, arrived] = [false, true];
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full');
      stores.get(player.me.key)!.set(key, value);
    },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  play(ann, { [WHITE]: 9, [RUST]: 2, [BLUE]: 2, [BLACK]: 1 });
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'knitter', kind: 'knitting-machine', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  tend();
});

it('has what players put on it by hand, and gives that back', async () => {
  expect(onMachine('knitter')).toEqual({ places: NO_YARNS, spools: noOre() });
  expect(await putSpool('knitter', 2, RUST, true)).toBeNull();
  expect(onMachine('knitter')).toEqual({ places: [null, null, RUST, null], spools: { ...noOre(), [RUST]: 2 } });
  expect([readPack()[RUST], isLoaded('knitter')]).toEqual([0, true]);
  // It holds as much of one as two rolls take. Of what is on already more goes on, up to that.
  expect(await putSpool('knitter', 0, WHITE, true)).toBeNull();
  expect([onMachine('knitter').spools[WHITE], readPack()[WHITE]]).toEqual([8, 1]);
  expect(await putSpool('knitter', 0, WHITE, true)).toBe('enough');
  // Another one there: what was on it is in the pack again.
  expect(await putSpool('knitter', 0, BLUE, true)).toBeNull();
  expect(onMachine('knitter').places).toEqual([BLUE, null, RUST, null]);
  expect([readPack()[WHITE], readPack()[BLUE]]).toEqual([9, 0]);
  expect(await takeSpool('knitter', 0, true)).toBeNull();
  expect(await takeSpool('knitter', 2, true)).toBeNull();
  expect(await takeSpool('knitter', 2, true)).toBe('none');
  expect(onMachine('knitter')).toEqual({ places: NO_YARNS, spools: noOre() });
  expect(readPack()).toMatchObject({ [WHITE]: 9, [RUST]: 2, [BLUE]: 2 });
  expect([isLoaded('knitter'), await putSpool('knitter', 1, plain('gold'), true)]).toEqual([false, 'none']);
});

it('the same yarn can be on two places, and is there once', async () => {
  await load(WHITE, WHITE);
  expect(onMachine('knitter')).toEqual({ places: [WHITE, WHITE, null, null], spools: { ...noOre(), [WHITE]: 8 } });
  expect(await takeSpool('knitter', 0, true)).toBeNull();
  expect([onMachine('knitter').spools[WHITE], onMachine('knitter').places]).toEqual([8, [null, WHITE, null, null]]);
  expect(await takeSpool('knitter', 1, true)).toBeNull();
  expect(readPack()[WHITE]).toBe(9);
});

it('several load it together: each takes off again what is on it, and a stranger does not', async () => {
  await load(WHITE);
  play(bo, { [BLACK]: 1 });
  expect(await takeSpool('knitter', 0, false)).toBe('shut');
  expect(await putSpool('knitter', 0, BLACK, false)).toBe('shut');
  expect(await putSpool('knitter', 1, BLACK, false)).toBeNull();
  // (They loaded it, too, now.)
  expect(await takeSpool('knitter', 0, false)).toBeNull();
  expect(readPack()[WHITE]).toBe(8);
  play(ann);
  expect(onMachine('knitter').places).toEqual([null, BLACK, null, null]);
});

it('two who put something on the same place without having heard of each other both see it on it', async () => {
  const other = copyOf(home);
  await putSpool('knitter', 0, RUST, true);
  enter(other);
  play(bo, { [BLACK]: 1 });
  await putSpool('knitter', 0, BLACK, false);
  meet(home, other);
  enter(home);
  expect(onMachine('knitter').spools).toEqual({ ...noOre(), [RUST]: 2, [BLACK]: 1 });
  expect([...onMachine('knitter').places].sort()).toEqual([BLACK, RUST, null, null].sort());
});

it('is not taken away with yarn on it, and if it is gone after all that stands there in a crate', async () => {
  await load(WHITE);
  expect(whyStays('knitter', { ...around, editsRoom: () => true })).toBe('big');
  const box = loadOf('knitter');
  // (It is in the machine: nobody can put it out.)
  expect(mayPutOut(crateOf(box)!, true)).toBe(false);
  deleteFurnitureItem('knitter');
  tendLoads(() => beside);
  tendLoads(() => beside);
  expect(crates().filter(({ stands }) => stands)).toEqual([expect.objectContaining({ id: box, ore: { ...noOre(), [WHITE]: 8 } })]);
});

it('takes the spools that are on it, and knits by itself', async () => {
  await load(WHITE, RUST, BLUE, BLACK);
  expect(await startKnitting('knitter', ISLE, T)).toBeNull();
  expect(onMachine('knitter')).toEqual({ places: [WHITE, RUST, BLUE, null], spools: { ...noOre(), [WHITE]: 7, [RUST]: 1, [BLUE]: 1, [BLACK]: 0 } });
  expect([await putSpool('knitter', 3, WHITE, true), await takeSpool('knitter', 0, true)]).toEqual(['busy', 'busy']);
  expect(knittingAt('knitter')).toMatchObject({ by: ann, at: T, knit: ISLE });
  // All that is in its box, which nobody can put out as long as it is in the machine.
  const box = knittingAt('knitter')!.box;
  expect(crateOf(box)).toMatchObject({ ore: goodsOf(ISLE), stands: false });
  expect([...boxesInMachines()]).toEqual([box]);
  expect(mayPutOut(crateOf(box)!, true)).toBe(false);
  expect(await startKnitting('knitter', PLAIN, T)).toBe('busy');
  expect(tend(T + KNIT_MS - 1)).toEqual([]);
  expect(knittingAt('knitter')).not.toBeNull();
  // Done: the box is there, and Ann hears of it once.
  expect(tend(T + KNIT_MS)).toEqual([expect.stringMatching(/FAIR ISLE is knitted/)]);
  expect(knittingAt('knitter')).toBeNull();
  expect(tend(T + KNIT_MS + 2)).toEqual([]);
  // 🧶 A roll of fabric, that lies there as the first of a pile.
  expect(crateOf(box)).toMatchObject({ stands: true, ore: { ...noOre(), [rollOf(ISLE)]: 1 }, label: { by: ann, pile: true } });
  expect([oreTotal(crateOf(box)!.ore), crateOf(box)!.label.holds, knitOn(rollOf(ISLE))]).toEqual([1, undefined, ISLE]);
  // (It is not for the skills of who makes machines.)
  expect(tendSkills()).toEqual([]);
});

it('says why nothing is begun, and takes nothing then', async () => {
  expect(await startKnitting('computer', PLAIN)).toBe('gone');
  expect(await startKnitting('nothing', PLAIN)).toBe('gone');
  expect(await startKnitting('knitter', PLAIN)).toBe('lacks');
  await load(WHITE, RUST, BLUE);
  const before = onMachine('knitter');
  expect(await startKnitting('knitter', ISLE)).toBe('lacks');
  full = true;
  expect(await startKnitting('knitter', PLAIN)).toBe('unsaved');
  expect(await takeSpool('knitter', 0, true)).toBe('unsaved');
  full = false;
  bindModuleBuildDoc(home, '');
  expect(await startKnitting('knitter', PLAIN)).toBe('coming');
  bindModuleBuildDoc(home, 'home');
  expect([onMachine('knitter'), knittingAt('knitter'), crates().filter(({ stands }) => stands)]).toEqual([before, null, []]);
});

it('a visitor may use it, and whoever is there puts their roll down', async () => {
  // (Whoever put the yarn on may open the box, too.)
  await load(WHITE);
  await takeSpool('knitter', 0, true);
  play(bo, { [WHITE]: 4 });
  await load(WHITE);
  expect(await startKnitting('knitter', PLAIN, T)).toBeNull();
  tend(T);
  play(ann);
  expect([mayCallOffKnit(knittingAt('knitter')!, true), mayCallOffKnit(knittingAt('knitter')!, false)]).toEqual([true, false]);
  tend(T + KNIT_MS);
  expect(roll()).toMatchObject({ stands: true, label: { by: bo } });
  // It is Bo's: Ann can't have it before they let her.
  expect(await moveCargo(roll().id, 'out', WOVEN, 1, at)).toBe(0);
  play(bo);
  expect(tend(T + KNIT_MS)).toEqual([]);
  letOpen(roll().id, 'all');
  play(ann);
  expect(await moveCargo(roll().id, 'out', WOVEN, 1, at)).toBe(1);
  expect([readPack()[WOVEN], roll()]).toEqual([1, undefined]);
});

it('two who were out of touch as it was done put down one box, and nothing is there twice', async () => {
  await load(WHITE);
  await startKnitting('knitter', PLAIN, T);
  const other = copyOf(home);
  tend(T + KNIT_MS);
  enter(other);
  tend(T + KNIT_MS + 50);
  meet(home, other);
  enter(home);
  expect(crates().filter(({ stands }) => stands)).toHaveLength(1);
  expect([roll().ore[WOVEN], oreTotal(roll().ore)]).toEqual([1, 1]);
  expect(knittingAt('knitter')).toBeNull();
});

it('waits where there is no floor for its box', async () => {
  await load(WHITE);
  await startKnitting('knitter', PLAIN, T);
  tend(T + KNIT_MS, nowhere);
  expect(knitBlocked('knitter')).toMatch(/no free floor/);
  expect(knittingAt('knitter')).not.toBeNull();
  tend(T + KNIT_MS + 1);
  expect([knitBlocked('knitter'), knittingAt('knitter'), roll().stands]).toEqual([null, null, true]);
});

it('called off, or with its machine gone, what it is made of is in a crate again', async () => {
  await load(WHITE);
  await startKnitting('knitter', PLAIN, T);
  const box = knittingAt('knitter')!.box;
  // Nobody carries it away meanwhile.
  expect(whyStays('knitter', around)).toBe('big');
  callOffKnit('knitter', beside);
  expect(knittingAt('knitter')).toBeNull();
  expect(crateOf(box)).toMatchObject({ stands: true, ore: goodsOf(PLAIN) });
  expect(boxOf(crateOf(box)!)).toBeFalsy();
  await load(WHITE);
  await startKnitting('knitter', PLAIN, T);
  const second = knittingAt('knitter')!.box;
  deleteFurnitureItem('knitter');
  tend(T, nowhere);
  expect(knittingAt('knitter')).toBeNull();
  // (Put away, for want of floor: they can have it out again.)
  expect(crateOf(second)).toMatchObject({ stands: false, ore: goodsOf(PLAIN) });
  expect(mayPutOut(crateOf(second)!, false)).toBe(true);
});

it('a roll lies as a rug, and is the same roll once it is rolled up', async () => {
  await load(...COLOURS);
  await startKnitting('knitter', ISLE, T);
  tend(T + KNIT_MS);
  const [pile, kind] = [roll().id, rollOf(ISLE)];
  expect(await layOutRoll(kind, pile, nowhere)).toBe('no floor');
  expect(await layOutRoll(kind, pile, () => ({ x: 3, z: 4, rot: 1 }))).toBeNull();
  const [[id, rug]] = [...readAllFurniture()].filter(([, piece]) => piece.kind === 'knit-rug');
  expect(rug).toMatchObject({ x: 3, z: 4, rot: 1, movable: true });
  expect([isRug(id), crateOf(id)!.stands, boxOf(crateOf(id)!)?.knit?.name, readAllFurniture().has(pile)]).toEqual([true, false, 'FAIR ISLE', false]);
  expect(await layOutRoll(kind, pile, beside)).toBe('gone');
  // It is a part of the room: whose it is can't take it out of a room that isn't theirs to change.
  expect([mayPutOut(crateOf(id)!, true), mayPutOut(crateOf(id)!, false)]).toEqual([true, false]);
  expect(whyStays(id, around)).toBe('fixed');
  // Nor is it taken for an empty crate of theirs.
  expect((newCrate(beside) as { id: string }).id).not.toBe(id);
  expect(putOutAgain(id, beside)).toEqual({ id });
  tendPiles();
  expect(isRug(id)).toBe(false);
  expect(roll()).toMatchObject({ id, stands: true, ore: { ...noOre(), [kind]: 1 }, label: { pile: true } });
});

it('goes along in the arms, and into another room, with what is on it', async () => {
  await load(WHITE);
  await startKnitting('knitter', PLAIN, T);
  tend(T + KNIT_MS);
  const held = await pickUp(roll().id, around);
  expect(typeof held === 'object' && armsWords(held)).toBe('a pile of fabric');
  const ship = new Y.Doc();
  enter(ship);
  bindModuleBuildDoc(ship, 'ship');
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  const down = await setDown(beside, around);
  expect(typeof down).toBe('object');
  tendPiles();
  expect([roll().ore[WOVEN], ship.getMap('rolls').get(WOVEN)]).toEqual([1, PLAIN_WHITE]);
});

it('unraveled it is a crate with the yarn in it', async () => {
  await load(...COLOURS);
  await startKnitting('knitter', ISLE, T);
  tend(T + KNIT_MS);
  expect(await unravel(rollOf(ISLE), roll().id, beside)).toBeNull();
  expect(roll()).toBeUndefined();
  const [crate, ...others] = crates().filter(({ stands, ore }) => stands && oreTotal(ore) > 0);
  expect(others).toEqual([]);
  expect(crate.ore).toMatchObject(goodsOf(ISLE));
  expect([crate.label.holds, oreTotal(crate.ore)]).toEqual([undefined, oreTotal(goodsOf(ISLE))]);
});

it('a box whose record says nothing sensible of a knit stays shut', () => {
  writeCrate('crate-odd', { by: ann, at: 1, opens: [], holds: { kind: 'fabric', parts: { beam: 1, plate: 0, insulation: 0, copper: 0 } } }, { id: 'crate-odd', kind: 'cargo-crate', pos: { x: 1, z: 1 }, rot: 0, movable: true });
  expect(oreTotal(crateOf('crate-odd')!.ore)).toBe(0);
  noteKnitting('knitter', { by: ann, at: T, box: 'crate-gone', knit: PLAIN });
  tend(T + KNIT_MS);
  expect(knittingAt('knitter')).toBeNull();
});
