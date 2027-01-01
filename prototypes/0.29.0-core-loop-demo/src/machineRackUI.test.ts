// machineRackUI.ts tests: what the buttons at a rack for machines do, with the room's records.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann', getDefaultRoomId: () => 'home' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key', hasStoredIdentity: () => true }));

import { quoteFor } from './armsHere';
import { bindCratesDoc } from './cratesDoc';
import { setRoomStateArrivedCheck } from './croupier';
import { FURNITURE } from './furniture';
import type { FurnitureItem, FurnitureKind } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { createMachineRackUI } from './machineRackUI';
import { bindModuleBuildDoc } from './moduleBuildDoc';
import { inArms } from './orePack';
import { setGridHere } from './powerState';
import { bayOf } from './racks';
import { activeRoomId, loadRoomInventory } from './roomInventory';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, bay?: string): FurnitureItem => ({ id, kind, pos: { x, z }, rot: 1, movable: true, ...(bay !== undefined && { bay }) });

let [arrived, edits] = [true, true];
let kept: 'route' | null = null;
let barred = false;
let on: ((e: unknown) => Promise<void>) | undefined;
const host = { id: '', style: {}, innerHTML: '', contains: () => false, remove: () => {}, addEventListener: (_: string, heard: typeof on) => { on = heard; } };
const press = (what: string) => on!({ stopPropagation() {}, target: { closest: () => ({ getAttribute: () => what }) } });
const reads = (): string => host.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
/** All the room's machines, with the slots that they are in. */
const machines = (): Array<[string, string | undefined]> => [...readAllFurniture()].filter(([, { kind }]) => !['machine-rack', 'wall-computer', 'sofa-back'].includes(kind)).map(([, { kind, bay }]) => [kind, bay]);

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  [arrived, edits, kept, barred] = [true, true, null, false];
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal('document', { activeElement: null, createElement: () => host });
  vi.stubGlobal('window', { dispatchEvent: () => true, location: { search: '' } });
  const doc = new Y.Doc();
  setRoomStateArrivedCheck(() => arrived);
  bindModuleBuildDoc(doc, 'home');
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
  place(piece('rack', 'machine-rack', 1.5, 2.5), piece('wall', 'wall-computer', 0, 5.97));
});
/** It stands in the room, and is drawn there. */
function place(...items: FurnitureItem[]): void {
  items.forEach(writeFurnitureItem);
  FURNITURE.splice(0, FURNITURE.length, ...[...readAllFurniture()].map(([id, { x, z, ...rec }]) => ({ id, pos: { x, z }, ...rec })));
}

let spot: { x: number; z: number; rot?: 0 | 1 | 2 | 3 } | null = { x: -3, z: -2 };
function open() {
  spot = { x: -3, z: -2 };
  const deps = {
    itemId: 'rack', goTo: vi.fn(), takeOut: vi.fn(), putIn: vi.fn(), floorFor: vi.fn(() => spot),
    around: { editsRoom: () => edits, inUse: () => false, left: () => Infinity, kept: () => kept, barred: () => barred, isAt: () => false },
  };
  const ui = createMachineRackUI(deps);
  ui.mount({ appendChild: () => {} } as unknown as HTMLElement);
  return { ...deps, ui };
}

describe('at a rack for machines', () => {
  it('has all the power of the station, also what fuel cells give whose hydrogen no hose brings here', () => {
    const tanks = (gives: number) => ({ rooms: [], held: 8000, hold: 10_000, gives, most: 5000, takes: 0, rate: 0, tanks: [] });
    setGridHere({ modules: [], use: 9000, make: 4000, shore: [], comes: 0, short: 0, hydrogen: tanks(3000), apart: [tanks(2000)] });
    open();
    expect(reads()).toContain('9 kW used of 9 kW.');
    setGridHere(null);
  });

  it('a new machine goes in the slots that the button said', async () => {
    open();
    await press('page:add');
    expect(reads()).toContain('MEDIUM for 4 slots 1–2');
    await press('new:air-scrubber:0');
    await press('page:add');
    await press('new:electrolysis-small:2');
    expect(machines()).toEqual([['air-scrubber', 'rack:0'], ['electrolysis-small', 'rack:2']]);
    // It has the place of the rack, and is turned as that is.
    expect([...readAllFurniture().values()].filter(({ kind }) => kind !== 'wall-computer').map(({ x, z, rot }) => [x, z, rot])).toEqual(Array(3).fill([1.5, 2.5, 1]));
    // It says so right away, and shows the slots again.
    expect(reads()).toMatch(/SLOT 4 free SLOT 3 SMALL ELECTROLYSIS MACHINE oxygen for 2 MORE SLOTS 1 TO 2 AIR SCRUBBER carbon of 4 MORE ADD A MACHINE/);
  });

  it('nothing goes in slots that somebody else has just filled, nor anything that is no machine', async () => {
    const { ui } = open();
    await press('page:add');
    place(piece('b', 'fuel-cell-small', 0, 0, bayOf('rack', 1)));
    await press('new:air-scrubber:0');
    expect([machines(), reads().includes('Somebody else was faster.')]).toEqual([[['fuel-cell-small', 'rack:1']], true]);
    await press('new:cargo-crate:0');
    await press('new:air-scrubber:1');
    await press('new:air-scrubber:9');
    expect(machines()).toHaveLength(1);
    // The rack is gone.
    deleteFurnitureItem('rack');
    ui.update(0);
    await press('new:air-scrubber:2');
    expect(machines()).toEqual([['fuel-cell-small', undefined]]);
  });

  it('only who may edit the room does that, once it is there, and only what the ship’s route lets aboard', async () => {
    open();
    edits = false;
    await press('new:air-scrubber:0');
    expect([machines(), reads()]).toEqual([[], expect.stringContaining('Only who may edit this room')]);
    [edits, arrived] = [true, false];
    await press('new:air-scrubber:0');
    expect([machines(), reads()]).toEqual([[], expect.stringContaining('This room is still coming in')]);
    [arrived, barred] = [true, true];
    await press('new:air-scrubber:0');
    expect([machines(), /route/.test(reads())]).toEqual([[], true]);
    barred = false;
    await press('new:air-scrubber:0');
    expect(machines()).toHaveLength(1);
  });

  it('one that stands on the floor of the room goes in, as the same one', async () => {
    place(piece('old', 'fuel-cell', -4, -4), piece('sofa', 'sofa-back', 4, 4));
    open();
    await press('page:add');
    expect(reads()).toMatch(/FROM THE FLOOR OF THIS ROOM SLOTS 1 TO 2 FUEL CELL PUT IT IN BACK/);
    await press('move:2:old');
    expect(readAllFurniture().get('old')).toEqual({ kind: 'fuel-cell', x: 1.5, z: 2.5, rot: 1, movable: true, bay: 'rack:2' });
    // Not one that is gone from there, or never was one.
    await press('move:0:old');
    expect([readAllFurniture().get('old')!.bay, reads().includes('Somebody else was faster.')]).toEqual(['rack:2', true]);
    await press('move:0:sofa');
    expect(readAllFurniture().get('sofa')!.bay).toBeUndefined();
  });

  it('one of them is set on the floor, where there is room, or put away', async () => {
    place(piece('a', 'air-scrubber', 0, 0, bayOf('rack', 0)), piece('b', 'fuel-cell', 0, 0, bayOf('rack', 2)));
    const { floorFor } = open();
    await press('of:a');
    expect(reads()).toContain('AIR SCRUBBER · SLOTS 1 TO 2');
    spot = null;
    await press('down:a');
    expect([machines()[0], reads().includes('There is no room')]).toEqual([['air-scrubber', 'rack:0'], true]);
    spot = { x: -3, z: -2, rot: 2 };
    await press('down:a');
    expect(readAllFurniture().get('a')).toEqual({ kind: 'air-scrubber', x: -3, z: -2, rot: 2, movable: true });
    // (Room is looked for as for one on the floor, and not in a rack.)
    expect((floorFor.mock.lastCall as unknown as [FurnitureItem])[0]).not.toHaveProperty('bay');
    await press('away:b');
    expect([readAllFurniture().has('b'), loadRoomInventory(activeRoomId())]).toEqual([false, [expect.objectContaining({ kind: 'fuel-cell' })]]);
    // Not twice, and nothing that is not in here.
    await press('away:b');
    await press('away:a');
    expect([readAllFurniture().has('a'), loadRoomInventory(activeRoomId()).length, reads().includes('Somebody else was faster.')]).toEqual([true, 1, true]);
  });

  it('leaves all of them where they are for who may not change that', async () => {
    place(piece('a', 'air-scrubber', 0, 0, bayOf('rack', 0)));
    open();
    kept = 'route';
    await press('down:a');
    await press('away:a');
    expect([machines(), /route/.test(reads())]).toEqual([[['air-scrubber', 'rack:0']], true]);
    [kept, edits] = [null, false];
    await press('down:a');
    await press('away:a');
    expect(machines()).toEqual([['air-scrubber', 'rack:0']]);
  });

  it('has the player go to one, take it out, or put in what they brought, as they were told of it', async () => {
    place(piece('a', 'electrolysis-small', 0, 0, bayOf('rack', 0)));
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p', arms: { kind: 'scrubber-small', id: 'x', room: 'other' } }));
    const { goTo, takeOut, putIn, around } = open();
    expect(reads()).toContain('In your arms: a small air scrubber.');
    const quote = quoteFor(inArms(), around);
    expect(host.innerHTML).toContain(`data-press="put:3:${quote}"`);
    await press(`put:3:${quote}`);
    await press('of:a');
    // (With full arms they can't take anything out.)
    expect(host.innerHTML).not.toContain('take:');
    store.set('ssf-ore-pack', JSON.stringify({ id: 'p' }));
    await press('page:slots');
    await press('of:a');
    expect(host.innerHTML).toContain('take:a');
    await press('go:a');
    await press('take:a');
    expect([goTo.mock.calls, takeOut.mock.calls, putIn.mock.calls, machines().length]).toEqual([[['a']], [['a']], [['rack:3', quote]], 1]);
    // (What is different about another one is that it is another one.)
    expect(quote).toBe('x');
  });
});
