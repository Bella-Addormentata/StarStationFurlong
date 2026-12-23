/** 🏗️ The modules minted here and not entered yet, kept over a reload. */
import { beforeEach, describe, expect, it } from 'vitest';
import { getIdentityPub, importRecoveryKey } from './keypair';
import { dropMint, keepMint, keptMint, keptMints, stampMints } from './mintedModules';

const store = new Map<string, string>();
let full = false;
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    store.set(k, v);
  },
  removeItem: (k: string) => { store.delete(k); },
};
const KEY = 'ssf-minted-modules';

beforeEach(() => store.clear());

describe('a minted module', () => {
  it('keeps what was picked for it until it is entered', () => {
    const minted = { templateId: 'casino', birthWall: 'x-' as const, birthLateral: 1.5, birthDoorId: 'd:1', birthPort: true, dims: { cols: 2, rows: 5 } };
    keepMint('module-a', minted);
    keepMint('module-b', { templateId: 'empty' });
    expect(keptMint('module-a')).toEqual(minted);
    dropMint('module-a');
    expect(keptMint('module-a')).toBeNull();
    expect(keptMint('module-b')).toEqual({ templateId: 'empty' });
  });

  it('is not read from an entry that makes no sense', () => {
    store.set(KEY, JSON.stringify([['module-a', { templateId: 7 }], ['module-b', { templateId: 'empty', birthWall: 'up' }], ['module-b', { templateId: 'empty', dims: 7 }], 'x', ['module-c', { templateId: 'empty' }]]));
    expect(['module-a', 'module-b', 'module-c'].map((id) => keptMint(id) !== null)).toEqual([false, false, true]);
    store.set(KEY, 'not json');
    expect(keptMint('module-c')).toBeNull();
  });

  it('is remembered for the session when storage is full', () => {
    keepMint('module-a', { templateId: 'empty' });
    full = true;
    keepMint('module-b', { templateId: 'casino' });
    expect([keptMint('module-a'), keptMint('module-b')]).toEqual([{ templateId: 'empty' }, { templateId: 'casino' }]);
    dropMint('module-a');
    expect(keptMint('module-a')).toBeNull();
    full = false;
    keepMint('module-c', { templateId: 'empty' });
    expect(store.get(KEY)).toBe(JSON.stringify([['module-b', { templateId: 'casino' }], ['module-c', { templateId: 'empty' }]]));
  });

  it('is that player\'s who made it, and waits for them while another one is on this computer', () => {
    const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
    importRecoveryKey(key(1));
    const pub = getIdentityPub();
    keepMint('module-a', { templateId: 'empty', pub });
    keepMint('module-b', { templateId: 'casino' }); // from before a mint said whose it is
    expect(keptMints().map(([roomId]) => roomId)).toEqual(['module-a', 'module-b']);
    stampMints(pub);
    importRecoveryKey(key(2));
    keepMint('module-c', { templateId: 'empty', pub: getIdentityPub() });
    expect([keptMint('module-a'), keptMint('module-b'), keptMints().length]).toEqual([null, null, 1]);
    importRecoveryKey(key(1));
    expect(keptMints()).toEqual([['module-a', { templateId: 'empty', pub }], ['module-b', { templateId: 'casino', pub }]]);
  });

  it('gives way when there are far too many, the oldest first', () => {
    for (let i = 0; i < 401; i++) keepMint(`module-${i}`, { templateId: 'empty' });
    expect(keptMint('module-0')).toBeNull();
    for (const kept of ['module-1', 'module-400']) expect(keptMint(kept)).not.toBeNull();
  });
});
