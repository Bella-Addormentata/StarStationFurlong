/**
 * 🏠 The deeds on this computer, and whose they are (#79): a computer that
 * becomes another player keeps the first one's deeds apart from theirs.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deedsLedger, stampDeeds, upsertDeed } from './deeds';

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
