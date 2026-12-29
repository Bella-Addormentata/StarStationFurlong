// gasCanUI.ts tests: the panel of a gas can does what its buttons say, in a room with real records.

import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key }));

import type { Stays } from './armsHere';
import type { Place } from './crates';
import { bindCratesDoc, crateOf, crates } from './cratesDoc';
import { newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { FURNITURE, type FurnitureItem } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, writeFurnitureItem } from './furnitureDoc';
import { cansBeside, createGasCanUI } from './gasCanUI';
import { bindIceFuelDoc, noteIceFuel } from './iceFuelDoc';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { bindShipDoc, readPropellants, writeFuelLevel } from './shipDoc';
import { bindTapsDoc } from './tapsDoc';
import { bindWarehouseDoc } from './warehouseDoc';
import { bindWaterDoc } from './waterDoc';

const [ann, bo] = ['Ann', 'Bo'].map((name) => ({ key: `${name.toLowerCase()}-key`, name }));
const stores = new Map<string, Map<string, string>>();
const piece = (id: string, kind: FurnitureItem['kind']): FurnitureItem => ({ id, kind, pos: { x: 9, z: 9 }, rot: 0, movable: true });
let id = '';
let why: Stays | null = 'big';
let stops: Place[] = [];
let full = false;
const pickUp = vi.fn();

const put = (x: number, of: 'can' | 'crate' = 'can', when = 5): string => (newCrate(() => ({ x, z: 2 }), when, of) as { id: string }).id;
const inIt = (can = id): Record<string, number> => Object.fromEntries(Object.entries(crateOf(can)!.ore).filter(([, n]) => n > 0));
const tanks = (): number[] => { const { hydrogen, oxygen } = readPropellants(400); return [hydrogen, oxygen]; };

/** The panel, as far as it needs a document. */
function atCan(edits = true, left = Infinity) {
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: () => panel });
  const ui = createGasCanUI({ itemId: id, left: () => left, people: () => [bo], stops: () => stops, find: () => null, editsRoom: () => edits, stays: () => why, pickUp });
  const mount = (): void => ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
  mount();
  return { ui, mount, panel, press: (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }) };
}

const before = FURNITURE.splice(0);
afterAll(() => { FURNITURE.splice(0, FURNITURE.length, ...before); });
beforeEach(() => {
  [player.me, why, stops, full] = [ann, 'big', [], false];
  for (const who of [ann, bo]) stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ id: who.name })]]));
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
  bindWarehouseDoc(doc);
  bindShipDoc(doc);
  bindIceFuelDoc(doc);
  bindTapsDoc(doc);
  bindWaterDoc(doc);
  FURNITURE.splice(0, FURNITURE.length, ...[0, 1, 2, 3].map((i) => piece(`tank-${i}`, 'fuel-tank')));
  writeFurnitureItem(piece('sofa', 'sofa-back'));
  writeFuelLevel(100, 400);
  noteIceFuel('Zoe', 240);
  id = put(1);
  pickUp.mockClear();
});

it('fills it and empties it by as much as is picked, out of this module’s tanks', async () => {
  const { panel, press } = atCan();
  expect(panel.innerHTML).toMatch(/IT IS EMPTY.*\+ 240 HYDROGEN.*\+ 240 OXYGEN/s);
  await press('part:tenth');
  await press('in:hydrogen');
  expect([inIt(), tanks()]).toEqual([{ hydrogen: 100 }, [240, 340]]);
  await press('part:half');
  await press('in:oxygen');
  expect(inIt()).toEqual({ hydrogen: 100 });
  await press('in:hydrogen');
  expect([inIt(), tanks(), panel.innerHTML.includes('240 of 1,000')]).toEqual([{ hydrogen: 240 }, [100, 340], true]);
  await press('part:nothing');
  await press('out:nothing');
  await press('part:tenth');
  await press('out:hydrogen');
  expect([inIt(), tanks()]).toEqual([{ hydrogen: 140 }, [200, 340]]);
  // Somebody who may not change this module can't take anything out of its tanks, and a ship that is full carries no more.
  for (const other of [atCan(false), atCan(true, 0)]) {
    expect(other.panel.innerHTML).not.toContain('data-press="in:');
    await other.press('in:hydrogen');
    expect(inIt()).toEqual({ hydrogen: 140 });
  }
});

it('pours it over into one beside it, the nearest of which it names', async () => {
  const by = (of: string): string[] => cansBeside(of).map((one) => one.id);
  // (The hose does not reach the second one.)
  const [far, over, crate] = [put(4.9), put(5.1), put(1.5, 'crate')];
  expect([by(id), by(over), by(crate), by('nobody')]).toEqual([[far], [far], [id, far, over], []]);
  // There is room for four of them.
  const [near, ...more] = [2, 2.5, 3, 3.5].map((x) => put(x));
  expect([by(id), crates().some((one) => one.id === crate)]).toEqual([[near, ...more], true]);
  const { panel, press } = atCan();
  await press('in:oxygen');
  expect(panel.innerHTML).toContain(`data-press="out:oxygen:${near}"`);
  expect(panel.innerHTML).not.toContain(crate);
  await press('part:tenth');
  await press(`out:oxygen:${near}`);
  await press(`out:oxygen:${crate}`);
  expect([inIt(), inIt(near), inIt(crate), tanks()]).toEqual([{ oxygen: 140 }, { oxygen: 100 }, {}, [340, 100]]);
  // One that somebody is on their way with is not beside it any more.
  deleteFurnitureItem(near);
  expect(by(id)).toEqual([...more, far]);
});

it('gives back what somebody has just put in, until they leave', async () => {
  player.me = bo;
  const { ui, mount, panel, press } = atCan();
  await press('part:tenth');
  await press('in:hydrogen');
  expect(panel.innerHTML).toContain('PUT BACK what you just took out of the tanks');
  await press('in:hydrogen');
  await press('out:hydrogen');
  expect(inIt()).toEqual({ hydrogen: 100 });
  // Another tab has the pack, and Bo has walked off by the time it is this one's turn.
  for (const what of ['out:hydrogen', 'in:hydrogen']) {
    let turn = (): void => undefined;
    const wait = new Promise<void>((go) => { turn = go; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
    const pressed = press(what);
    ui.unmount();
    turn();
    await pressed;
    expect([what, inIt(), tanks()]).toEqual([what, { hydrogen: 100 }, [240, 340]]);
    mount();
  }
  expect(panel.innerHTML).not.toContain('PUT BACK');
  await press('out:hydrogen');
  expect(inIt()).toEqual({ hydrogen: 100 });
});

it('says so where nothing comes of it, as the pack can’t be kept, or where nobody knows whose it is', async () => {
  const { ui, panel, press } = atCan();
  full = true;
  await press('in:hydrogen');
  expect([inIt(), tanks(), /saved|storage/i.test(panel.innerHTML)]).toEqual([{}, [340, 340], true]);
  full = false;
  await press('in:hydrogen');
  expect(/saved|storage/i.test(panel.innerHTML)).toBe(false);
  deleteFurnitureItem(id);
  id = 'can-of-nobody';
  ui.update(0);
  expect(atCan().panel.innerHTML).toContain('Nothing says whose this one is, so it stays shut.');
});

it('lets its owner name others and send it to a stop, and has it lifted or taken away', async () => {
  stops = [{ station: 'moon', room: 'moon-dock', name: 'Moon base' }];
  const { ui, panel, press } = atCan();
  await press('for:bo-key');
  await press('send:moon-dock');
  expect(crateOf(id)!.label).toMatchObject({ opens: [bo], to: { room: 'moon-dock' } });
  await press('send:mars-dock');
  expect(crateOf(id)!.label.to?.room).toBe('moon-dock');
  await press('send:');
  await press('for:nobody');
  expect([crateOf(id)!.label.opens, crateOf(id)!.label.to]).toEqual([[], undefined]);
  expect(panel.innerHTML).toContain('get one on the PACK page of your phone');
  for (const [is, there] of [['shut', false], [null, true]] as const) {
    why = is;
    ui.update(0);
    expect([panel.innerHTML.includes('LIFT IT WITH YOUR PALLET JACK'), panel.innerHTML.includes('get one on the PACK page')]).toEqual([there, false]);
  }
  await press('lift');
  expect(pickUp).toHaveBeenCalledOnce();
  // Bo has no names to pick from at one of Ann's, nor stops.
  player.me = bo;
  const other = atCan();
  expect(other.panel.innerHTML).not.toMatch(/data-press="(for|send):/);
  await other.press('send:moon-dock');
  expect(crateOf(id)!.label.to).toBeUndefined();
  player.me = ann;
  await press('in:hydrogen');
  expect(panel.innerHTML).not.toContain('data-press="away"');
  await press('away');
  await press('out:hydrogen');
  expect([crateOf(id)?.stands, panel.innerHTML.includes('data-press="away"')]).toEqual([true, true]);
  await press('away');
  expect(crateOf(id)?.stands ?? false).toBe(false);
});
