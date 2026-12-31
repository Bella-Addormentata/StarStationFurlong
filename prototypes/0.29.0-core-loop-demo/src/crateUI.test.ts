// crateUI.ts tests: the panel moves what its buttons say, and who has left it takes nothing
// back.

import { beforeEach, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

const player = vi.hoisted(() => ({ me: { key: 'ann-key', name: 'Ann' } }));
vi.mock('./identity', () => ({ getPlayerId: () => player.me.name, getPlayerName: () => player.me.name }));
vi.mock('./keypair', () => ({ getIdentityPub: () => player.me.key, hasStoredIdentity: () => true }));

import type { Stays } from './armsHere';
import type { NotOn } from './closetHere';
import type { Place } from './crates';
import { createCrateUI } from './crateUI';
import { blocksInPaws } from './blocksHere';
import { kindOfPrint } from './books';
import { asCargo, unitsOf } from './cargo';
import { boxOf } from './crates';
import { bindCratesDoc, crateOf, noteCrateCount, writeCrate } from './cratesDoc';
import { moveCargo, newCrate } from './cratesHere';
import { setRoomStateArrivedCheck } from './croupier';
import { readyCuts } from './cuts';
import { bindFurnitureDoc, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { GARMENT } from './garment';
import { KNITS } from './knitTestKit';
import { goodsOf } from './knitting';
import { noMaterials } from './moduleBuild';
import { addMaterials, bindModuleBuildDoc, readRoomBuilds } from './moduleBuildDoc';
import { bindMovesDoc } from './movesDoc';
import { noOre, oreOf } from './ore';
import { readPack } from './orePack';
import { bayOf } from './racks';
import { inPaws } from './spoolHere';
import { bindWarehouseDoc } from './warehouseDoc';
import { askShare, letUse, roomsShare } from './warehouseHere';

const bo = { key: 'bo-key', name: 'Bo' };
const stores = new Map<string, Map<string, string>>();
let id = '';
let why: Stays | null = 'shut';
let stops: Place[] = [];
const pickUp = vi.fn();
const unpacked = vi.fn();
const putOn = vi.fn<(still: () => boolean) => Promise<NotOn | null>>(async () => null);
let floor: { x: number; z: number } | null = null;

/** This player's browser, with this in their pack. */
function play(who: typeof bo, ore: Parameters<typeof oreOf>[0]): void {
  player.me = who;
  stores.set(who.key, new Map([['ssf-ore-pack', JSON.stringify({ ...oreOf(ore), id: who.name })]]));
}

/** The panel, as far as it needs a document. */
function atCrate(edits = false, left = Infinity) {
  let on: ((e: unknown) => Promise<void>) | undefined;
  const panel = { style: {}, innerHTML: '', addEventListener: (_: string, press: typeof on) => { on = press; }, querySelector: () => null, contains: () => false, remove: vi.fn() };
  vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => (tag === 'canvas' ? { getContext: () => null, toDataURL: () => '' } : panel) });
  const ui = createCrateUI({ itemId: id, left: () => left, people: () => [bo], stops: () => stops, find: () => floor, editsRoom: () => edits, stays: () => why, pickUp, around: { editsRoom: () => edits, barred: () => false }, unpacked, putOn });
  ui.mount({ appendChild: () => undefined } as unknown as HTMLElement);
  return { ui, panel, press: (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } }) };
}

beforeEach(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stores.get(player.me.key)!.get(k) ?? null,
    setItem: (k: string, v: string) => { stores.get(player.me.key)!.set(k, v); },
  });
  vi.stubGlobal('navigator', {});
  setRoomStateArrivedCheck(() => true);
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindModuleBuildDoc(doc, 'home');
  bindCratesDoc(doc);
  bindWarehouseDoc(doc);
  bindMovesDoc(doc);
  writeFurnitureItem({ id: 'sofa', kind: 'sofa-back', pos: { x: 3, z: 3 }, rot: 0, movable: true });
  play({ key: 'ann-key', name: 'Ann' }, { iron: 20 });
  id = (newCrate(() => ({ x: 1, z: 2 })) as { id: string }).id;
  await moveCargo(id, 'in', 'iron', 5, { left: () => Infinity, editsRoom: () => true, back: noOre() });
});

it('moves as much as is picked, and lets the owner name others', async () => {
  const { panel, press } = atCrate();
  await press('amount:10');
  await press('in:iron');
  expect([crateOf(id)!.ore, readPack()]).toEqual([oreOf({ iron: 15 }), oreOf({ iron: 5 })]);
  expect(panel.innerHTML).toContain('15 / 50');
  await press(`for:${bo.key}`);
  expect(crateOf(id)!.label.opens).toEqual([bo]);
  await press('for:nobody');
  expect(crateOf(id)!.label.opens).toEqual([]);
});

it('has the room’s own building materials put in, by who may edit it, and taken out to build with', async () => {
  addMaterials({ ...noMaterials(), beam: 30, copper: 4 });
  expect(atCrate().panel.innerHTML).not.toContain('building materials');
  // (The ship around it can carry no more ore, but it has these aboard.)
  const { panel, press } = atCrate(true, 0);
  expect(panel.innerHTML).toMatch(/The ship can carry no more ore.*\+ 30 STEEL BEAMS.*\+ 4 COPPER PIPES/s);
  await press('in:iron');
  await press('in:beam');
  await press('amount:1');
  await press('in:pipe');
  expect([crateOf(id)!.ore, readRoomBuilds().stock]).toEqual([{ ...oreOf({ iron: 5 }), beam: 30, pipe: 1 }, { ...noMaterials(), copper: 3 }]);
  await press('amount:10');
  await press('out:beam');
  await press('out:nothing');
  expect([crateOf(id)!.ore.beam, readRoomBuilds().stock.beam, readPack()]).toEqual([20, 10, oreOf({ iron: 15 })]);
  expect(panel.innerHTML).toMatch(/TAKE OUT, for this room to build with.*− 10 STEEL BEAMS.*− 1 COPPER PIPE/s);
});

it('🧱 has metal blocks taken in the paws, a few at a time, and put back, and says what else stays in it', async () => {
  noteCrateCount(id, 'stock', { in: { ...noOre(), block: 2, valve: 4, motor: 1, plate: 9, panel: 3 }, out: noOre() });
  const { panel, press, ui } = atCrate();
  expect(panel.innerHTML).toMatch(/TAKE METAL BLOCKS IN YOUR PAWS/);
  expect(panel.innerHTML).toMatch(/Motors and valves stay in here: a WORKBENCH/);
  expect(panel.innerHTML).toMatch(/TAKE HULL PLATES IN YOUR PAWS, for a SHEET ROLLER.*paws:plate:4.*Flat panels stay in here: they are for the hull/s);
  expect(panel.innerHTML).not.toMatch(/PUT THEM BACK|paws:block:3|paws:plate:5/);
  await press('paws:block:2');
  expect(blocksInPaws()).toEqual({ crate: id, kind: 'block', units: 2 });
  ui.update?.(1);
  expect(panel.innerHTML).toMatch(/PUT THEM BACK/);
  expect(unitsOf(crateOf(id)!.ore, 'block')).toBe(2);
  await press('paws:block:0');
  expect(blocksInPaws()).toBeNull();
});

it('has it picked up, by who can, and says when it is only too heavy for that', async () => {
  const { ui, panel, press } = atCrate();
  const shown = (is: typeof why): string => {
    why = is;
    ui.update(0);
    return panel.innerHTML;
  };
  expect(shown('shut')).not.toMatch(/PICK IT UP|carry it/);
  expect(shown('heavy')).toContain('You can carry it in your arms with up to 25 units in it.');
  expect(shown(null)).toContain('PICK IT UP');
  // Or with a jack, if that is what they have in their hands.
  const pack = JSON.parse(stores.get('ann-key')!.get('ssf-ore-pack')!);
  stores.get('ann-key')!.set('ssf-ore-pack', JSON.stringify({ ...pack, arms: { kind: 'pallet-jack', id: 'jack', room: 'home' } }));
  expect(shown(null)).toContain('LIFT IT WITH YOUR PALLET JACK');
  expect(shown('shut')).not.toContain('LIFT IT');
  expect(pickUp).not.toHaveBeenCalled();
  await press('lift');
  expect(pickUp).toHaveBeenCalledOnce();
});

it('gives back what somebody has just put in, until they leave', async () => {
  play(bo, { iron: 8 });
  const first = atCrate();
  await first.press('in:iron');
  await first.press('amount:1');
  await first.press('out:iron');
  expect([crateOf(id)!.ore.iron, readPack().iron]).toEqual([12, 1]);
  // Another tab has the pack, and Bo has walked off by the time it is this one's turn.
  let turn = (): void => undefined;
  const wait = new Promise<void>((go) => { turn = go; });
  vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
  const pressed = ['in:iron', 'out:iron', 'in:iron'].map((what) => first.press(what));
  first.ui.unmount();
  expect(first.panel.remove).toHaveBeenCalled();
  turn();
  await Promise.all(pressed);
  expect([crateOf(id)!.ore.iron, readPack().iron]).toEqual([12, 1]);
  await atCrate().press('out:iron');
  expect(crateOf(id)!.ore.iron).toBe(12);
});

it('lets the owner take somebody off again who is neither here nor a friend', async () => {
  writeCrate(id, { ...crateOf(id)!.label, opens: [bo, { key: 'cy-key', name: 'Cy' }] });
  const { panel, press } = atCrate();
  expect(panel.innerHTML).toContain('for:cy-key');
  await press('for:cy-key');
  expect(crateOf(id)!.label.opens).toEqual([bo]);
});

it('📮 lets the owner send it to one of the stops, and keep it again', async () => {
  const [moon, mars] = [{ station: 'moon', room: 'moon-dock', name: 'Moon base' }, { station: 'mars', room: 'mars-dock', name: 'Mars' }];
  stops = [moon, mars];
  const { panel, press } = atCrate();
  const to = () => crateOf(id)!.label.to;
  expect(panel.innerHTML).toContain('SEND IT TO');
  await press('send:mars-dock');
  expect([to(), panel.innerHTML.includes('It goes to Mars.')]).toEqual([{ ...mars, at: expect.any(Number) }, true]);
  // What that pays, of what is in it, and then nothing.
  await moveCargo(id, 'in', 'iron', 12, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  await press('pay:iron:10');
  expect([crateOf(id)!.label.pays, panel.innerHTML.includes('Whoever takes it there gets 10 iron ore out of it.')]).toEqual([oreOf({ iron: 10 }), true]);
  await press('pay:');
  expect(crateOf(id)!.label.pays).toBeUndefined();
  // A ferry has other stops by now.
  stops = [mars];
  await press('send:moon-dock');
  expect(to()?.room).toBe('mars-dock');
  await press('send:');
  expect(to()).toBeUndefined();
  // Nobody else has these, and nothing comes of it either.
  play(bo, {});
  const other = atCrate();
  expect(other.panel.innerHTML).not.toContain('SEND IT TO');
  await other.press('send:mars-dock');
  expect(to()).toBeUndefined();
  play({ key: 'ann-key', name: 'Ann' }, {});
  await press('send:mars-dock');
  play(bo, {});
  await other.press('pay:iron:10');
  expect(crateOf(id)!.label.pays).toBeUndefined();
  stops = [];
});

it('🏬 gives the room its share of what goes into a crate in a rack, as the button said, and what is left back', async () => {
  writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  play(bo, { iron: 25 });
  askShare(10, true);
  const floor = atCrate();
  expect(floor.panel.innerHTML).not.toMatch(/for this room|FOR THE ROOM/);
  const { x, z, ...rest } = readAllFurniture().get(id)!;
  writeFurnitureItem({ id, pos: { x, z }, ...rest, bay: bayOf('rack', 1) });
  const { ui, panel, press } = atCrate();
  expect(panel.innerHTML).toMatch(/Of every 10 units of ore and ice that you put in, 1 is for this room\..*\+ 25 IRON ORE \(2 FOR THE ROOM\)/s);
  // (It does what it says, or nothing: a press that knows of none for the room does not.)
  for (const other of ['in:iron', 'in:iron:25/1/10', 'in:iron:24/2/10', 'in:iron:25/2/20']) await press(other);
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([5, 0, 25]);
  await press('in:iron:25/2/10');
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([28, 2, 0]);
  await press('out:iron');
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([5, 2, 23]);
  // Who may edit the room gives nothing.
  expect(atCrate(true).panel.innerHTML).not.toMatch(/for this room|FOR THE ROOM/);
  // It is as they were told, or it is not at all: somebody may ask for more while another tab has the pack.
  const meanwhile = async (what: string, then: () => unknown): Promise<void> => {
    let turn = (): void => undefined;
    const wait = new Promise<void>((go) => { turn = go; });
    vi.stubGlobal('navigator', { locks: { request: async (_: string, run: () => unknown) => { await wait; return run(); } } });
    const pressed = press(what);
    vi.stubGlobal('navigator', {});
    await then();
    turn();
    await pressed;
  };
  await press('amount:1');
  expect(panel.innerHTML).toContain('+ 1 IRON ORE<');
  await meanwhile('in:iron:1/0/10', () => askShare(20, true));
  expect([crateOf(id)!.ore.iron, readPack().iron]).toEqual([5, 23]);
  // Or that other tab puts in so many units that the next one would be for the room.
  const byHand = (most: number) => moveCargo(id, 'in', 'iron', most, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  await meanwhile('in:iron:1/0/20', () => byHand(9));
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([14, 2, 14]);
  // Or the crate, that was on the floor, stands in a rack by then, or the other way round.
  const [inRack, onFloor] = [bayOf('rack', 1), undefined].map((bay) => ({ id, pos: { x, z }, ...rest, ...(bay && { bay }) }));
  ui.update(0);
  expect(panel.innerHTML).toContain('+ 1 IRON ORE (1 FOR THE ROOM)');
  await meanwhile('in:iron:1/1/20', () => writeFurnitureItem(onFloor));
  await meanwhile('in:iron', () => writeFurnitureItem(inRack));
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([14, 2, 14]);
  await press('in:iron:1/1/20');
  expect([crateOf(id)!.ore.iron, roomsShare().ore.iron, readPack().iron]).toEqual([14, 3, 13]);
  // Nor does anything go in once they may not.
  letUse('nobody', true);
  ui.update(0);
  expect([panel.innerHTML.includes('The racks here are not for you to put something in.'), panel.innerHTML.includes('in:iron')]).toEqual([true, false]);
  await press('in:iron:1/0/20');
  expect([crateOf(id)!.ore.iron, readPack().iron]).toEqual([14, 13]);
});

it('🏬 puts as much into a crate in a rack as the button said, or nothing, also where none of that is for the room yet', async () => {
  writeFurnitureItem({ id: 'rack', kind: 'cargo-rack', pos: { x: 0, z: 0 }, rot: 0, movable: true });
  play(bo, { iron: 9 });
  askShare(10, true);
  const { x, z, ...rest } = readAllFurniture().get(id)!;
  const on = (bay?: string): void => writeFurnitureItem({ id, pos: { x, z }, ...rest, ...(bay && { bay }) });
  on(bayOf('rack', 1));
  const { ui, panel, press } = atCrate();
  const has = (): unknown[] => [crateOf(id)!.ore.iron, readPack().iron];
  expect(panel.innerHTML).toContain('data-press="in:iron:9/0/10"');
  // Another tab has put some of them somewhere else, and this one has yet to say so.
  const fewer = (iron: number): void => { stores.get('bo-key')!.set('ssf-ore-pack', JSON.stringify({ ...oreOf({ iron }), id: 'Bo' })); };
  fewer(4);
  await press('in:iron:9/0/10');
  expect([has(), panel.innerHTML.includes('+ 4 IRON ORE<')]).toEqual([[5, 4], true]);
  // Where the room asks for nothing, that is so, too: it may ask for something by the time it goes in.
  askShare(0, true);
  ui.update(0);
  expect(panel.innerHTML).toContain('data-press="in:iron:4/0/0"');
  askShare(20, true);
  await press('in:iron:4/0/0');
  expect(has()).toEqual([5, 4]);
  await press('in:iron:4/0/20');
  expect(has()).toEqual([9, 0]);
  // On the floor nothing is for the room, and as many go in as there are.
  on();
  fewer(3);
  ui.update(0);
  expect(panel.innerHTML).toContain('data-press="in:iron"');
  fewer(2);
  await press('in:iron');
  expect(has()).toEqual([11, 0]);
});

it('🛠️ unpacks a machine there, by who may edit the room, or takes it apart at the second press', async () => {
  const parts = { ...noMaterials(), beam: 4, plate: 2 };
  const box = (): string => {
    const { id: one } = newCrate(() => ({ x: 4, z: 4 })) as { id: string };
    noteCrateCount(one, 'before', { in: asCargo(parts), out: noOre() });
    writeCrate(one, { ...crateOf(one)!.label, holds: { kind: 'workbench', parts } });
    return one;
  };
  id = box();
  // (There is no floor for it in these tests, unless they say so.)
  const guest = atCrate(false);
  expect(guest.panel.innerHTML).toContain('It can only be unpacked where you may change the room.');
  await guest.press('unpack');
  expect([unpacked.mock.calls, crateOf(id)!.stands]).toEqual([[], true]);
  const { panel, press } = atCrate(true);
  await press('unpack');
  expect(panel.innerHTML).toContain('There is not enough free floor for it near you.');
  await press('apart');
  expect(panel.innerHTML).toContain('PRESS AGAIN');
  expect(panel.innerHTML).not.toContain('free floor');
  // (Something else in between, and it takes two more.)
  await press('for:all');
  await press('apart');
  expect(boxOf(crateOf(id)!)).not.toBeNull();
  await press('apart');
  expect([boxOf(crateOf(id)!), crateOf(id)!.ore]).toEqual([null, asCargo(parts)]);
  expect(panel.innerHTML).toContain('− 4 STEEL BEAMS');

  id = box();
  floor = { x: 6, z: 6 };
  await atCrate(true).press('unpack');
  floor = null;
  expect(unpacked.mock.calls).toEqual([['workbench']]);
  expect([...readAllFurniture().values()].filter(({ kind }) => kind === 'workbench')).toHaveLength(1);
});

it('🧵 has a garment put on, by who may open its box, and says why that can’t be', async () => {
  const [[cut], knit] = [readyCuts(), KNITS[1]];
  id = (newCrate(() => ({ x: 4, z: 4 })) as { id: string }).id;
  noteCrateCount(id, 'before', { in: goodsOf(knit), out: noOre() });
  writeCrate(id, { ...crateOf(id)!.label, holds: { kind: GARMENT, parts: noMaterials(), goods: goodsOf(knit), garment: { cut, knit, by: { key: 'ann-key', name: 'Ann' } } } });
  const { panel, press } = atCrate(false);
  expect(panel.innerHTML).toContain('WHO CAN HAVE IT');
  putOn.mockResolvedValueOnce('clothes');
  await press('wear');
  expect([putOn.mock.calls.length, panel.innerHTML.includes('12 clothes')]).toEqual([1, true]);
  await press('wear');
  expect([putOn.mock.calls.length, panel.innerHTML.includes('12 clothes')]).toEqual([2, false]);
  await press('apart');
  expect(panel.innerHTML).toContain('ONLY COTTON AND DYES ARE LEFT THEN');
  player.me = bo;
  stores.set(bo.key, new Map());
  expect(atCrate(false).panel.innerHTML).not.toContain('data-press="wear"');
});

it('📖 has a book that they take out in the paws, and no paper', async () => {
  const kind = kindOfPrint({ what: 'skill', skill: 'metalwork', vol: 1, to: 25, title: 'Tin', by: bo, cover: 'card' });
  play({ key: 'ann-key', name: 'Ann' }, { pageblank: 3, [kind]: 1 });
  for (const one of ['pageblank', kind] as const) await moveCargo(id, 'in', one, 9, { left: () => Infinity, editsRoom: () => false, back: noOre() });
  const { press } = atCrate();
  await press('out:pageblank');
  expect([readPack().pageblank, inPaws()]).toEqual([3, null]);
  await press(`out:${kind}`);
  expect([readPack()[kind], inPaws()]).toEqual([1, kind]);
});
