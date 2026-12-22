/**
 * 🏠 The deeds on this computer, and whose they are (#79): a computer that
 * becomes another player keeps the first one's deeds apart from theirs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deedsLedger, learnDeed, stampDeeds, upsertDeed } from './deeds';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
});

beforeEach(() => stored.clear());

describe('stampDeeds', () => {
  it('gives the deeds that name nobody to the player who leaves, and no other', () => {
    upsertDeed({ roomId: 'module-2', name: 'Casino', lastSeen: 2, pub: 'wren' });
    upsertDeed({ roomId: 'home-1', name: 'The Den', lastSeen: 1 });
    stampDeeds('robin');
    expect(deedsLedger().map((d) => [d.roomId, d.pub])).toEqual([['home-1', 'robin'], ['module-2', 'wren']]);
    stampDeeds('rook');
    expect(deedsLedger().map((d) => d.pub)).toEqual(['robin', 'wren']);
  });

  it('writes nothing where every deed has its owner', () => {
    stampDeeds('robin');
    expect(stored.size).toBe(0);
  });
});

describe('learnDeed', () => {
  const deed = (n: number, lastSeen = n) => ({ roomId: `module-${n}`, name: `Module ${n}`, lastSeen, pub: 'robin' });

  it('keeps all that a player\'s list can name, after the ones visited here', () => {
    for (let n = 0; n < 70; n++) upsertDeed(deed(n));
    for (let n = 100; n < 300; n++) learnDeed(deed(n));
    const all = deedsLedger().map((d) => d.roomId);
    expect(all).toHaveLength(270);
    expect([all[0], all[70], all.at(-1)]).toEqual(['module-69', 'module-100', 'module-299']);
  });

  it('leaves one in its place, seen last when it was here or there', () => {
    for (const n of [1, 2, 3]) upsertDeed(deed(n));
    learnDeed({ ...deed(2), name: 'Greenhouse', lastSeen: 1 });
    expect(deedsLedger()).toEqual([deed(3), { ...deed(2), name: 'Greenhouse' }, deed(1)]);
  });
});
