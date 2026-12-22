/** 🏗️ The ledger of module seeds minted here. */
import { expect, it, vi } from 'vitest';
import { addToLedger, ledgerHasRoom, moduleLedger, removeFromLedger, subscribeStationParts } from './stationParts';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};

it('forgets a module whose build was called off, and no other', () => {
  addToLedger('module-a', 'ssf://room#room=module-a');
  addToLedger('module-b', 'ssf://room#room=module-b');
  const heard = vi.fn();
  subscribeStationParts(heard);
  removeFromLedger('module-a');
  removeFromLedger('module-c');
  expect(moduleLedger().map((e) => e.roomId)).toEqual(['module-b']);
  expect(ledgerHasRoom('module-a')).toBe(false);
  expect(heard).toHaveBeenCalledTimes(1);
});
