/**
 * 🧶 At a KNITTING MACHINE (knittingHere.ts): what it knits is made of what the player has in their pack, comes out in a
 * box, once, whoever is there, and lies as a rug and is rolled up again with nothing of it lost.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
/** The CO₂ in the tanks outside. */
const tanks = vi.hoisted(() => ({ co2: 0 }));
vi.mock('./co2Here', () => ({ co2Here: () => tanks.co2, takeCo2: (units: number) => tanks.co2 >= units && ((tanks.co2 -= units), true) }));

import { pickUp, setDown, whyStays, type Around } from './armsHere';
import { armsWords } from './arms';
import { takeApartBox, tendSkills, unpack, whyShut } from './benchHere';
import { boxOf, type Named } from './crates';
import { bindCratesDoc, crateOf, crates, writeCrate } from './cratesDoc';
import { isRug, letOpen, mayPutOut, newCrate, putOutAgain, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { YARNS_AT_FIRST, dyed, type Yarns } from './knit';
import { KNITS } from './knitTestKit';
import { KNIT_MS, PATTERNS, goodsOf } from './knitting';
import { callOffKnit, knitBlocked, mayCallOffKnit, startKnitting, tendKnitting } from './knittingHere';
import { bindKnittingDoc, boxesInMachines, knittingAt, loadYarns, noteKnitting, yarnsOn } from './knittingDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, oreTotal, type OreCount } from './ore';
import { readPack } from './orePack';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const [PLAIN, , ISLE] = KNITS;
const stores = new Map<string, Map<string, string>>();
let [full, arrived] = [false, true];
const T = 1_000_000;

function play(who: Named, ore?: Partial<OreCount>): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me.key === ann.key;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;
const tend = (now = T, find = beside): string[] => tendKnitting(() => find, now);
const roll = () => crates().find(({ label }) => label.holds?.knit)!;

function enter(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  bindMovesDoc(doc);
  bindWarehouseDoc(doc);
  bindKnittingDoc(doc);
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
  [full, arrived, tanks.co2] = [false, true, 5];
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full');
      stores.get(player.me.key)!.set(key, value);
    },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  play(ann, { cotton: 9, iron: 2, copper: 2 });
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'knitter', kind: 'knitting-machine', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  tend();
});

it('takes the cotton and the ores out of the pack, and CO₂ for black, and knits by itself', async () => {
  expect(await startKnitting('knitter', ISLE, T)).toBeNull();
  expect(readPack()).toEqual({ ...noOre(), cotton: 5, iron: 1, copper: 1 });
  expect(tanks.co2).toBe(4);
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
  expect(crateOf(box)).toMatchObject({ stands: true, ore: goodsOf(ISLE), label: { by: ann, holds: { kind: 'fabric', knit: ISLE } } });
  expect(boxOf(crateOf(box)!)?.knit).toEqual(ISLE);
  // (It is not for the skills of who makes machines.)
  expect(tendSkills()).toEqual([]);
});

it('is loaded with yarn that stays on it, for whoever comes next and in every game', async () => {
  expect(yarnsOn('knitter')).toEqual(YARNS_AT_FIRST);
  const chosen: Yarns = ['gold', 'white', 'white', 'violet'];
  loadYarns('knitter', chosen);
  const other = copyOf(home);
  enter(other);
  expect([yarnsOn('knitter'), yarnsOn('another'), knittingAt('knitter'), knittingAt('yarns:knitter')]).toEqual([chosen, YARNS_AT_FIRST, null, null]);
  expect(yarnsOn('knitter')).toBe(yarnsOn('knitter'));
  // What others write there is four colors, or nothing.
  other.getMap('knitting').set('yarns:knitter', ['gold', 'mud', 'white', 'white']);
  expect(yarnsOn('knitter')).toEqual(YARNS_AT_FIRST);
  // And it takes what those are made of.
  play(ann, { cotton: 9, gold: 1, cobalt: 1, copper: 2 });
  expect(await startKnitting('knitter', dyed(PATTERNS[2], chosen), T)).toBeNull();
  expect([readPack().gold, readPack().cobalt, readPack().copper]).toEqual([0, 0, 2]);
});

it('says why nothing is begun, and takes nothing then', async () => {
  const before = readPack();
  expect(await startKnitting('computer', PLAIN)).toBe('gone');
  expect(await startKnitting('nothing', PLAIN)).toBe('gone');
  tanks.co2 = 0;
  expect(await startKnitting('knitter', ISLE)).toBe('no co2');
  play(ann, { cotton: 3 });
  expect(await startKnitting('knitter', PLAIN)).toBe('lacks');
  play(ann, before);
  full = true;
  expect(await startKnitting('knitter', PLAIN)).toBe('unsaved');
  full = false;
  arrived = false;
  expect(await startKnitting('knitter', PLAIN)).toBe('coming');
  arrived = true;
  expect([readPack(), knittingAt('knitter'), crates()]).toEqual([before, null, []]);
});

it('a visitor may use it, and whoever is there puts their box down', async () => {
  play(bo, { cotton: 4 });
  expect(await startKnitting('knitter', PLAIN, T)).toBeNull();
  tend(T);
  play(ann);
  expect([mayCallOffKnit(knittingAt('knitter')!, true), mayCallOffKnit(knittingAt('knitter')!, false)]).toEqual([true, false]);
  tend(T + KNIT_MS);
  expect(roll()).toMatchObject({ stands: true, label: { by: bo } });
  // It is Bo's: Ann can't unpack it before they let her.
  expect(whyShut(roll(), around)).toBe('shut');
  play(bo);
  expect(tend(T + KNIT_MS)).toEqual([]);
  expect(whyShut(roll(), around)).toBe('not yours');
  letOpen(roll().id, 'all');
  play(ann);
  expect(whyShut(roll(), around)).toBeNull();
});

it('two who were out of touch as it was done put down one box, and nothing is there twice', async () => {
  await startKnitting('knitter', PLAIN, T);
  const other = copyOf(home);
  tend(T + KNIT_MS);
  enter(other);
  tend(T + KNIT_MS + 50);
  meet(home, other);
  enter(home);
  expect(crates()).toHaveLength(1);
  expect(roll()).toMatchObject({ stands: true, ore: goodsOf(PLAIN) });
  expect(knittingAt('knitter')).toBeNull();
});

it('waits where there is no floor for its box', async () => {
  await startKnitting('knitter', PLAIN, T);
  tend(T + KNIT_MS, nowhere);
  expect(knitBlocked('knitter')).toMatch(/no free floor/);
  expect(knittingAt('knitter')).not.toBeNull();
  tend(T + KNIT_MS + 1);
  expect([knitBlocked('knitter'), knittingAt('knitter'), roll().stands]).toEqual([null, null, true]);
});

it('called off, or with its machine gone, what it is made of is in a crate again', async () => {
  await startKnitting('knitter', PLAIN, T);
  const box = knittingAt('knitter')!.box;
  // Nobody carries it away meanwhile.
  expect(whyStays('knitter', around)).toBe('big');
  callOffKnit('knitter', beside);
  expect(knittingAt('knitter')).toBeNull();
  expect(crateOf(box)).toMatchObject({ stands: true, ore: goodsOf(PLAIN) });
  expect(boxOf(crateOf(box)!)).toBeFalsy();
  await startKnitting('knitter', PLAIN, T);
  const second = knittingAt('knitter')!.box;
  deleteFurnitureItem('knitter');
  tend(T, nowhere);
  expect(knittingAt('knitter')).toBeNull();
  // (Put away, for want of floor: they can have it out again.)
  expect(crateOf(second)).toMatchObject({ stands: false, ore: goodsOf(PLAIN) });
  expect(mayPutOut(crateOf(second)!, false)).toBe(true);
});

it('a roll lies as a rug under its own name, and is the same roll once it is rolled up', async () => {
  await startKnitting('knitter', ISLE, T);
  tend(T + KNIT_MS);
  const { id, label } = roll();
  expect(await unpack(id, nowhere, around)).toBe('no floor');
  expect(await unpack(id, () => ({ x: 3, z: 4, rot: 1 }), around)).toEqual({ id, kind: 'knit-rug' });
  expect(readAllFurniture().get(id)).toMatchObject({ kind: 'knit-rug', x: 3, z: 4, rot: 1, movable: true });
  expect([isRug(id), crateOf(id)!.stands, boxOf(crateOf(id)!)?.knit?.name]).toEqual([true, false, 'FAIR ISLE']);
  expect(await unpack(id, beside, around)).toBe('gone');
  // It is a part of the room: whose it is can't take it out of a room that isn't theirs to change.
  expect([mayPutOut(crateOf(id)!, true), mayPutOut(crateOf(id)!, false)]).toEqual([true, false]);
  expect(whyStays(id, around)).toBe('fixed');
  // Nor is it taken for an empty crate of theirs.
  expect((newCrate(beside) as { id: string }).id).not.toBe(id);
  expect(putOutAgain(id, beside)).toEqual({ id });
  expect(isRug(id)).toBe(false);
  expect(roll()).toMatchObject({ id, stands: true, ore: goodsOf(ISLE), label: { holds: label.holds } });
});

it('goes along in the arms, and into another room', async () => {
  await startKnitting('knitter', PLAIN, T);
  tend(T + KNIT_MS);
  const held = await pickUp(roll().id, around);
  expect(typeof held === 'object' && armsWords(held)).toBe('a roll of fabric in its box');
  const ship = new Y.Doc();
  enter(ship);
  bindModuleBuildDoc(ship, 'ship');
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  const down = await setDown(beside, around);
  expect(typeof down).toBe('object');
  expect(boxOf(roll())?.knit).toEqual(PLAIN);
});

it('unraveled it is a crate with the cotton and the ores in it', async () => {
  await startKnitting('knitter', ISLE, T);
  tend(T + KNIT_MS);
  const { id } = roll();
  expect(await takeApartBox(id)).toBeNull();
  expect(crateOf(id)).toMatchObject({ stands: true, ore: goodsOf(ISLE) });
  expect(crateOf(id)!.label.holds).toBeUndefined();
});

it('a box whose record says nothing sensible of a knit stays shut', () => {
  writeCrate('crate-odd', { by: ann, at: 1, opens: [], holds: { kind: 'fabric', parts: { beam: 1, plate: 0, insulation: 0, copper: 0 } } }, { id: 'crate-odd', kind: 'cargo-crate', pos: { x: 1, z: 1 }, rot: 0, movable: true });
  expect(oreTotal(crateOf('crate-odd')!.ore)).toBe(0);
  noteKnitting('knitter', { by: ann, at: T, box: 'crate-gone', knit: PLAIN });
  tend(T + KNIT_MS);
  expect(knittingAt('knitter')).toBeNull();
});
