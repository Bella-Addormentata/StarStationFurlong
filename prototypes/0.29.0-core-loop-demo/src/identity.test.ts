import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
});

/** identity.ts as a page that has just loaded has it: nothing in memory yet. */
const pageStarts = async () => {
  vi.resetModules();
  return import('./identity');
};

beforeEach(() => store.clear());

describe('the name typed for a new player', () => {
  it('is theirs, on one line and no longer than a name may be, also after the next start', async () => {
    const { setPlayerName, PLAYER_NAME_MAX_LENGTH } = await pageStarts();
    expect(setPlayerName('  Robin   of Mars ')).toBe('Robin of Mars');
    expect((await pageStarts()).getPlayerName()).toBe('Robin of Mars');
    expect(setPlayerName('x'.repeat(99))).toHaveLength(PLAYER_NAME_MAX_LENGTH);
  });

  it('can be left out: the one that stood there in grey stays theirs', async () => {
    const { getPlayerName, setPlayerName } = await pageStarts();
    const given = getPlayerName();
    expect(given).toMatch(/^Clone-[0-9A-F]{4}$/);
    for (const nothing of ['', '   ']) expect(setPlayerName(nothing)).toBe(given);
    expect((await pageStarts()).getPlayerName()).toBe(given);
  });
});
