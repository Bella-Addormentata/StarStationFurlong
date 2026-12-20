// chatSign.ts: one spelling for any JSON value, and the module chat's lines
// signed by their writer and checked where they are read.

import { describe, expect, it } from 'vitest';
import { canonicalJson, checkRoomChatLine, isOwnRoomChatLine, signRoomChatLine } from './chatSign';
import { getIdentityPub } from './keypair';

let store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => {
    store.set(k, v);
  },
  removeItem: (k: string) => {
    store.delete(k);
  },
  clear: () => {
    store = new Map();
  },
};

describe('canonicalJson', () => {
  it('sorts keys at every depth and leaves out undefined members', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, 'x', null], c: true }, z: undefined })).toBe('{"a":{"c":true,"d":[1,"x",null]},"b":1}');
  });

  it('refuses what JSON cannot spell one way', () => {
    expect(() => canonicalJson({ n: NaN })).toThrow();
    expect(() => canonicalJson({ f: () => 1 })).toThrow();
  });
});

describe('signed room chat lines', () => {
  const line = (over: Record<string, unknown> = {}) => {
    const content = { authorName: 'Dorkmo', text: 'hello', ...over };
    return { authorId: 'p-1', atTick: 3, scope: 'global', ...content, ...signRoomChatLine('room-a', content, 1_800_000_000_000) };
  };

  it('checks a signed line in its own room only', () => {
    const l = line();
    expect(checkRoomChatLine('room-a', l)).toBe('signed');
    expect(checkRoomChatLine('room-b', l)).toBe('bad');
    expect(l.key).toBe(getIdentityPub());
  });

  it('refuses an edited name, text, time or card', () => {
    const plan = { v: 1, id: 'plan-1' };
    const l = line({ plan });
    expect(checkRoomChatLine('room-a', l)).toBe('signed');
    expect(checkRoomChatLine('room-a', { ...l, authorName: 'Someone' })).toBe('bad');
    expect(checkRoomChatLine('room-a', { ...l, text: 'goodbye' })).toBe('bad');
    expect(checkRoomChatLine('room-a', { ...l, ts: l.ts + 1 })).toBe('bad');
    expect(checkRoomChatLine('room-a', { ...l, plan: { ...plan, id: 'plan-2' } })).toBe('bad');
    expect(checkRoomChatLine('room-a', { ...l, invite: 'ssf://chat?i=x' })).toBe('bad');
    // The bubble's spot and the tick are not signed: moving them is harmless.
    expect(checkRoomChatLine('room-a', { ...l, atX: 4, atTick: 9 })).toBe('signed');
  });

  it('shows an older game\'s line as unsigned and refuses half a signature', () => {
    expect(checkRoomChatLine('room-a', { authorId: 'p-2', authorName: 'Old', text: 'hi', atTick: 1, scope: 'global' })).toBe('unsigned');
    const l = line();
    expect(checkRoomChatLine('room-a', { ...l, sig: undefined })).toBe('bad');
    expect(checkRoomChatLine('room-a', null)).toBe('bad');
  });

  it('knows its own lines by key, older ones by player id', () => {
    const l = line();
    expect(isOwnRoomChatLine(l, 'signed', 'anyone')).toBe(true);
    expect(isOwnRoomChatLine({ authorId: 'p-1' }, 'unsigned', 'p-1')).toBe(true);
    expect(isOwnRoomChatLine({ authorId: 'p-1' }, 'unsigned', 'p-2')).toBe(false);
    expect(isOwnRoomChatLine({ authorName: 'Local-Clone' }, 'unsigned', 'p-2')).toBe(true);
  });
});
