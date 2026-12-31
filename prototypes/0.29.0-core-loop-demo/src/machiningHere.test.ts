/**
 * ⚙️ At the metal machines (machiningHere.ts): players carry metal there in their paws (blocksHere.ts), whoever puts the last one in
 * cuts it, and the part is in a crate beside it in the end, once, whatever comes in between.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));

import { whyStays, type Around } from './armsHere';
import { blocksIn, blocksInPaws, takeBlocks } from './blocksHere';
import { unitsOf, type ListedCargo } from './cargo';
import type { Named } from './crates';
import { bindCratesDoc, crateOf, crates, noteCrateCount, writeCrate } from './cratesDoc';
import type { FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { inMachine } from './loads';
import { bindLoadsDoc } from './loadsDoc';
import { isLoaded, tendLoads } from './loadsHere';
import { bindMachiningDoc, metalAt, metalJobAt, noteSetUp } from './machiningDoc';
import {
  blocksDown, blocksInMachine, callOffMetal, knowsBy, likeLastTime, mayCallOffMetal, mayCut, metalBlocked, noteMetal, noteSlip, ownMetal, partFor, putBlocks, setUp, slipHere, startCutting, stepDone, stepsOf, stockIn,
  tendMachining, weldUp,
} from './machiningHere';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, type SomeOre } from './ore';
import { skillLevel } from './skillsHere';
import { bindWarehouseDoc } from './warehouseDoc';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let arrived = true;
const T = 1_000_000;

function play(who: Named, ore?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me.key === ann.key;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });
const nowhere: FindSpot = () => null;

function enter(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindLoadsDoc, bindMachiningDoc]) bind(doc);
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
/** A crate on the floor, with that in it. */
function crateWith(id: string, by: Named, cargo: { [kind in 'block' | 'pipe' | 'beam' | 'plate']?: number }, opens: 'all' | Named[] = []): void {
  writeCrate(id, { by, at: 1, opens }, { id, kind: 'cargo-crate', pos: { x: 6 + (spots++) * 2, z: 2 }, rot: 0, movable: true });
  noteCrateCount(id, 'stock', { in: { ...noOre(), ...cargo }, out: noOre() });
}
/** All of a kind that lies in crates, and in machines. */
const allOf = (kind: ListedCargo): number =>
  crates().reduce((sum, { stands, ore }) => sum + (stands ? unitsOf(ore, kind) : 0), 0) + ['lathe', 'mill', 'roller', 'bender'].reduce((sum, id) => sum + unitsOf(inMachine(id), kind), 0);
/** Cut all of it, without looking. */
function cutAll(id: string): void {
  for (let no = metalAt(id)!.stage.step; metalAt(id) && no < stepsOf(metalAt(id)!.job.part); no++) stepDone(id, `metal ${no}`, beside);
}

let home: Y.Doc;
beforeEach(() => {
  vi.restoreAllMocks();
  stores.clear();
  arrived = true;
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => { stores.get(player.me.key)!.set(key, value); },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  play(bo);
  play(ann, {});
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'lathe', kind: 'lathe', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  writeFurnitureItem({ id: 'mill', kind: 'mill', pos: { x: 3, z: 0 }, rot: 0, movable: true });
  writeFurnitureItem({ id: 'roller', kind: 'sheet-roller', pos: { x: 6, z: 0 }, rot: 0, movable: true });
  writeFurnitureItem({ id: 'bender', kind: 'pipe-bender', pos: { x: 9, z: 0 }, rot: 0, movable: true });
  crateWith('crate-ann', ann, { block: 5, pipe: 2 });
  takeBlocks('crate-ann', 0);
});

it('metal blocks are carried in the paws, and are in their crate until they are put into a machine', async () => {
  expect([blocksIn(crateOf('crate-ann')), blocksInPaws(), await putBlocks('lathe', T)]).toEqual([3, null, 'none']);
  takeBlocks('crate-ann', 3);
  expect([blocksInPaws(), unitsOf(crateOf('crate-ann')!.ore, 'block')]).toEqual([{ crate: 'crate-ann', kind: 'block', units: 3 }, 5]);
  // The nozzle takes one of them. The other two stay in the paws.
  expect([partFor('lathe'), await putBlocks('lathe', T)]).toEqual(['nozzle', null]);
  expect([blocksInPaws(), unitsOf(crateOf('crate-ann')!.ore, 'block'), blocksInMachine('lathe'), allOf('block')]).toEqual([{ crate: 'crate-ann', kind: 'block', units: 2 }, 4, 1, 5]);
  expect(metalJobAt('lathe')).toMatchObject({ by: ann, at: T, part: 'nozzle' });
  expect([await putBlocks('lathe', T), setUp('lathe', 'bell'), blocksDown('lathe', beside)]).toEqual(['busy', 'busy', null]);
  // Somebody took the crate away: there is nothing in the paws any more.
  deleteFurnitureItem('crate-ann');
  expect(blocksInPaws()).toBeNull();
});

it('nobody takes blocks out of a crate that is shut for them', () => {
  play(bo);
  expect(blocksIn(crateOf('crate-ann'))).toBe(0);
  takeBlocks('crate-ann', 2);
  expect(blocksInPaws()).toBeNull();
  crateWith('crate-all', ann, { block: 1 }, 'all');
  expect(blocksIn(crateOf('crate-all'))).toBe(1);
});

it('several bring the metal for a large part, and whoever has the last of it cuts it, and has it in the end', async () => {
  expect(setUp('lathe', 'bell')).toBeNull();
  expect(setUp('lathe', 'valve')).toBe('gone');
  takeBlocks('crate-ann', 2);
  expect(await putBlocks('lathe', T)).toBeNull();
  expect([metalJobAt('lathe'), blocksInPaws(), setUp('lathe', 'nozzle'), await startCutting('lathe', true, T)]).toEqual([null, null, 'blocks', 'lacks']);
  play(bo);
  crateWith('crate-bo', bo, { block: 2 });
  takeBlocks('crate-bo', 2);
  expect(await putBlocks('lathe', T)).toBeNull();
  expect(blocksInPaws()).toEqual({ crate: 'crate-bo', kind: 'block', units: 1 });
  expect(metalJobAt('lathe')).toMatchObject({ by: bo, part: 'bell' });
  expect([ownMetal('lathe') !== null, mayCallOffMetal(metalJobAt('lathe')!, false)]).toEqual([true, true]);
  // The machine can't be taken away meanwhile.
  play(ann);
  expect([ownMetal('lathe'), mayCallOffMetal(metalJobAt('lathe')!, false)]).toEqual([null, false]);
  stepDone('lathe', 'x', beside);
  noteMetal('lathe', 'x');
  expect(metalAt('lathe')!.stage).toEqual({ step: 0, metal: '', pipes: 0 });
  play(bo);
  noteMetal('lathe', 'some');
  expect(metalAt('lathe')!.stage).toEqual({ step: 0, metal: 'some', pipes: 0 });
  cutAll('lathe');
  await Promise.resolve();
  expect([metalJobAt('lathe'), isLoaded('lathe'), allOf('bell'), allOf('block')]).toEqual([null, false, 1, 4]);
  expect(crates().filter(({ stands, ore }) => stands && unitsOf(ore, 'bell') > 0).map(({ label: { by, opens } }) => [by, opens])).toEqual([[bo, [ann]]]);
  expect(skillLevel('metalwork')).toBeGreaterThan(5);
});

it('a MILL makes two valves of one block, and what was made without a slip can be made again at once', async () => {
  takeBlocks('crate-ann', 3);
  await putBlocks('mill', T);
  expect([partFor('mill'), knowsBy('valve'), likeLastTime('mill', beside)]).toEqual(['valve', false, false]);
  noteSlip('mill');
  cutAll('mill');
  // (It was with a slip.)
  expect([allOf('valve'), knowsBy('valve')]).toEqual([2, false]);
  await putBlocks('mill', T + 1);
  cutAll('mill');
  expect([allOf('valve'), knowsBy('valve')]).toEqual([4, true]);
  await putBlocks('mill', T + 2);
  expect(likeLastTime('mill', beside)).toBe(true);
  expect([allOf('valve'), allOf('block'), metalJobAt('mill')]).toEqual([6, 2, null]);
  play(bo);
  expect(knowsBy('valve')).toBe(false);
});

it('📜 plates, beams and pipes are carried the same way, and as many panels and tubes come out', async () => {
  crateWith('crate-parts', ann, { plate: 6, beam: 5, pipe: 4 });
  // Metal of the wrong kind stays in the paws.
  takeBlocks('crate-parts', 4, 'beam');
  expect([partFor('roller'), await putBlocks('roller', T), blocksInPaws()?.units]).toEqual(['panel', 'none', 4]);
  takeBlocks('crate-parts', 9, 'plate');
  expect(await putBlocks('roller', T)).toBeNull();
  expect([metalJobAt('roller')?.part, stockIn('roller'), blocksInPaws(), allOf('plate')]).toEqual(['panel', { kind: 'plate', units: 4 }, null, 6]);
  cutAll('roller');
  await Promise.resolve();
  expect([allOf('panel'), allOf('plate'), metalJobAt('roller')]).toEqual([4, 2, null]);
  // What a PIPE BENDER has in it goes for one of the two: for the other it has to come out first.
  takeBlocks('crate-parts', 2, 'beam');
  expect([partFor('bender'), await putBlocks('bender', T), metalJobAt('bender')]).toEqual(['squaretube', null, null]);
  expect([setUp('bender', 'roundtube'), await startCutting('bender', true, T)]).toEqual(['blocks', 'lacks']);
  takeBlocks('crate-parts', 2, 'beam');
  await putBlocks('bender', T);
  cutAll('bender');
  await Promise.resolve();
  expect(setUp('bender', 'roundtube')).toBeNull();
  takeBlocks('crate-parts', 4, 'pipe');
  await putBlocks('bender', T);
  callOffMetal('bender', beside);
  expect([allOf('squaretube'), allOf('beam'), allOf('roundtube'), allOf('pipe')]).toEqual([4, 1, 0, 6]);
  // A machine with metal of another game's choice in it takes nothing else.
  takeBlocks('crate-ann', 2, 'pipe');
  await putBlocks('bender', T);
  noteSetUp('bender', 'squaretube');
  takeBlocks('crate-parts', 1, 'beam');
  expect([await putBlocks('bender', T), blocksDown('bender', beside), await putBlocks('bender', T), stockIn('bender')]).toEqual(['blocks', null, null, { kind: 'beam', units: 1 }]);
});

it('a weld takes a pipe, and says so where there is none', async () => {
  takeBlocks('crate-ann', 1);
  await putBlocks('lathe', T);
  expect(await weldUp('lathe', 'welded', () => true)).toBeNull();
  expect([metalAt('lathe')!.stage.metal, allOf('pipe')]).toEqual(['welded', 1]);
  expect(await weldUp('lathe', 'welded twice', () => true)).toBeNull();
  expect(await weldUp('lathe', 'thrice', () => true)).toBe('lacks');
  expect([metalAt('lathe')!.stage.metal, allOf('pipe')]).toEqual(['welded twice', 0]);
  play(bo);
  expect(await weldUp('lathe', 'x', () => true)).toBe('gone');
});

it('called off, the metal is whole again; and with no floor for its crate, it waits', async () => {
  takeBlocks('crate-ann', 1);
  await putBlocks('lathe', T);
  noteMetal('lathe', 'half');
  callOffMetal('lathe', beside);
  expect([metalJobAt('lathe'), isLoaded('lathe'), allOf('block')]).toEqual([null, false, 5]);
  takeBlocks('crate-ann', 1);
  await putBlocks('lathe', T);
  for (let no = 0; no < stepsOf('nozzle'); no++) stepDone('lathe', 'x', nowhere);
  expect([allOf('nozzle'), metalJobAt('lathe') !== null]).toEqual([0, true]);
  tendMachining(() => nowhere);
  expect(metalBlocked('lathe')).toMatch(/floor/);
  tendMachining(() => beside);
  expect([allOf('nozzle'), metalJobAt('lathe'), metalBlocked('lathe'), allOf('block')]).toEqual([1, null, null, 4]);
});

it('once, also where two games put its crate down while they are out of touch', async () => {
  takeBlocks('crate-ann', 1);
  await putBlocks('lathe', T);
  for (let no = 0; no < stepsOf('nozzle'); no++) stepDone('lathe', 'x', nowhere);
  const away = copyOf(home);
  tendMachining(() => beside);
  enter(away);
  tendMachining(() => beside);
  meet(home, away);
  for (const doc of [home, away]) {
    enter(doc);
    tendMachining(() => beside);
    expect([allOf('nozzle'), allOf('block'), metalJobAt('lathe')]).toEqual([1, 4, null]);
  }
});

it('a machine that is gone gives its metal back, and one in use stays', async () => {
  takeBlocks('crate-ann', 1);
  await putBlocks('mill', T);
  writeFurnitureItem({ id: 'jack', kind: 'pallet-jack', pos: { x: 9, z: 9 }, rot: 0, movable: true });
  expect(whyStays('mill', { ...around, editsRoom: () => true })).toBe('big');
  deleteFurnitureItem('mill');
  tendMachining(() => beside);
  tendLoads(() => beside);
  expect([metalJobAt('mill'), allOf('block'), readAllFurniture().has('mill')]).toEqual([null, 5, false]);
});

it('blocks that are in it are put down by whose they are, or by who edits the room', async () => {
  setUp('lathe', 'bell');
  takeBlocks('crate-ann', 1);
  await putBlocks('lathe', T);
  play(bo);
  expect([mayCut('lathe', false), await startCutting('lathe', false, T)]).toEqual([false, 'lacks']);
  play(ann);
  expect([mayCut('lathe', false), blocksDown('lathe', beside), allOf('block'), blocksInMachine('lathe')]).toEqual([true, null, 5, 0]);
  expect(slipHere()).toBe(1);
  arrived = false;
  expect(setUp('lathe', 'nozzle')).toBe('coming');
});
