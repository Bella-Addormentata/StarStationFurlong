// racksHere.ts tests: what stands in the racks of a room, as its records have it at any time.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

vi.mock('./identity', () => ({ getPlayerId: () => 'Ann', getPlayerName: () => 'Ann' }));
vi.mock('./keypair', () => ({ getIdentityPub: () => 'ann-key' }));

import { bindCratesDoc, isFullOfCrates, writeCrate } from './cratesDoc';
import { MAX_CRATES } from './crates';
import type { FurnitureItem, FurnitureKind, Rot } from './furniture';
import { bindFurnitureDoc, deleteFurnitureItem, readAllFurniture, writeFurnitureItem } from './furnitureDoc';
import { bayOf } from './racks';
import { bayNumbers, bayWith, freeBays, inRack } from './racksHere';

const piece = (id: string, kind: FurnitureKind, x: number, z: number, rot: Rot = 0, bay?: string): FurnitureItem =>
  ({ id, kind, pos: { x, z }, rot, movable: true, ...(bay !== undefined && { bay }) });
const put = (id: string, bay?: string): void => writeCrate(id, { by: { key: 'k', name: 'Bo' }, at: 1, opens: [] }, piece(id, 'cargo-crate', 5, 5, 1, bay));

beforeEach(() => {
  const doc = new Y.Doc();
  bindFurnitureDoc(doc);
  bindCratesDoc(doc);
});

describe('🏬 what stands in the racks', () => {
  it('is known as soon as it is put there, and no longer than it is', () => {
    expect([inRack('rack').size, freeBays('rack'), bayNumbers().size]).toEqual([0, [], 0]);
    writeFurnitureItem(piece('rack', 'cargo-rack', 1, 1));
    expect([inRack('rack').size, freeBays('rack')]).toEqual([0, [0, 1, 2, 3]]);
    put('crate-a', bayOf('rack', 2));
    put('crate-b');
    expect([[...inRack('rack')], freeBays('rack'), [...bayNumbers()]]).toEqual([[[2, 'crate-a']], [0, 1, 3], [['crate-a', 2]]]);
    // (It is looked up once, for as long as nothing changes; and nothing but a rack has bays.)
    expect([inRack('rack') === inRack('rack'), freeBays('crate-b')]).toEqual([true, []]);
    // Two in one bay: one of them is on top.
    put('crate-c', bayOf('rack', 2));
    put('crate-d', bayOf('rack', 0));
    expect([[...inRack('rack')].sort(), freeBays('rack'), Object.fromEntries(bayNumbers())]).toEqual([
      [[0, 'crate-d'], [2, 'crate-a'], [4, 'crate-c']], [1, 3], { 'crate-a': 2, 'crate-c': 4, 'crate-d': 0 },
    ]);
    deleteFurnitureItem('crate-a');
    expect([inRack('rack').get(2), freeBays('rack')]).toEqual(['crate-c', [1, 3]]);
    deleteFurnitureItem('rack');
    expect([inRack('rack').size, freeBays('rack'), bayNumbers().size, bayWith('crate-c')]).toEqual([0, [], 0, undefined]);
    expect(readAllFurniture().get('crate-c')).toEqual({ kind: 'cargo-crate', x: 5, z: 5, rot: 1, movable: true });
  });

  it('is found again by what it is called, in whichever rack it is', () => {
    for (const id of ['rack', 'rack-2']) writeFurnitureItem(piece(id, 'cargo-rack', id.length, 1));
    put('crate-a', bayOf('rack', 0));
    put('crate-b', bayOf('rack-2', 0));
    put('crate-c', bayOf('rack-2', 0));
    put('crate-d');
    expect(['crate-a', 'crate-b', 'crate-c', 'crate-d', 'rack'].map(bayWith)).toEqual([{ rack: 'rack', no: 0 }, { rack: 'rack-2', no: 0 }, { rack: 'rack-2', no: 2 }, undefined, undefined]);
  });

  it('moves with the rack, and takes no floor', () => {
    writeFurnitureItem(piece('rack', 'cargo-rack', 1, 1));
    put('crate-a', bayOf('rack', 3));
    writeFurnitureItem(piece('rack', 'cargo-rack', -2, 0, 1));
    expect(readAllFurniture().get('crate-a')).toEqual({ kind: 'cargo-crate', x: -2, z: 0.5, rot: 1, movable: true, bay: 'rack:3' });
    for (let i = 1; i < MAX_CRATES; i++) put(`crate-${i}`);
    expect(isFullOfCrates()).toBe(false);
    put('crate-z');
    expect(isFullOfCrates()).toBe(true);
    // The one in the rack is on the floor once that is gone; and one that says so of a rack that
    // was never there, too.
    deleteFurnitureItem('crate-z');
    expect(isFullOfCrates()).toBe(false);
    deleteFurnitureItem('rack');
    expect(isFullOfCrates()).toBe(true);
    deleteFurnitureItem('crate-a');
    put('crate-y', bayOf('crate-1', 0));
    expect(isFullOfCrates()).toBe(true);
    // Nor does it go by anything that is no name of a bay at all.
    put('crate-y', 7 as unknown as string);
    expect([readAllFurniture().get('crate-y'), isFullOfCrates()]).toEqual([{ kind: 'cargo-crate', x: 5, z: 5, rot: 1, movable: true }, true]);
  });
});
