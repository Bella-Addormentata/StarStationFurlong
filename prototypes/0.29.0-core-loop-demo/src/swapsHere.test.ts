// swapsHere.ts tests: two players in one room swap something, each in a game of their own. Both
// sides change hands or neither does, and nothing is lost or doubled on the way.

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { CRATE_LIMIT, MAX_CRATES } from './crates';
import type { FindSpot } from './cratesHere';
import { noOre, oreOf } from './ore';
import { PACK_LIMIT } from './orePack';
import type { Around, SwapNews } from './swapsHere';

type Named = { key: string; name: string };
type Kind = 'iron' | 'ice';
const [ANN, BO, CY] = ['Ann', 'Bo', 'Cy'].map((name): Named => ({ key: `${name.toLowerCase()}-key`, name }));

const stores = new Map<string, Map<string, string>>();
/** Which browser the game that is at work is in, and is there no room left in it? */
let browser = '';
let full = false;
/** Who has left the room, or is out of touch: the others don't see their fox. */
const gone = new Set<string>();
/** Is one of the two at the mat? */
let near = true;
/** What time it is. */
let clock = 0;
/** Do the others see the player whose game is at work? */
let seen = (): boolean => true;
const around: Around = { isHere: (key) => !gone.has(key), amHere: () => seen(), isAt: () => near };

const sofa = { id: 'sofa', kind: 'sofa-back' as const, pos: { x: 3, z: 3 }, rot: 0 as const, movable: true };
const beside: FindSpot = () => ({ x: 1, z: 2 });
const endless = (): number => Infinity;

/** The modules of one game, with what they remember of a room to themselves. */
async function modules(who: Named) {
  vi.resetModules();
  vi.doMock('./identity', () => ({ getPlayerId: () => who.name, getPlayerName: () => who.name }));
  vi.doMock('./keypair', () => ({ getIdentityPub: () => who.key, hasStoredIdentity: () => true }));
  return {
    ...await import('./swapsHere'), ...await import('./swapsDoc'), ...await import('./cratesDoc'), ...await import('./furnitureDoc'),
    ...await import('./moduleBuildDoc'), ...await import('./croupier'), ...await import('./cratesHere'), ...await import('./orePack'),
  };
}

/** A game, and the room as it has it. */
class Game {
  doc = new Y.Doc();
  constructor(readonly who: Named, readonly other: Named, readonly at: string, readonly m: Awaited<ReturnType<typeof modules>>) {}

  /** The player comes into this room, or once more. */
  enter(doc = this.doc, room = 'home'): void {
    this.doc = doc;
    browser = this.at;
    this.m.bindFurnitureDoc(doc);
    this.m.bindModuleBuildDoc(doc, room);
    this.m.bindCratesDoc(doc);
    this.m.bindSwapsDoc(doc);
    this.m.setRoomStateArrivedCheck(() => true);
  }
  /** They have this in their pack. */
  has(ore: Parameters<typeof oreOf>[0]): void {
    stores.set(this.at, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: this.at.replace(/\W/g, '') })]]));
  }
  /** This happens in their game, and nobody hears of it yet… */
  async alone<T>(what: (m: Game['m']) => T | Promise<T>): Promise<T> {
    browser = this.at;
    return what(this.m);
  }
  /** …or all do. */
  async does<T>(what: (m: Game['m']) => T | Promise<T>): Promise<T> {
    const out = await this.alone(what);
    tell();
    return out;
  }
  layOut = (find = beside) => this.does((m) => m.layOut(this.other, find, clock));
  put = (kind: Kind, most = Infinity) => this.does((m) => m.movePart(this.other, 'in', kind, most, endless));
  back = (kind: Kind, most = Infinity) => this.does((m) => m.movePart(this.other, 'out', kind, most, endless));
  ok = () => this.does((m) => m.sayOk(this.other, m.swapWith(this.other)));
  not = () => this.does((m) => m.takeOkBack(this.other));
  tend = (): Promise<SwapNews[]> => this.does((m) => m.tendSwaps(around, clock));
  take = () => this.does((m) => m.takeWaiting(this.other));

  get swap() {
    browser = this.at;
    return this.m.swapWith(this.other);
  }
  /** What lies on either side, and who says OK to it. */
  get looks(): [iron: number, ice: number, ann: boolean, bo: boolean] {
    const { lie: { a, b }, ok } = this.swap;
    return [a.iron, b.ice, ok.a, ok.b];
  }
  get pack(): [iron: number, ice: number] {
    const { iron, ice } = JSON.parse(stores.get(this.at)!.get('ssf-ore-pack')!) as Record<Kind, number>;
    return [iron, ice];
  }
}

let ann: Game;
let bo: Game;
let cy: Game;
/** Ann, at another computer. */
let ann2: Game;
let bo2: Game;
const all = (): Game[] => [ann, bo, cy, ann2, bo2];

/** All of these hear of everything. */
function tell(some = all()): void {
  for (let i = 0; i < 2; i++) for (const one of some) for (const other of some) if (one !== other) Y.applyUpdate(one.doc, Y.encodeStateAsUpdate(other.doc));
}

/** What this one does right before they are cut off: nobody ever hears of that, but their pack has
 *  it down. They come back into the room as it was before. */
async function cut<T>(one: Game, what: (m: Game['m']) => T | Promise<T>): Promise<T> {
  const [before, doc] = [Y.encodeStateAsUpdate(one.doc), new Y.Doc()];
  const out = await one.alone(what);
  Y.applyUpdate(doc, before);
  one.enter(doc);
  return out;
}

/** The mat is out, with 8 iron ore of Ann's and 3 ice of Bo's on it, and both have heard of it. */
async function laid(): Promise<void> {
  await ann.layOut();
  await ann.put('iron', 8);
  await bo.put('ice', 3);
  for (const one of all()) await one.tend();
}

/** Nobody is at the mat, or somebody is there all the time, for so long, as those games see again and
 *  again. */
async function goesBy(ms: number, games: Game[], somebody = false): Promise<void> {
  const until = clock + ms;
  for (near = somebody; ; clock = Math.min(until, clock + 4_000)) {
    if (clock === until) return;
    for (const one of games) await one.alone((m) => m.tendSwaps(around, clock));
  }
}
const LONG = 30_000;

/** Those are swapped, and Bo has theirs twice, at two computers that had not heard of each other. */
async function tookTwice(): Promise<void> {
  await laid();
  for (const one of [ann, bo]) await one.ok();
  await ann.tend();
  bo2.has({});
  await cut(bo, (m) => m.tendSwaps(around));
  tell();
  // (Bo's other computer can't know of that.)
  expect([bo.pack, await bo2.take()]).toEqual([[8, 7], { took: oreOf({ iron: 8 }), rest: noOre() }]);
  await bo.does((m) => m.settleCrates());
}

beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(browser)?.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(browser)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  ann = new Game(ANN, BO, 'ann', await modules(ANN));
  bo = new Game(BO, ANN, 'bo', await modules(BO));
  cy = new Game(CY, ANN, 'cy', await modules(CY));
  ann2 = new Game(ANN, BO, 'ann2', await modules(ANN));
  bo2 = new Game(BO, ANN, 'bo2', await modules(BO));
});

beforeEach(() => {
  stores.clear();
  gone.clear();
  [full, near, seen, clock] = [false, true, () => true, 5];
  for (const one of all()) {
    one.has({});
    one.enter(new Y.Doc());
  }
  ann.has({ iron: 20 });
  bo.has({ ice: 10 });
  browser = 'ann';
  ann.m.writeFurnitureItem(sofa);
  tell();
});

describe('🤝 the mat', () => {
  it('is laid out where there is floor, once for the two, with a side for each', async () => {
    const { mat } = await ann.layOut() as { mat: string };
    expect(bo.m.readAllFurniture().get(mat)).toMatchObject({ kind: 'swap-mat', x: 1, z: 2, movable: true });
    expect(await bo.layOut(() => ({ x: 5, z: 5 }))).toEqual({ mat });
    expect(ann.m.readAllFurniture().get(mat)).toMatchObject({ x: 1, z: 2 });
    const { side, on } = bo.swap;
    expect([side, bo.m.crateOf(on.b)?.label, bo.m.crateOf(on.a)?.label]).toEqual(['b', { by: BO, at: 5, opens: [ANN] }, { by: ANN, at: 5, opens: [BO] }]);
    expect(bo.m.crates().map(({ stands }) => stands)).toEqual([true, true]);
    // (Nobody else has any part in it.)
    expect([cy.m.swaps(), cy.swap.out, ann.m.swaps().map(({ other }) => other)]).toEqual([[], false, [BO]]);
  });

  it('can’t be laid out where there is no floor, nor in a room that is still on its way or was never furnished', async () => {
    expect(await ann.layOut(() => null)).toBe('no floor');
    ann.m.setRoomStateArrivedCheck(() => false);
    expect(await ann.layOut()).toBe('coming');
    ann.m.setRoomStateArrivedCheck(() => true);
    ann.m.deleteFurnitureItem('sofa');
    expect(await ann.layOut()).toBe('bare');
    expect([ann.m.crates(), ann.m.swaps()]).toEqual([[], []]);
  });

  it('takes no room from crates, nor they from it', async () => {
    const crate = (i: number) => ({ id: `crate-${i}`, kind: 'cargo-crate' as const, pos: { x: i, z: 0 }, rot: 0 as const, movable: true });
    for (let i = 0; i < MAX_CRATES; i++) ann.m.writeCrate(`crate-${i}`, { by: ANN, at: i, opens: [] }, crate(i));
    expect([ann.m.isFullOfCrates(), await ann.layOut()]).toEqual([true, { mat: expect.any(String) }]);
    ann.m.deleteFurnitureItem('crate-0');
    expect(ann.m.isFullOfCrates()).toBe(false);
  });

  it('is rolled up once nothing is on it and neither of the two was near for a while, and not as long as there is', async () => {
    await laid();
    await goesBy(LONG, [ann, bo, cy]);
    expect([await ann.tend(), await bo.tend(), ann.swap.out]).toEqual([[], [], true]);
    await ann.back('iron');
    expect([await bo.tend(), ann.swap.out]).toEqual([[], true]);
    await bo.back('ice');
    near = true;
    expect([await ann.tend(), await bo.tend(), ann.swap.out]).toEqual([[], [], true]);
    await goesBy(LONG - 1, [ann, bo, cy]);
    expect([await ann.tend(), await bo.tend(), ann.swap.out]).toEqual([[], [], true]);
    clock++;
    expect([await cy.tend(), ann.swap.out, await bo.tend(), ann.swap.out]).toEqual([[], true, [], false]);
  });

  it('stays out for as long as it takes to walk there, for whoever laid it out and for the other, and every time anew', async () => {
    const both = [ann, bo];
    for (let i = 0; i < 2; i++) {
      await ann.layOut();
      await goesBy(LONG - 1, both);
      for (const one of both) await one.tend();
      expect(ann.swap.out).toBe(true);
      // One of them is there now, for a while.
      await goesBy(LONG, both, true);
      for (const one of both) await one.tend();
      await goesBy(LONG, both);
      expect([ann.swap.out, await ann.tend(), await bo.tend(), ann.swap.out]).toEqual([true, [], [], false]);
      await goesBy(LONG, both);
    }
    // Whoever comes into the room finds it, however long it was out by then, and has all that time, too.
    await ann.layOut();
    await goesBy(LONG, [ann], true);
    bo.enter();
    await goesBy(LONG - 1, [bo]);
    expect([await bo.tend(), ann.swap.out]).toEqual([[], true]);
    clock++;
    expect([await bo.tend(), ann.swap.out]).toEqual([[], false]);
  });

  it('stays for a game that wakes up: it may have been rolled up meanwhile, and laid out again just now', async () => {
    await ann.layOut();
    await goesBy(LONG / 2, [ann, bo]);
    clock += 4 * LONG;
    expect([await bo.tend(), ann.swap.out]).toEqual([[], true]);
    await goesBy(LONG, [bo]);
    expect([ann.swap.out, await bo.tend(), ann.swap.out]).toEqual([true, [], false]);
  });

  it('stays if something is put on it in the same moment', async () => {
    await ann.layOut();
    await goesBy(LONG, [ann]);
    await ann.alone((m) => m.tendSwaps(around, clock));
    expect(ann.swap.out).toBe(false);
    // (Bo hasn't heard of that yet.)
    expect(await bo.put('ice', 3)).toBe(3);
    for (const one of [ann, bo, cy]) expect([one.m.readAllFurniture().size, ann.looks]).toEqual([2, [0, 3, false, false]]);
  });

  it('goes away with EDIT ROOM, but what lay there does not, and it is there again with the mat', async () => {
    const { mat } = ann.swap;
    const says = (): string[] => [ann, bo, cy].map(({ m }) => m.matAwayWords(mat));
    expect(new Set(says())).toEqual(new Set(['The empty mat is gone.']));
    await ann.layOut();
    expect(new Set(says())).toEqual(new Set(['The empty mat is gone.']));
    await laid();
    await ann.does((m) => m.deleteFurnitureItem(mat));
    // Whoever did that hears what was on it, and where it is now.
    expect(says()).toEqual([
      'Rolled up your mat with Bo, with 8 iron ore and 3 ice on it. It comes out again from the PACK page of your phone, or theirs.',
      'Rolled up your mat with Ann, with 8 iron ore and 3 ice on it. It comes out again from the PACK page of your phone, or theirs.',
      'Rolled up the mat of Ann and Bo, with 8 iron ore and 3 ice on it. It comes out again from the PACK page of their phones.',
    ]);
    expect([bo.swap.out, bo.looks, bo.m.unitsInCrates()]).toEqual([false, [8, 3, false, false], 11]);
    // Without it nothing more can be put there, but taken back.
    expect([await ann.put('iron', 1), await ann.back('iron', 1)]).toEqual([0, 1]);
    await bo.layOut(() => ({ x: 7, z: 7 }));
    expect([ann.looks, ann.m.readAllFurniture().get(ann.swap.mat)?.x]).toEqual([[7, 3, false, false], 7]);
  });
});

describe('🤝 what goes on it', () => {
  it('goes out of the pack onto the player’s own side, and back', async () => {
    await ann.layOut();
    expect([await ann.put('iron', 8), ann.pack, bo.looks]).toEqual([8, [12, 0], [8, 0, false, false]]);
    expect([await ann.put('iron'), await ann.back('iron', 5), ann.pack, bo.looks]).toEqual([12, 5, [5, 0], [15, 0, false, false]]);
    // Bo can't take any of Ann's.
    expect([await bo.back('iron'), bo.pack]).toEqual([0, [0, 10]]);
  });

  it('is no more than the pack has, the side holds and the ship can carry, and no more comes back than there is and fits', async () => {
    ann.has({ iron: PACK_LIMIT });
    await ann.layOut();
    const [{ puttable, takeable }, { swap }] = [ann.m, ann];
    expect([puttable(swap, 'iron', endless), puttable(swap, 'iron', () => 7), puttable(swap, 'ice', endless), takeable(swap, 'iron')]).toEqual([PACK_LIMIT, 7, 0, 0]);
    expect(await ann.does((m) => m.movePart(BO, 'in', 'iron', Infinity, () => 7))).toBe(7);
    ann.has({ iron: PACK_LIMIT });
    expect(await ann.put('iron')).toBe(CRATE_LIMIT - 7);
    ann.has({ iron: PACK_LIMIT - 2 });
    expect([takeable(ann.swap, 'iron'), await ann.back('iron'), ann.pack]).toEqual([2, 2, [PACK_LIMIT, 0]]);
  });

  it('stays where it is if the player has changed their mind by the time it is their turn, or the pack can’t be kept', async () => {
    await ann.layOut();
    expect(await ann.does((m) => m.movePart(BO, 'in', 'iron', 5, endless, () => false))).toBe(0);
    full = true;
    expect(await ann.put('iron', 5)).toBe('unsaved');
    full = false;
    ann.m.setRoomStateArrivedCheck(() => false);
    expect(await ann.put('iron', 5)).toBe('coming');
    ann.m.setRoomStateArrivedCheck(() => true);
    expect([ann.pack, ann.looks]).toEqual([[20, 0], [0, 0, false, false]]);
  });

  it('is aboard a ship like all else there', async () => {
    await laid();
    expect(cy.m.unitsInCrates()).toBe(11);
  });

  it('is aboard with every unit of it, though somebody had some twice before, and in a room that nobody here is in, too', async () => {
    await tookTwice();
    expect(ann.m.unitsInCrates()).toBe(0);
    await ann.put('iron', 10);
    await bo.put('ice', 1);
    cy.enter(new Y.Doc(), 'lab');
    expect([ann.m.unitsInCrates(), cy.m.unitsInCrates(), cy.m.unitsInCrates(ann.doc)]).toEqual([11, 0, 11]);
    for (const one of [ann, bo]) await one.ok();
    // As they swap that, what Bo had twice goes off it. (Ann has no room for the ice.)
    ann.has({ iron: PACK_LIMIT });
    await ann.tend();
    expect([ann.swap.waits, ann.m.unitsInCrates(), cy.m.unitsInCrates(ann.doc)]).toEqual([{ a: oreOf({ iron: 2 }), b: oreOf({ ice: 1 }) }, 3, 3]);
  });
});

describe('🤝 the swap', () => {
  const [iron8, ice3] = [oreOf({ iron: 8 }), oreOf({ ice: 3 })];

  it('is made once both say OK, whoever does first, and each has the other’s side in their pack', async () => {
    for (const [first, second] of [[ann, bo], [bo, ann]]) {
      ann.has({ iron: 20 });
      bo.has({ ice: 10 });
      await laid();
      expect(await first.ok()).toBe(true);
      expect([await ann.tend(), await bo.tend(), bo.looks]).toEqual([[], [], [8, 3, first === ann, first === bo]]);
      expect(await second.ok()).toBe(true);
      expect(await ann.tend()).toEqual([{ other: BO, is: 'done', gave: iron8, got: ice3, rest: noOre() }]);
      expect(await bo.tend()).toEqual([{ other: ANN, is: 'done', gave: ice3, got: iron8, rest: noOre() }]);
      expect([ann.pack, bo.pack]).toEqual([[12, 3], [8, 7]]);
      expect([ann.looks, ann.m.unitsInCrates()]).toEqual([[0, 0, false, false], 0]);
      // They hear of it once, and it is not made twice.
      expect([await ann.tend(), await bo.tend()]).toEqual([[], []]);
    }
  });

  it('takes two sides: something for nothing is a present', async () => {
    await ann.layOut();
    await ann.put('iron', 8);
    expect([await ann.ok(), await bo.ok()]).toEqual([false, false]);
    await bo.put('ice', 1);
    expect([await ann.ok(), await bo.ok()]).toEqual([true, true]);
  });

  it('is of what the player saw, or they did not say OK', async () => {
    await laid();
    const saw = bo.swap;
    const okThen = (over = {}) => bo.does((m) => m.sayOk(ANN, { ...saw, ...over }));
    for (const over of [{ deal: { n: 1 } }, { lie: { ...saw.lie, a: oreOf({ iron: 7 }) } }, { put: 10 }]) expect(await okThen(over)).toBe(false);
    await ann.back('iron', 1);
    expect(await okThen()).toBe(false);
    // The same lies there again, but another swap was made in between.
    await ann.put('iron', 1);
    for (const one of [ann, bo]) await one.ok();
    for (const one of [ann, bo]) await one.tend();
    await ann.put('iron', 8);
    await bo.put('ice', 3);
    expect([bo.looks, await okThen(), await bo.ok(), await bo.ok()]).toEqual([[8, 3, false, false], false, true, false]);
  });

  it('is off if one of them changes something, and the other hears of that', async () => {
    // (And not that it was made, though another one was before.)
    await laid();
    for (const one of [ann, bo]) await one.ok();
    for (const one of [ann, bo]) await one.tend();
    await laid();
    await ann.ok();
    await bo.back('ice', 1);
    expect([ann.looks, await ann.tend(), await ann.tend()]).toEqual([[8, 2, false, false], [{ other: BO, is: 'off' }], []]);
    // The same the other way round: Ann's game lets Bo go.
    await bo.ok();
    await ann.put('iron', 1);
    expect([await bo.tend(), bo.swap.bound]).toEqual([[], true]);
    expect([await ann.tend(), await bo.tend(), await bo.tend()]).toEqual([[], [{ other: ANN, is: 'off' }], []]);
    expect([bo.swap.bound, await bo.put('ice', 1)]).toEqual([false, 1]);
    // Whoever changes something themselves after their own OK knows it.
    await ann.ok();
    await ann.put('iron', 1);
    expect([ann.looks, await ann.tend()]).toEqual([[10, 3, false, false], []]);
  });

  it('is off with any change, though there is the same there again before anybody’s game has had a look', async () => {
    await laid();
    await ann.ok();
    for (const way of ['back', 'put'] as const) await bo[way]('ice', 1);
    await bo.ok();
    expect([ann.looks, await ann.tend(), ann.looks]).toEqual([[8, 3, false, true], [{ other: BO, is: 'off' }], [8, 3, false, true]]);
    // The same the other way round.
    for (const way of ['back', 'put'] as const) await ann[way]('iron', 1);
    await ann.ok();
    expect([ann.looks, await ann.tend(), await bo.tend(), ann.looks]).toEqual([[8, 3, true, false], [], [{ other: ANN, is: 'off' }], [8, 3, true, false]]);
  });

  it('binds the one who doesn’t decide from their OK on, until the other’s game lets them go', async () => {
    await laid();
    await bo.ok();
    expect([bo.swap.bound, bo.swap.asked, bo.m.puttable(bo.swap, 'ice', endless), bo.m.takeable(bo.swap, 'ice')]).toEqual([true, false, 0, 0]);
    expect([await bo.put('ice', 1), await bo.back('ice', 1)]).toEqual([0, 0]);
    await bo.not();
    expect([bo.looks, bo.swap.bound, bo.swap.asked, await bo.back('ice', 1), await bo.tend()]).toEqual([[8, 3, false, false], true, true, 0, []]);
    // (That is for Ann's game to do, as long as they are here.)
    expect(bo.swap.bound).toBe(true);
    // Ann's OK stands meanwhile: it is to what lies there.
    await ann.ok();
    expect([await ann.tend(), ann.looks, await bo.tend(), bo.swap.bound, bo.swap.asked]).toEqual([[], [8, 3, true, false], [], false, false]);
    expect([await bo.ok(), (await ann.tend()).map(({ is }) => is)]).toEqual([true, ['done']]);
  });

  it('can be called off at once by the one who decides', async () => {
    await laid();
    await ann.ok();
    await ann.not();
    expect([ann.looks, await ann.tend()]).toEqual([[8, 3, false, false], []]);
    await bo.ok();
    expect([await ann.tend(), await bo.tend(), bo.pack]).toEqual([[], [], [0, 7]]);
    // (To take back what one never said does nothing, nor does it to the other's.)
    await ann.not();
    expect(bo.looks).toEqual([8, 3, false, true]);
  });

  it('waits until both are in the room', async () => {
    await laid();
    await bo.ok();
    gone.add(BO.key);
    await ann.ok();
    expect([await ann.tend(), ann.looks]).toEqual([[], [8, 3, true, true]]);
    gone.clear();
    expect((await ann.tend()).map(({ is }) => is)).toEqual(['done']);
  });

  it('is not made by a game that the others don’t see any more: they may think by now that it won’t be', async () => {
    await laid();
    for (const one of [bo, ann]) await one.ok();
    seen = () => false;
    expect([await ann.tend(), ann.looks]).toEqual([[], [8, 3, true, true]]);
    // Nor if that is so by the time it is its turn at the pack.
    let looks = 0;
    seen = () => ++looks === 1;
    expect([await ann.tend(), looks > 1, ann.looks]).toEqual([[], true, [8, 3, true, true]]);
    // (But it does let the other go.)
    await bo.not();
    expect([await ann.tend(), await bo.tend(), bo.swap.bound]).toEqual([[], [], false]);
    seen = () => true;
    await bo.ok();
    expect((await ann.tend()).map(({ is }) => is)).toEqual(['done']);
  });

  it('lets go of an OK that is taken back, if the one who decides has left', async () => {
    await laid();
    await bo.ok();
    gone.add(ANN.key);
    expect([await bo.tend(), bo.swap.bound]).toEqual([[], true]);
    await bo.not();
    expect([await bo.tend(), bo.swap.bound, await bo.back('ice')]).toEqual([[], false, 3]);
    // Ann comes back, and finds what is there now.
    gone.clear();
    expect([await ann.tend(), ann.looks]).toEqual([[], [8, 0, false, false]]);
    // If they had said OK, too, that is over: nobody says it for them.
    await bo.put('ice', 3);
    for (const one of [ann, bo]) await one.ok();
    gone.add(ANN.key);
    await bo.not();
    expect([await bo.tend(), bo.looks]).toEqual([[], [8, 3, false, false]]);
    gone.clear();
    expect([await ann.tend(), ann.looks]).toEqual([[{ other: BO, is: 'off' }], [8, 3, false, false]]);
  });

  it('gives each as much as fits into their pack, and the rest waits for them', async () => {
    await laid();
    bo.has({ ice: 7, iron: PACK_LIMIT - 9 });
    await bo.ok();
    await ann.ok();
    await ann.tend();
    const rest = oreOf({ iron: 6 });
    expect(await bo.tend()).toEqual([{ other: ANN, is: 'done', gave: ice3, got: iron8, rest }]);
    expect([bo.swap.waits, bo.pack, ann.looks]).toEqual([{ a: rest, b: noOre() }, [PACK_LIMIT - 7, 7], [0, 0, false, false]]);
    // Ann can't take that back, nor does it count for the next swap, but it takes up room there.
    // And the mat stays out for it.
    ann.has({ iron: PACK_LIMIT });
    expect(ann.m.puttable(ann.swap, 'iron', endless)).toBe(CRATE_LIMIT - 6);
    ann.has({ iron: 12, ice: 3 });
    expect([await ann.back('iron'), await ann.put('iron', 2), await ann.back('iron', 2), ann.looks]).toEqual([0, 2, 2, [0, 0, false, false]]);
    await goesBy(LONG, [ann, bo]);
    expect([await ann.tend(), await bo.tend(), ann.swap.out]).toEqual([[], [], true]);
    // Bo hears of it as they come back, and takes it once there is room.
    // (Not before the room is there.)
    bo.enter();
    bo.m.setRoomStateArrivedCheck(() => false);
    expect(await bo.tend()).toEqual([]);
    bo.m.setRoomStateArrivedCheck(() => true);
    expect([await bo.tend(), await bo.tend(), await bo.take()]).toEqual([[{ other: ANN, is: 'waits', rest }], [], { took: noOre(), rest }]);
    bo.has({ ice: 7 });
    expect([await bo.take(), bo.pack, bo.swap.waits.a, await bo.take()]).toEqual([{ took: rest, rest: noOre() }, [6, 7], noOre(), { took: noOre(), rest: noOre() }]);
  });

  it('is there for both, though the one who made it was cut off right as they took what they got', async () => {
    // (It is not the first between them.)
    await laid();
    for (const one of [ann, bo]) await one.ok();
    for (const one of [ann, bo]) await one.tend();
    ann.has({ iron: 20 });
    bo.has({ ice: 10 });
    await laid();
    await ann.ok();
    await bo.ok();
    expect(await cut(ann, (m) => m.tendSwaps(around))).toMatchObject([{ is: 'done', got: ice3 }]);
    tell();
    // (The room has heard of nothing, and shows Bo's ice where it was.)
    expect([ann.pack, bo.looks]).toEqual([[12, 3], [8, 3, true, true]]);
    await ann.does((m) => m.settleCrates());
    expect([bo.looks, await bo.tend(), bo.pack]).toEqual([[0, 0, false, false], [{ other: ANN, is: 'done', gave: ice3, got: iron8, rest: noOre() }], [8, 7]]);
    // They hear of it once more, as they never took their OK off, but get nothing twice.
    expect([(await ann.tend()).map(({ is }) => is), await ann.tend(), ann.pack]).toEqual([['done'], [], [12, 3]]);
  });

  it('is known again to a room that has lost all of it as soon as one of the two is back, with every one before it, and to no other room', async () => {
    for (let i = 0; i < 2; i++) {
      await laid();
      for (const one of [ann, bo]) await one.ok();
      for (const one of [ann, bo]) await one.tend();
    }
    const visit = async (one: Game, doc: Y.Doc, room?: string): Promise<void> => {
      one.enter(doc, room);
      await one.alone((m) => m.settleCrates());
    };
    const [home, lab] = [new Y.Doc(), new Y.Doc()];
    await visit(ann, lab, 'lab');
    expect(['crates', 'swaps'].map((map) => lab.getMap(map).size)).toEqual([0, 0]);
    await visit(ann, home);
    // The iron ore is not Ann's again, though Bo has yet to say that they took it.
    expect([ann.looks, ann.swap.waits.a, ann.swap.owes, await ann.back('iron')]).toEqual([[0, 0, false, false], oreOf({ iron: 16 }), { put: noOre(), get: noOre() }, 0]);
    await visit(bo, home);
    expect([ann.looks, ann.swap.waits, ann.swap.owes, bo.swap.owes]).toEqual([[0, 0, false, false], { a: noOre(), b: noOre() }, { put: noOre(), get: noOre() }, { put: noOre(), get: noOre() }]);
  });

  it('is made all the same if they had no room for any of it, and were cut off then, and in a room that has lost all of it', async () => {
    await laid();
    ann.has({ iron: PACK_LIMIT });
    for (const one of [ann, bo]) await one.ok();
    expect(await cut(ann, (m) => m.tendSwaps(around))).toMatchObject([{ is: 'done', rest: ice3 }]);
    tell();
    expect(bo.looks).toEqual([8, 3, true, true]);
    await ann.does((m) => m.settleCrates());
    expect([ann.swap.waits, bo.looks]).toEqual([{ a: iron8, b: ice3 }, [0, 0, false, false]]);
    // (Bo has taken nothing yet.)
    ann.enter(new Y.Doc());
    await ann.alone((m) => m.settleCrates());
    expect([ann.swap.deal.gave, ann.swap.waits]).toEqual([{ a: iron8, b: ice3 }, { a: iron8, b: ice3 }]);
    ann.enter(bo.doc);
    expect((await bo.tend()).map(({ is }) => is)).toEqual(['done']);
  });

  it('is down in every pack of the two that hears of it, whether any of it fits or not: whichever is back first, a room that has lost all of it has it again', async () => {
    // Either has put something there at two computers, and Bo has no room for what they get.
    [ann2, bo].forEach((one) => one.has({ iron: 40, ice: 10 }));
    bo2.has({ ice: 10 });
    await laid();
    expect([await ann2.put('iron', 1), await bo2.put('ice', 1), await ann.put('iron', 1)]).toEqual([1, 1, 1]);
    await bo.alone((m) => { for (let i = 0; i < 3; i++) m.stowOre('iron'); });
    for (const one of [ann, bo]) await one.ok();
    const [gave, got] = [oreOf({ iron: 10 }), oreOf({ ice: 4 })];
    expect([(await ann.tend()).map(({ is }) => is), await bo.tend()]).toEqual([['done'], [{ other: ANN, is: 'done', gave: got, got: gave, rest: gave }]]);
    for (const one of [ann2, bo2]) expect((await one.tend()).filter(({ is }) => is !== 'waits')).toEqual([]);
    const none = { a: noOre(), b: noOre() };
    for (const one of [bo, bo2, ann2, ann]) {
      one.enter(new Y.Doc());
      await one.alone((m) => m.settleCrates());
      expect([one.swap.deal.gave, one.swap.lie], one.at).toEqual([{ a: gave, b: got }, none]);
    }
    // And as they meet nobody has anything twice, nor owes anything.
    tell();
    for (const one of all()) await one.does((m) => m.settleCrates());
    const { lie, waits, owes } = ann.swap;
    expect([lie, waits, owes, bo.swap.owes]).toEqual([none, { a: gave, b: noOre() }, { put: noOre(), get: noOre() }, { put: noOre(), get: noOre() }]);
  });

  it('is there for both of them again in a room that has lost all of it, though the computer that is back knows of one side alone', async () => {
    // Ann puts something there at one computer, and the swap is made at the other. Bo hears of it at one that had
    // nothing to do with any of it, and has no room for it there.
    for (const one of [ann2, bo2]) one.has({ ice: 50 });
    await laid();
    expect([await ann2.put('ice', 2), await ann2.back('ice')]).toEqual([2, 2]);
    for (const one of [ann2, bo]) await one.ok();
    expect((await ann2.tend()).map(({ is }) => is)).toEqual(['done']);
    await bo2.tend();
    const got = oreOf({ iron: 8 });
    for (const back of [[ann, bo2], [bo2, ann], [bo2]]) {
      const doc = new Y.Doc();
      for (const one of back) {
        one.enter(doc);
        await one.alone((m) => m.settleCrates());
      }
      bo2.enter(doc);
      const { on, mat, waits } = bo2.swap;
      expect([bo2.m.swaps().map((swap) => [swap.mat, swap.waits.a]), waits.a, bo2.m.onMat(mat)?.of]).toEqual([[[mat, got]], got, { a: ANN, b: BO }]);
      expect([on.a, on.b].map((id) => bo2.m.crateOf(id)?.label)).toMatchObject([{ by: ANN, opens: [BO] }, { by: BO, opens: [ANN] }]);
      // From then on there is nothing more to write.
      const wrote = vi.fn();
      doc.on('update', wrote);
      await bo2.alone((m) => m.settleCrates());
      expect(wrote).not.toHaveBeenCalled();
    }
    // (So is all that anybody put there and took back, though that comes to nothing.)
    ann2.enter(new Y.Doc());
    await ann2.alone((m) => m.settleCrates());
    expect(ann2.m.countBy(ann2.swap.on.a, () => true)).toEqual({ in: oreOf({ ice: 2 }), out: oreOf({ ice: 2 }) });
  });

  it('is counted once however many follow it, at whichever computer, and whoever hears of them in what order', async () => {
    // Ann is at one computer and at the other, and Bo as well, and the two pairs have not heard of each other.
    for (const one of [ann, ann2]) one.has({ iron: 40 });
    for (const one of [bo, bo2]) one.has({ ice: 40 });
    await ann.layOut();
    const between = (some: Game[]) => async (iron: number, ice: number): Promise<void> => {
      const [a, b] = some;
      const does = async <T>(one: Game, what: (m: Game['m']) => T | Promise<T>): Promise<T> => {
        const out = await one.alone(what);
        tell(some);
        return out;
      };
      await does(a, (m) => m.movePart(BO, 'in', 'iron', iron, endless));
      await does(b, (m) => m.movePart(ANN, 'in', 'ice', ice, endless));
      for (const one of some) await does(one, (m) => m.sayOk(one.other, m.swapWith(one.other)));
      for (const one of some) expect((await does(one, (m) => m.tendSwaps(around, clock))).map(({ is }) => is)).toEqual(['done']);
    };
    await between([ann, bo])(2, 1);
    for (let i = 0; i < 12; i++) await between([ann2, bo2])(1, 1);
    tell();
    for (const one of all()) await one.does((m) => m.settleCrates());
    expect([ann.swap.deal.gave, ann.swap.deal.n, ann.swap.waits, ann.swap.owes, bo.swap.owes]).toEqual([
      { a: oreOf({ iron: 14 }), b: oreOf({ ice: 13 }) }, 12, { a: noOre(), b: noOre() }, { put: noOre(), get: noOre() }, { put: noOre(), get: noOre() }]);
    expect([ann.pack, ann2.pack, bo.pack, bo2.pack]).toEqual([[38, 1], [28, 12], [2, 39], [12, 28]]);
  });

  it('is made once, though the one who decides says OK at two computers that have not heard of each other', async () => {
    await laid();
    await bo.ok();
    // At the other one their OK is to something that Bo has not said OK to yet.
    await ann2.alone((m) => m.sayOk(BO, m.swapWith(BO)));
    await ann2.alone((m) => m.tendSwaps(around, clock));
    await ann.alone((m) => m.sayOk(BO, m.swapWith(BO)));
    expect(await ann.alone((m) => m.tendSwaps(around, clock))).toMatchObject([{ is: 'done', got: ice3 }]);
    expect([ann2.pack, ann2.swap.deal.gave]).toEqual([[0, 0], { a: noOre(), b: noOre() }]);
    tell();
    expect([(await bo.tend()).map(({ is }) => is), bo.pack, ann.swap.deal.gave, ann.swap.owes, bo.swap.owes]).toEqual([
      ['done'], [8, 7], { a: iron8, b: ice3 }, { put: noOre(), get: noOre() }, { put: noOre(), get: noOre() }]);
  });

  it('costs nobody anything that the other took back what they had given by then, unheard', async () => {
    await laid();
    await bo.ok();
    await ann.alone((m) => m.sayOk(BO, m.swapWith(BO)));
    // Ann's game makes the swap, while Bo thinks that they have left, and has their ice again.
    await ann.alone((m) => m.tendSwaps(around));
    gone.add(ANN.key);
    await bo.alone(async (m) => {
      await m.takeOkBack(ANN);
      await m.tendSwaps(around);
      await m.movePart(ANN, 'out', 'ice', 3, endless);
    });
    expect([ann.pack, bo.pack, bo.swap.deal.n]).toEqual([[12, 3], [0, 10], 1]);
    gone.clear();
    tell();
    // Both have what the swap was for. What Bo puts there next makes up for the ice.
    expect([await bo.take(), bo.pack, bo.swap.owes]).toEqual([{ took: iron8, rest: noOre() }, [8, 10], { put: ice3, get: noOre() }]);
    // (That is as good as there already, so there is always room for it, and aboard a ship.)
    const { swap, m: { puttable } } = bo;
    const laden = { ...swap, lie: { ...swap.lie, b: oreOf({ ice: CRATE_LIMIT - 1 }) } };
    expect([puttable(swap, 'ice', () => 0), puttable(swap, 'iron', () => 0), puttable(swap, 'ice', () => -4), puttable(swap, 'ice', () => 2), puttable(laden, 'ice', endless)]).toEqual([3, 0, 3, 5, 4]);
    expect([await bo.put('ice', 5), bo.looks, ann.looks, bo.swap.owes.put, ann.swap.waits.b]).toEqual([5, [0, 2, false, false], [0, 2, false, false], noOre(), noOre()]);
  });

  it('costs nobody anything that the other took theirs twice, at two computers: it goes off what they get next', async () => {
    await tookTwice();
    expect([bo.swap.owes, bo2.swap.owes.get]).toEqual([{ put: noOre(), get: iron8 }, iron8]);
    // Ann's side is as good as new…
    expect([await ann.put('iron', 10), await bo.put('ice', 1), ann.looks]).toEqual([10, 1, [10, 1, false, false]]);
    for (const one of [ann, bo]) await one.ok();
    // …and Bo gets two of the ten.
    await ann.tend();
    expect([(await bo.tend()).map(({ is }) => is), bo.pack, bo.swap.owes.get, ann.swap.waits.a]).toEqual([['done'], [10, 6], noOre(), noOre()]);
  });

  it('is only made by the computer where the one who decides said OK, though another of theirs can let the other go', async () => {
    await laid();
    await ann.ok();
    await bo.ok();
    // (An OK of Bo's is to a swap that is made there.)
    expect([ann2.looks, await ann2.tend(), bo.swap.deal.n, bo.looks]).toEqual([[8, 3, false, false], [], 0, [8, 3, true, true]]);
    await ann2.back('iron', 1);
    // (They took it back into the pack of that one.)
    expect([ann2.pack, await ann2.tend(), bo.swap.deal.n, bo.swap.bound]).toEqual([[1, 0], [], 1, false]);
    // (Ann knows it.)
    expect([await bo.tend(), await ann.tend(), ann.looks]).toEqual([[{ other: ANN, is: 'off' }], [], [7, 3, false, false]]);
    // At another computer of Bo's their OK is binding, too, but what they get is for the pack of the first.
    for (const one of [ann, bo]) await one.ok();
    expect([bo2.swap.bound, await bo2.back('ice', 1), await ann.tend(), await bo2.tend(), bo2.pack]).toEqual([true, 0, [expect.objectContaining({ is: 'done' })], [], [0, 0]]);
    expect([(await bo.tend()).map(({ is }) => is), bo.pack]).toEqual([['done'], [7, 7]]);
  });

  it('is not said OK to, nor is anything taken, if the player has left by the time it is their turn, or their pack can’t be kept', async () => {
    await laid();
    const left = () => false;
    expect([await ann.does((m) => m.sayOk(BO, m.swapWith(BO), left)), ann.looks]).toEqual([false, [8, 3, false, false]]);
    full = true;
    ann.enter();
    stores.set('ann', new Map());
    expect(await ann.ok()).toBe('unsaved');
    full = false;
    ann.has({ iron: 12 });
    for (const one of [ann, bo]) await one.ok();
    // Nor is the swap made, until it can.
    full = true;
    expect([await ann.tend(), await ann.tend(), ann.looks]).toEqual([[{ other: BO, is: 'wants' }], [], [8, 3, true, true]]);
    full = false;
    ann.has({ iron: PACK_LIMIT });
    expect(await ann.tend()).toEqual([{ other: BO, is: 'done', gave: iron8, got: ice3, rest: ice3 }]);
    ann.has({ iron: 12 });
    // Bo's is, and waits, if theirs can't.
    full = true;
    expect(await bo.tend()).toEqual([{ other: ANN, is: 'done', gave: ice3, got: iron8, rest: iron8 }]);
    expect([await ann.take(), await bo.take()]).toEqual(['unsaved', 'unsaved']);
    full = false;
    expect([await ann.does((m) => m.takeWaiting(BO, left)), ann.pack]).toEqual([{ took: noOre(), rest: noOre() }, [12, 0]]);
    expect([await ann.take(), ann.pack, await bo.take(), bo.pack]).toEqual([{ took: ice3, rest: noOre() }, [12, 3], { took: iron8, rest: noOre() }, [8, 7]]);
  });
});

describe('🤝 what a player hears', () => {
  const wants = [{ other: ANN, is: 'wants' }];

  it('is that somebody has laid out a mat for the two, every time they do, and nothing of their own', async () => {
    for (const one of all()) expect(await one.tend()).toEqual([]);
    for (let i = 0; i < 2; i++) {
      near = true;
      await ann.layOut();
      expect([await ann.tend(), await bo.tend(), await bo.tend(), await cy.tend()]).toEqual([[], wants, [], []]);
      await goesBy(LONG, [ann, bo]);
      expect([await ann.tend(), await bo.tend(), await bo.tend(), bo.swap.out]).toEqual([[], [], [], false]);
    }
  });

  it('is that on a visit, too, if there is something of the other’s on it', async () => {
    await ann.layOut();
    await bo.put('ice', 3);
    bo.enter();
    expect(await bo.tend()).toEqual([]);
    await ann.put('iron', 8);
    await bo.back('ice');
    for (const one of [ann, bo]) one.enter();
    expect([await ann.tend(), await bo.tend(), await bo.tend()]).toEqual([[], wants, []]);
  });

  it('takes no turn at the pack as long as there is nothing to do', async () => {
    let turns = 0;
    vi.stubGlobal('navigator', { locks: { request: async (_: string, turn: () => unknown) => (turns++, turn()) } });
    await laid();
    turns = 0;
    for (const one of [ann, bo, cy]) await one.tend();
    await ann.back('iron');
    await bo.back('ice');
    await goesBy(LONG, [ann, bo]);
    expect(turns).toBe(2);
    await ann.tend();
    expect([turns, ann.swap.out]).toEqual([3, false]);
    for (const one of [ann, bo]) await one.tend();
    expect(turns).toBe(3);
    // Nor once a swap is made and both have it down, though Bo has no room for theirs.
    ann.has({ iron: 20 });
    bo.has({ iron: 40, ice: 10 });
    await laid();
    await bo.alone((m) => { for (let i = 0; i < 3; i++) m.stowOre('iron'); });
    for (const one of [ann, bo]) await one.ok();
    for (const one of [ann, bo]) expect((await one.tend()).map(({ is }) => is)).toEqual(['done']);
    turns = 0;
    for (const one of [ann, bo, ann, bo]) await one.tend();
    expect([turns, bo.swap.waits.a]).toEqual([0, oreOf({ iron: 8 })]);
    vi.stubGlobal('navigator', {});
  });

  it('is looked up without going into the mats of others, or through all the furniture', async () => {
    await laid();
    await cy.alone((m) => m.crates());
    const [get, entries] = [vi.spyOn(Y.Map.prototype, 'get'), vi.spyOn(Y.Map.prototype, 'entries')];
    expect([await cy.alone((m) => m.swaps()), get.mock.calls, entries.mock.calls]).toEqual([[], [], []]);
    expect((await ann.alone((m) => m.swaps())).map(({ mat, out }) => [mat, out])).toEqual([[ann.swap.mat, true]]);
    expect(entries).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

it('🤝 is not put off by records that make no sense', async () => {
  const { mat, on } = ann.swap;
  const records = ann.doc.getMap('crates');
  for (const opens of ['all', [], [CY]]) {
    records.set(`crate:${on.a}`, { by: ANN, at: 1, opens });
    expect([ann.m.swaps(), await ann.tend()]).toEqual([[], []]);
  }
  // One side alone is no mat, and the other is there again for whoever's pack knows of either.
  await laid();
  for (const one of [ann, bo]) await one.ok();
  records.delete(`crate:${on.b}`);
  expect(ann.m.onMat(mat)).toBeNull();
  expect([(await ann.tend()).map(({ is }) => is), ann.looks, ann.pack]).toEqual([['done'], [0, 0, false, false], [12, 3]]);
  // Nothing can be put where nothing says whose it is, nor taken from there.
  ann.has({ iron: 20 });
  const ice3 = oreOf({ ice: 3 });
  ann.doc.getMap('swaps').set(`made:${mat}:p`, { n: 0, a: oreOf({ iron: 8 }), b: ice3, before: { a: noOre(), b: noOre() } });
  records.delete(`crate:${on.b}`);
  expect([await ann.tend(), ann.m.cratedAll().crates.get(on.b)]).toEqual([[], undefined]);
  records.delete(`crate:${on.a}`);
  tell();
  expect([ann.swap.out, await ann.put('iron', 1), await ann.take(), ann.pack]).toEqual([true, 0, { took: noOre(), rest: ice3 }, [20, 0]]);
});

describe('🤝 what others see of it', () => {
  it('is whose it is, all that lies there, and who says OK', async () => {
    expect(cy.m.onMat(ann.swap.mat)).toBeNull();
    await laid();
    await bo.ok();
    const of = { a: ANN, b: BO };
    const seen = () => cy.m.onMat(ann.swap.mat);
    expect(seen()).toEqual({ of, ore: { a: oreOf({ iron: 8 }), b: oreOf({ ice: 3 }) }, ok: { a: false, b: true } });
    // What waits there for one of them lies there, too.
    bo.has({ ice: 7, iron: PACK_LIMIT - 9 });
    await ann.ok();
    for (const one of [ann, bo]) await one.tend();
    await ann.put('iron', 1);
    expect(seen()).toEqual({ of, ore: { a: oreOf({ iron: 7 }), b: noOre() }, ok: { a: false, b: false } });
  });
});
