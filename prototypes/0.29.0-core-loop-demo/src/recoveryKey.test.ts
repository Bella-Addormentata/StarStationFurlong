/**
 * 🔑 A recovery key is looked at before it is taken on (#79): both places that
 * restore a player say whose key was pasted, and ask, while the player who is
 * asked stays who they are.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const { exportRecoveryKey, getIdentityFingerprint, getIdentityPub, importRecoveryKey, previewRecoveryKey } = await import('./keypair');

const key = (bytes: number, fill = 7): string => Buffer.alloc(bytes, fill).toString('base64url');

beforeEach(() => { importRecoveryKey(key(32, 1)); });

describe('previewRecoveryKey', () => {
  it('names the player a key belongs to and changes nothing', () => {
    const before = { pub: getIdentityPub(), stored: [...stored] };
    const other = previewRecoveryKey(`  ${key(32, 2)}\n`);
    expect(other).not.toBeNull();
    expect(other!.pub).not.toBe(before.pub);
    expect(getIdentityPub()).toBe(before.pub);
    expect([...stored]).toEqual(before.stored);
    // Taking it on gives the player it named.
    expect(importRecoveryKey(key(32, 2))).toBe(other!.pub);
    expect(getIdentityFingerprint()).toBe(other!.fingerprint);
  });

  it('knows your own key', () => {
    expect(previewRecoveryKey(exportRecoveryKey())).toEqual({ pub: getIdentityPub(), fingerprint: getIdentityFingerprint() });
  });

  it('refuses what the restore refuses', () => {
    for (const bad of ['', 'hello', 'not a key!', key(31), key(33)]) {
      expect(previewRecoveryKey(bad), bad).toBeNull();
      expect(importRecoveryKey(bad), bad).toBeNull();
    }
  });
});
