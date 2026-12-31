/**
 * What was removed from a room waits in its inventory (roomInventory.ts), and what of it comes
 * back as the piece that it was.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  vi.stubGlobal('window', { dispatchEvent: vi.fn(), CustomEvent: class {} });
  vi.stubGlobal('CustomEvent', class {});
});

import { addToRoomInventory, loadRoomInventory, roomInventoryKey, takeFromRoomInventory } from './roomInventory';

describe('what was removed from a room', () => {
  it('waits there, each room its own, and is taken out by its place in the list', () => {
    addToRoomInventory('here', { kind: 'cherry-tree', id: 'cherry-tree-1' });
    addToRoomInventory('here', { kind: 'bunk-bed', id: 'inv-bunk-bed-3' });
    expect([loadRoomInventory('here').map(({ kind }) => kind), loadRoomInventory('there')]).toEqual([['cherry-tree', 'bunk-bed'], []]);
    // (Somebody else had that one in between.)
    expect(takeFromRoomInventory('here', 0, 'bunk-bed')).toBeNull();
    expect(takeFromRoomInventory('here', 1, 'bunk-bed')).toMatchObject({ kind: 'bunk-bed' });
    expect([takeFromRoomInventory('here', 1, 'bunk-bed'), loadRoomInventory('here').length]).toEqual([null, 1]);
  });

  it('comes back under the same id if something is kept by that: 🧰 a trunk, 📚 a bookshelf, or 🗄️ a bunk bed with drawers', () => {
    addToRoomInventory('here', { kind: 'bunk-bed', id: 'bunk-bed-2' });
    addToRoomInventory('here', { kind: 'storage-trunk', id: 'storage-trunk' });
    addToRoomInventory('here', { kind: 'chalkboard', id: 'chalkboard-1' });
    expect(takeFromRoomInventory('here', 0, 'bunk-bed')?.id).toBe('bunk-bed-2');
    expect(takeFromRoomInventory('here', 0, 'storage-trunk')?.id).toBe('storage-trunk');
    addToRoomInventory('here', { kind: 'bookshelf', id: 'inv-bookshelf-1' });
    expect(takeFromRoomInventory('here', 1, 'bookshelf')?.id).toBe('inv-bookshelf-1');
    expect(takeFromRoomInventory('here', 0, 'chalkboard')).toEqual({ kind: 'chalkboard', storedAt: expect.any(Number) });
  });

  it('🔌 says of a charging dock that its robot is not with it, for it to come back without one', () => {
    addToRoomInventory('here', { kind: 'charging-dock', id: 'charging-dock-1' });
    addToRoomInventory('here', { kind: 'charging-dock', id: 'charging-dock-2' }, true);
    kept.set(roomInventoryKey('there'), JSON.stringify([{ kind: 'charging-dock', storedAt: 1, empty: 'no' }]));
    expect([...loadRoomInventory('here'), ...loadRoomInventory('there')].map(({ empty }) => empty)).toEqual([undefined, true, undefined]);
    expect(takeFromRoomInventory('here', 1, 'charging-dock')?.empty).toBe(true);
  });

  it('is read for what it is, whoever wrote it', () => {
    kept.set(roomInventoryKey('here'), JSON.stringify([
      { kind: 'bunk-bed', storedAt: 5 }, { kind: 'bunk-bed', storedAt: 'x', id: 7 }, { kind: 'bunk-bed', id: '' }, { kind: 'no such thing', id: 'a' }, null, 3,
    ]));
    expect(loadRoomInventory('here')).toEqual([{ kind: 'bunk-bed', storedAt: 5 }, { kind: 'bunk-bed', storedAt: 0 }, { kind: 'bunk-bed', storedAt: 0 }]);
    kept.set(roomInventoryKey('here'), '{');
    expect(loadRoomInventory('here')).toEqual([]);
  });
});
