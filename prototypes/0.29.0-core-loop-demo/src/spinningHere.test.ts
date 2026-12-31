/**
 * 🧵 At a SPINNING MACHINE (spinningHere.ts): players put raw materials in by hand, several of them together, with a recipe
 * or without one. It makes yarn of those, once, whoever is there, and what somebody found that way is a recipe of theirs.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));
vi.mock('./armsTab', () => ({ hasArms: () => true }));
/** What is in the tanks outside. */
const tanks = vi.hoisted(() => ({ co2: 0, wh: 0 }));
vi.mock('./co2Here', () => ({ co2Here: () => tanks.co2, takeCo2: (units: number) => tanks.co2 >= units && ((tanks.co2 -= units), true) }));
vi.mock('./hydrogenHere', () => ({ hydrogenHere: () => tanks.wh, takeHydrogen: (wh: number) => tanks.wh >= wh && ((tanks.wh -= wh), true) }));

import { whyStays, type Around } from './armsHere';
import type { Named } from './crates';
import { bindCratesDoc, crateOf, crates } from './cratesDoc';
import { mayPutOut, type FindSpot } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { bindKnittingDoc } from './knittingDoc';
import { inMachine } from './loads';
import { bindLoadsDoc, loadOf } from './loadsDoc';
import { isLoaded, tendLoads } from './loadsHere';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf, type SomeOre } from './ore';
import { readPack } from './orePack';
import { spinnerState } from './spinnerState';
import { NO_GAS, SPOOL_MS, asSpin, isReady, mixOf, partSpun, solidsOf } from './spinning';
import { bindSpinningDoc, spinAt } from './spinningDoc';
import { chooseRecipe, isNewYarn, mayStart, putAllIn, putStuff, startSpinning, stuffHere, takeStuff, takeYarn, tendSpinning, yarnDown } from './spinningHere';
import { inPaws } from './spoolHere';
import { bindWarehouseDoc } from './warehouseDoc';
import { COTTON_YARNS, STRETCHY_YARNS, plain, spun } from './yarn';
import { MOST_FOUND, foundYarns, isKnownYarn, noteFound } from './yarnsFound';

const [ann, bo] = ['Ann', 'Bo'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
let [full, arrived] = [false, true];
const T = 1_000_000;
const [RUST, BLUE] = [COTTON_YARNS[1], COTTON_YARNS[4]];

function play(who: Named, ore?: SomeOre): void {
  player.me = who;
  if (!stores.has(who.key)) stores.set(who.key, new Map());
  if (ore) stores.get(who.key)!.set('ssf-ore-pack', JSON.stringify({ ...JSON.parse(stores.get(who.key)!.get('ssf-ore-pack') ?? '{}'), ...oreOf(ore), id: who.name }));
}
const edits = (): boolean => player.me.key === ann.key;
const around: Around = { editsRoom: edits, inUse: () => false, kept: () => null, barred: () => false, left: () => Infinity, isAt: () => false };
let spots = 0;
const beside: FindSpot = () => ({ x: 20 + (spots++) * 2, z: 2 });

function enter(doc: Y.Doc): void {
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  for (const bind of [bindCratesDoc, bindMovesDoc, bindWarehouseDoc, bindKnittingDoc, bindSpinningDoc, bindLoadsDoc]) bind(doc);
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
const mix = () => spinnerState('spinner').mix;

let home: Y.Doc;
beforeEach(() => {
  vi.restoreAllMocks();
  stores.clear();
  [full, arrived, tanks.co2, tanks.wh] = [false, true, 9, 5_000];
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stores.get(player.me.key)?.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('full');
      stores.get(player.me.key)!.set(key, value);
    },
    removeItem: (key: string) => stores.get(player.me.key)?.delete(key),
  });
  setRoomStateArrivedCheck(() => arrived);
  play(ann, { cotton: 9, iron: 3, silica: 1, copper: 1 });
  home = new Y.Doc();
  enter(home);
  writeFurnitureItem({ id: 'computer', kind: 'wall-computer', pos: { x: 0, z: 5 }, rot: 0, movable: false });
  writeFurnitureItem({ id: 'spinner', kind: 'spinning-machine', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  tendSpinning(T);
});

it('takes what its recipe needs and no more, out of the packs of several, and spins once all is in', async () => {
  expect(chooseRecipe('spinner', BLUE.needs)).toBeNull();
  expect(spinnerState('spinner').needs).toEqual(BLUE.needs);
  expect(await putStuff('spinner', 'cotton', 1)).toBeNull();
  expect(await putStuff('spinner', 'iron', 1)).toBe('enough');
  expect(await putAllIn('spinner')).toBeNull();
  expect(mix()).toEqual({ cotton: 4, silica: 1, copper: 1 });
  expect(readPack()).toMatchObject({ cotton: 5, silica: 0, copper: 0, iron: 3 });
  expect(await startSpinning('spinner', true, T)).toBe('lacks');
  // Bo has the last of it.
  play(bo, { anorthite: 2 });
  expect(await putStuff('spinner', 'silica', 1)).toBe('enough');
  expect(await putAllIn('spinner')).toBeNull();
  expect([readPack().anorthite, isReady(mix(), BLUE.needs)]).toEqual([1, true]);
  expect(await putAllIn('spinner')).toBe('none');
  expect(await startSpinning('spinner', false, T)).toBeNull();
  expect(spinAt('spinner')).toMatchObject({ by: bo, at: T, mix: BLUE.needs });
  // Nobody puts anything in or takes anything out meanwhile, nor the machine away.
  expect([await putStuff('spinner', 'cotton', 1), await takeStuff('spinner', 'cotton', 1, true), chooseRecipe('spinner', null), await startSpinning('spinner', true, T)]).toEqual(['busy', 'busy', 'busy', 'busy']);
  expect(whyStays('spinner', { ...around, editsRoom: () => true })).toBe('big');
  tendSpinning(T);
  expect(tendSpinning(T + 4 * SPOOL_MS - 1)).toEqual([]);
  expect(tendSpinning(T + 4 * SPOOL_MS)).toEqual([expect.stringMatching(/4 spools of Egyptian blue cotton yarn are spun\. They are in the SPINNING MACHINE/)]);
  expect(tendSpinning(T + 4 * SPOOL_MS + 1)).toEqual([]);
  expect(spinnerState('spinner')).toMatchObject({ run: null, made: { yarn: BLUE.yarn, spools: 4 }, needs: BLUE.needs, mix: {} });
  expect(await putStuff('spinner', 'cotton', 1)).toBe('yarn');
  // Whoever put something in may take it: it is in their fox's paws then, and the machine is ready for more.
  play(ann);
  expect(await takeYarn('spinner', false)).toBeNull();
  expect([readPack()[BLUE.yarn], inPaws(), isLoaded('spinner')]).toEqual([4, BLUE.yarn, false]);
  expect(await takeYarn('spinner', false)).toBe('none');
  expect(await putStuff('spinner', 'cotton', 1)).toBeNull();
  expect(mix()).toEqual({ cotton: 1 });
});

it('gives back what is in it to those who put something in, and to who edits the room', async () => {
  play(bo, { cotton: 2, iron: 1 });
  await putStuff('spinner', 'cotton', 2);
  play({ key: 'cy-key', name: 'Cy' });
  expect([await takeStuff('spinner', 'cotton', 1, false), mayStart('spinner', false), await startSpinning('spinner', false, T)]).toEqual(['shut', false, 'shut']);
  play(ann);
  expect(await takeStuff('spinner', 'cotton', 1, true)).toBeNull();
  expect([readPack().cotton, mix()]).toEqual([10, { cotton: 1 }]);
  play(bo);
  expect(await takeStuff('spinner', 'cotton', 5, false)).toBeNull();
  expect([await takeStuff('spinner', 'cotton', 1, false), mix(), readPack().cotton]).toEqual(['none', {}, 1]);
});

it('has valves for CO₂ and hydrogen, and takes those out of the tanks as it begins', async () => {
  const { needs, yarn } = STRETCHY_YARNS[0];
  chooseRecipe('spinner', needs);
  expect(await putAllIn('spinner')).toBeNull();
  expect([mix(), tanks.co2, tanks.wh]).toEqual([{ co2: 4, hydrogen: 4 }, 9, 5_000]);
  // (What a valve is open for is no more to be had, though it is in the tanks yet.)
  expect([stuffHere('co2', mix()), stuffHere('hydrogen', mix()), stuffHere('hydrogen', {})]).toEqual([5, 6, 10]);
  expect(await takeStuff('spinner', 'co2', 1, false)).toBeNull();
  expect(await putStuff('spinner', 'co2', 1)).toBeNull();
  // (Somebody else may have used it up by now.)
  tanks.wh = 1_999;
  expect(await startSpinning('spinner', false, T)).toBe('gas');
  expect([tanks.co2, spinAt('spinner')]).toEqual([9, null]);
  tanks.wh = 2_100;
  expect(await startSpinning('spinner', false, T)).toBeNull();
  expect([tanks.co2, tanks.wh]).toEqual([5, 100]);
  tendSpinning(T + 9 * SPOOL_MS);
  expect(spinnerState('spinner').made).toEqual({ yarn, spools: 4 });
  expect(inMachine('spinner')).toEqual({ ...noOre(), [yarn]: 4 });
  await takeYarn('spinner', false);
  chooseRecipe('spinner', null);
  [tanks.co2, tanks.wh] = [0, 0];
  expect([mix(), await putStuff('spinner', 'co2', 1), await putStuff('spinner', 'gold', 1)]).toEqual([{}, 'gas', 'none']);
});

it('without a recipe it spins whatever is in it, and what is new is a recipe of whoever put something in', async () => {
  const needs = { cotton: 3, iron: 3, copper: 1, hydrogen: 1 };
  const { yarn, spools } = spun(needs)!;
  await putStuff('spinner', 'cotton', 3);
  play(bo, { copper: 1 });
  await putStuff('spinner', 'copper', 1);
  play(ann);
  await putStuff('spinner', 'iron', 3);
  await putStuff('spinner', 'hydrogen', 1);
  expect([mix(), isKnownYarn(yarn)]).toEqual([needs, false]);
  await startSpinning('spinner', true, T);
  tendSpinning(T);
  expect(isKnownYarn(yarn)).toBe(false);
  expect(tendSpinning(T + spools * SPOOL_MS)).toEqual([expect.stringMatching(/, and you have a new recipe/)]);
  expect([foundYarns(), isNewYarn('spinner')]).toEqual([[{ needs, yarn }], true]);
  // Bo comes back to it later, and a stranger has nothing of it.
  play({ key: 'cy-key', name: 'Cy' });
  tendSpinning(T + 60 * SPOOL_MS);
  expect(foundYarns()).toEqual([]);
  play(bo);
  tendSpinning(T + 90 * SPOOL_MS);
  expect(foundYarns()).toEqual([{ needs, yarn }]);
  // From now on it is one to choose, and it takes just that.
  await takeYarn('spinner', false);
  chooseRecipe('spinner', foundYarns()[0].needs);
  expect(spinnerState('spinner').needs).toEqual(needs);
});

it('what was found is kept once, and the oldest goes where there are too many', () => {
  expect([noteFound(RUST.needs), noteFound({ iron: 2 }), noteFound({ cotton: 4, silica: 2 }, 1), noteFound({ cotton: 8, silica: 1 })]).toEqual([false, false, true, false]);
  const seen = new Set<string>();
  let at = 10;
  for (const [cotton, co2] of [[8, 0], [4, 4], [0, 8]]) for (const iron of [0, 1, 4]) for (const copper of [0, 1, 3]) for (const cobalt of [0, 1, 5]) for (const gold of [0, 1, 3]) for (const willemite of [0, 1, 3]) for (const [silica, hydrogen] of [[0, 0], [2, 0], [0, 8], [2, 8]]) {
    if (noteFound({ cotton, co2, iron, copper, cobalt, gold, willemite, silica, hydrogen }, at++)) seen.add([co2, iron, copper, cobalt, gold, willemite, silica, hydrogen].join());
  }
  expect(seen.size).toBeGreaterThan(MOST_FOUND);
  expect(foundYarns()).toHaveLength(MOST_FOUND);
  expect(isKnownYarn(spun({ cotton: 4, silica: 2 })!.yarn)).toBe(false);
});

it('two who were out of touch as it was done have it once', async () => {
  chooseRecipe('spinner', RUST.needs);
  await putAllIn('spinner');
  await startSpinning('spinner', true, T);
  const other = copyOf(home);
  tendSpinning(T + 5 * SPOOL_MS);
  enter(other);
  play(bo);
  tendSpinning(T + 5 * SPOOL_MS + 70);
  meet(home, other);
  play(ann);
  enter(home);
  expect(inMachine('spinner')).toEqual({ ...noOre(), [RUST.yarn]: 4 });
});

it('two who put something in without having heard of each other put it into the same crate', async () => {
  const other = copyOf(home);
  await putStuff('spinner', 'cotton', 4);
  enter(other);
  play(bo, { iron: 1 });
  await putStuff('spinner', 'iron', 1);
  meet(home, other);
  expect(mix()).toEqual({ cotton: 4, iron: 1 });
});

it('puts its yarn down in a crate, and all that is in it if somebody took the machine away', async () => {
  chooseRecipe('spinner', RUST.needs);
  await putAllIn('spinner');
  await startSpinning('spinner', true, T);
  tendSpinning(T + 4 * SPOOL_MS);
  const box = loadOf('spinner');
  expect(mayPutOut(crateOf(box)!, true)).toBe(false);
  expect(yarnDown('spinner', () => null)).toMatch(/no free floor/);
  expect(yarnDown('spinner', beside)).toBeNull();
  expect(crateOf(box)).toMatchObject({ stands: true, label: { by: ann }, ore: { ...noOre(), [RUST.yarn]: 4 } });
  expect([isLoaded('spinner'), loadOf('spinner') === box]).toEqual([false, false]);
  await putStuff('spinner', 'cotton', 2);
  deleteFurnitureItem('spinner');
  tendLoads(() => beside);
  tendLoads(() => beside);
  expect(crates().filter(({ stands }) => stands)).toHaveLength(2);
});

it('says why nothing goes in, and takes nothing then', async () => {
  const before = readPack();
  expect(await putStuff('computer', 'cotton', 1)).toBe('gone');
  arrived = false;
  expect(await putStuff('spinner', 'cotton', 1)).toBe('coming');
  arrived = true;
  full = true;
  expect(await putStuff('spinner', 'cotton', 1)).toBe('unsaved');
  full = false;
  expect([readPack(), mix(), await startSpinning('spinner', true, T)]).toEqual([before, {}, 'lacks']);
});

it('takes no nonsense out of a record, and knows how far it is', () => {
  const one = { by: ann, at: 5, mix: RUST.needs, load: 'crate-a' };
  expect(asSpin(one)).toEqual(one);
  for (const bad of [null, {}, { ...one, by: 'Ann' }, { ...one, at: NaN }, { ...one, mix: { iron: 1 } }, { ...one, mix: { cotton: 99 } }, { ...one, load: 7 }]) expect(asSpin(bad), JSON.stringify(bad)).toBeNull();
  expect([partSpun(one, 0), partSpun(one, 5 + 2 * SPOOL_MS), partSpun(one, 5 + 99 * SPOOL_MS)]).toEqual([0, 0.5, 1]);
  expect(mixOf({ ...noOre(), cotton: 2, ice: 4, [plain('blue')]: 3 }, { ...NO_GAS, co2: 1 })).toEqual({ cotton: 2, co2: 1 });
  expect(solidsOf({ cotton: 2, co2: 1, gold: 1 })).toEqual({ ...noOre(), cotton: 2, gold: 1 });
});
