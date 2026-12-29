// swapUI.ts tests: at a mat the two of them put something down, say OK to what they see there,
// and have what the other gave. A button does what it says, or nothing.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { Named } from './crates';
import { bindCratesDoc } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { bindFurnitureDoc, writeFurnitureItem } from './furnitureDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { createSwapUI } from './swapUI';
import { bindSwapsDoc } from './swapsDoc';
import { layOut, swapWith, tendSwaps } from './swapsHere';

const [ann, bo] = [{ key: 'ann-key', name: 'Ann' }, { key: 'bo-key', name: 'Bo' }];
const stores = new Map<string, Map<string, string>>();
let full = false;
let left = Infinity;
let here = true;

type Panel = ReturnType<typeof atMat>;
/** The panel of one of them, as far as it needs a document. */
function atMat(me: Named, other: Named) {
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
  player.me = me;
  const ui = createSwapUI({ other, left: () => left, isHere: () => here });
  ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
  /** As they see it now. */
  const look = (): string => {
    player.me = me;
    ui.update!(0.1);
    return panel.innerHTML;
  };
  return {
    ui,
    reads: (): string => look().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '),
    buttons: (): string[] => [...look().matchAll(/data-press="([^"]*)"/g)].map(([, what]) => what.replace(/&quot;/g, '"')),
    async press(what: string): Promise<void> {
      player.me = me;
      await on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
    },
    /** The button that this is the beginning of, as they see it now. */
    find(what: string): string {
      return this.buttons().find((one) => one.startsWith(what))!;
    },
  };
}
const okOf = (panel: Panel): string => panel.find('ok:');
/** Both games do what there is to do. */
async function tend(): Promise<void> {
  for (const me of [ann, bo, ann, bo]) {
    player.me = me;
    await tendSwaps({ isHere: () => here, amHere: () => true, isAt: () => true });
  }
}
const packOf = (me: Named) => {
  player.me = me;
  return readPack();
};

let [atAnns, atBos] = [] as unknown as [Panel, Panel];
beforeEach(() => {
  [full, left, here] = [false, Infinity, true];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (full) throw new Error('quota');
      stores.get(player.me.key)!.set(k, v);
    },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  bindSwapsDoc(doc);
  writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ iron: 20 }), id: 'ann' })]]));
  stores.set(bo.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ ice: 12, copper: 5 }), id: 'bo' })]]));
  player.me = ann;
  layOut(bo, () => ({ x: 1, z: 2 }));
  [atAnns, atBos] = [atMat(ann, bo), atMat(bo, ann)];
});

it('has both put something down, take some of it back, and say OK, and then each has what the other gave', async () => {
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press('amount:all');
  for (const what of ['in:ice', 'in:copper', 'amount:1', 'out:copper']) await atBos.press(atBos.find(what));
  await atBos.press('out:nothing:1');
  expect([atAnns.reads(), atBos.reads()]).toEqual([
    expect.stringMatching(/SWAP WITH BO YOU GIVE 10 iron ore\. .* BO GIVES 4 copper ore and 12 ice\./), expect.stringMatching(/SWAP WITH ANN YOU GIVE 4 copper ore and 12 ice\. .* ANN GIVES 10 iron ore\./)]);
  await atAnns.press(okOf(atAnns));
  expect([atAnns.buttons(), atAnns.reads().includes('You said OK.'), atBos.reads().includes('Ann says OK to this.')]).toEqual([['not'], true, true]);
  await atBos.press(okOf(atBos));
  await tend();
  expect([packOf(ann), packOf(bo), atAnns.reads()]).toEqual([oreOf({ iron: 10, ice: 12, copper: 4 }), oreOf({ iron: 10, copper: 1 }), expect.stringContaining('YOU GIVE Nothing yet.')]);
});

it('says OK to what the player saw there, or to nothing', async () => {
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press(atBos.find('in:ice'));
  const saw = okOf(atAnns);
  // (Bo is faster than Ann's next look at it.)
  await atBos.press(atBos.find('out:ice'));
  await atBos.press('amount:1');
  await atBos.press(atBos.find('in:ice'));
  await atAnns.press(saw);
  expect([swapWith(bo).ok.a, atAnns.reads().includes('You said OK')]).toEqual([false, false]);
  await atAnns.press(okOf(atAnns));
  expect(swapWith(bo).ok.a).toBe(true);
  await atAnns.press('not');
  expect(swapWith(bo).ok.a).toBe(false);
});

it('moves no more than the button said, though there is more by now, or as much as there still is', async () => {
  const has = (iron: number): void => { stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ iron }), id: 'ann' })]])); };
  await atAnns.press('amount:all');
  const said = atAnns.find('in:iron');
  has(30);
  await atAnns.press(said);
  expect([atAnns.reads(), packOf(ann)]).toEqual([expect.stringContaining('YOU GIVE 20 iron ore.'), oreOf({ iron: 10 })]);
  has(5);
  await atAnns.press(said);
  expect([atAnns.reads(), packOf(ann)]).toEqual([expect.stringContaining('YOU GIVE 25 iron ore.'), noOre()]);
});

it('does nothing any more once the player has left it, while another tab has the pack', async () => {
  // (There is something for Ann to take, too.)
  stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ iron: 50 }), id: 'ann' })]]));
  await atAnns.press('amount:1');
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press(atBos.find('in:ice'));
  await atAnns.press(okOf(atAnns));
  await atBos.press(okOf(atBos));
  await tend();
  await atAnns.press('amount:10');
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press(atBos.find('in:ice'));
  const before = [packOf(ann), swapWith(bo).lie, swapWith(bo).waits.b, swapWith(bo).ok.a];
  expect(before).toEqual([oreOf({ iron: 39, ice: 1 }), { a: oreOf({ iron: 10 }), b: oreOf({ ice: 2 }) }, oreOf({ ice: 9 }), false]);
  let turn = (): void => {};
  vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => new Promise((done) => { turn = () => done(run()); }) } });
  for (const what of ['take', 'in:iron', 'out:iron', 'ok:']) {
    const panel = atMat(ann, bo);
    const pressed = panel.press(panel.find(what));
    panel.ui.unmount();
    turn();
    await pressed;
    expect([packOf(ann), swapWith(bo).lie, swapWith(bo).waits.b, swapWith(bo).ok.a], what).toEqual(before);
  }
});

it('takes an OK back all the same, though they have left it by then: they would think that they are out of it', async () => {
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press(atBos.find('in:ice'));
  for (const [me, other, panel] of [[ann, bo, atAnns], [bo, ann, atBos]] as const) {
    await panel.press(okOf(panel));
    const side = me === ann ? 'a' : 'b';
    expect(swapWith(other).ok[side]).toBe(true);
    let turn = (): void => {};
    vi.stubGlobal('navigator', { locks: { request: (_: string, run: () => unknown) => new Promise((done) => { turn = () => done(run()); }) } });
    const pressed = panel.press(panel.find('not'));
    panel.ui.unmount();
    turn();
    await pressed;
    vi.stubGlobal('navigator', {});
    expect(swapWith(other).ok[side]).toBe(false);
  }
});

it('has them take what they got once there is room for it, and says why nothing came of a button', async () => {
  stores.set(ann.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf({ iron: 50 }), id: 'ann' })]]));
  await atAnns.press('amount:1');
  await atAnns.press(atAnns.find('in:iron'));
  await atBos.press(atBos.find('in:ice'));
  await atAnns.press(okOf(atAnns));
  await atBos.press(okOf(atBos));
  await tend();
  expect([packOf(ann), atAnns.reads()]).toEqual([oreOf({ iron: 49, ice: 1 }), expect.stringMatching(/9 ice on Bo’s side: that is yours now\. Your pack is full\./)]);
  expect(atAnns.buttons()).not.toContain('take');
  await atAnns.press('amount:10');
  await atAnns.press(atAnns.find('in:iron'));
  expect(atAnns.buttons()).toContain('take');
  await atBos.press(atBos.find('in:ice'));
  full = true;
  for (const what of ['take', 'in:iron', 'out:iron', 'ok:']) {
    await atAnns.press(atAnns.find(what));
    expect(atAnns.reads()).toContain('Your pack cannot be saved in this browser');
  }
  full = false;
  await atAnns.press('take');
  expect([packOf(ann), atAnns.reads().includes('cannot be saved')]).toEqual([oreOf({ iron: 39, ice: 10 }), false]);
});

it('says who is not there, and what the ship can not carry', async () => {
  [here, left] = [false, 0];
  expect(atAnns.reads()).toMatch(/Bo is not here now\. What is on the mat stays there\..*The ship can carry no more ore, on a mat either\./);
  left = 3;
  await atAnns.press(atAnns.find('in:iron'));
  expect(swapWith(bo).lie.a).toEqual(oreOf({ iron: 3 }));
});
