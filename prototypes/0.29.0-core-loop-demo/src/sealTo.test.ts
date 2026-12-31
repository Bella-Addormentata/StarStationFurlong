// sealTo.ts: a text that everybody can see, and only one player can read.

import { describe, expect, it } from 'vitest';
import { b64url, unb64url } from './callCore';
import { MOST_SEALED, keyOf, openSealed, sealTo } from './sealTo';

const secret = (n: number): Uint8Array => new Uint8Array(32).map((_, i) => (n * 31 + i * 7) & 255);
const [ann, ben] = [secret(1), secret(2)];
const TEXT = 'a pass to the hall, and one to “Zoë’s” 🚪';

describe('a sealed text', () => {
  it('is read by whom it is for, and by nobody else', () => {
    const sealed = sealTo(keyOf(ben), TEXT, 'ride 1')!;
    expect(openSealed(ben, sealed, 'ride 1')).toBe(TEXT);
    expect(openSealed(ann, sealed, 'ride 1')).toBeNull();
    expect(sealed).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(atob(sealed.replace(/-/g, '+').replace(/_/g, '/'))).not.toContain('pass');
    for (const text of ['', 'x', 'x'.repeat(MOST_SEALED)]) expect(openSealed(ben, sealTo(keyOf(ben), text, '')!, '')).toBe(text);
  });

  it('is another one each time, also of the same text', () => {
    const all = [1, 2, 3].map(() => unb64url(sealTo(keyOf(ben), TEXT, 'ride 1')!)!);
    // (Its key, its tag and its text: none of the three is the same twice.)
    for (const [from, to] of [[0, 32], [32, 48], [48, 999]]) expect(new Set(all.map((bytes) => b64url(bytes.subarray(from, to)))).size).toBe(3);
  });

  it('can\'t be changed, nor put somewhere else', () => {
    const sealed = sealTo(keyOf(ben), TEXT, 'ride 1')!;
    expect(openSealed(ben, sealed, 'ride 2')).toBeNull();
    const bytes = unb64url(sealed)!;
    for (let i = 0; i < bytes.length; i++) {
      const other = bytes.slice();
      other[i] ^= 1 << (i % 8);
      expect(openSealed(ben, b64url(other), 'ride 1')).toBeNull();
    }
    for (const less of [0, 31, 47, 48, bytes.length - 1]) expect(openSealed(ben, b64url(bytes.subarray(0, less)), 'ride 1')).toBeNull();
  });

  it('is none for a key that is none', () => {
    const none = (bytes: Uint8Array): string | null => sealTo(b64url(bytes), TEXT, '');
    // (The points that are the same for every secret: anybody could read what is sealed for one of them.)
    const small = ['0100000000000000000000000000000000000000000000000000000000000000', '0000000000000000000000000000000000000000000000000000000000000000',
      'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a'];
    for (const hex of small) expect(none(Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16)))).toBeNull();
    expect(none(new Uint8Array(32).fill(255))).toBeNull();
    expect(none(new Uint8Array(31))).toBeNull();
    expect([sealTo('', TEXT, ''), sealTo('?', TEXT, ''), sealTo(keyOf(ben), 'x'.repeat(MOST_SEALED + 1), '')]).toEqual([null, null, null]);
    expect([openSealed(ben, '', ''), openSealed(ben, 'not a text!', ''), openSealed(ben, b64url(new Uint8Array(64)), '')]).toEqual([null, null, null]);
    expect(openSealed(ben, b64url(new Uint8Array(32 + 16 + MOST_SEALED + 1).fill(1)), '')).toBeNull();
  });
});
