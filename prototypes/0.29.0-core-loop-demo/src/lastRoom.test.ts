/**
 * 🧭 The room the player was last in: kept through a start that could not open
 * it, the install's own module among them, and none for a player who has been
 * nowhere and has no module, for whom none is made.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lastRoomAt, noteLastRoom, putLastRoom, putLastRoomAt, readLastRoom, storedLastRoom, type LastRoomFacts } from './lastRoom';
import type { RoomBootstrap } from './network/protocol';

const OWN = 'home-aaaaaaaaaaaa';
const boot = (roomId: string): RoomBootstrap => ({
  v: 2, roomId, roomKeyB64: 'k'.repeat(43), wtUrl: 'https://127.0.0.1:4443', certHashesB64: ['h'],
});
const facts = (over: Partial<LastRoomFacts> = {}): LastRoomFacts => ({
  ownRoomId: OWN,
  ownMade: false,
  gone: () => false,
  // main.ts decodeBootstrapInput, as far as this file goes: null for what is no way in.
  decode: (raw) => {
    try {
      const read = JSON.parse(atob(raw)) as RoomBootstrap;
      return read.roomId ? read : null;
    } catch {
      return null;
    }
  },
  ...over,
});

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  });
});

describe('the room the player was last in', () => {
  it('is kept with its way in', () => {
    noteLastRoom(boot('casino'), OWN);
    expect(readLastRoom(facts())).toEqual({ roomId: 'casino', boot: boot('casino') });
    // …with their own module there too: they were last in the other room.
    expect(readLastRoom(facts({ ownMade: true }))?.roomId).toBe('casino');
  });

  it('keeps the own module by name, which a game from before reads as no other room', () => {
    noteLastRoom(boot('casino'), OWN);
    noteLastRoom(boot(OWN), OWN);
    expect(readLastRoom(facts())).toEqual({ roomId: OWN, boot: null });
    expect(() => JSON.parse(atob(storedLastRoom()!))).toThrow();
  });

  it('is the own module where a game from before kept nothing, and the player has one', () => {
    expect(readLastRoom(facts({ ownMade: true }))).toEqual({ roomId: OWN, boot: null });
  });

  it('is none for a player who has been nowhere and has no module', () => {
    expect(readLastRoom(facts())).toBeNull();
  });

  it('does not take what it cannot read for a room', () => {
    putLastRoom('!!');
    expect(readLastRoom(facts())).toBeNull();
    expect(readLastRoom(facts({ ownMade: true }))?.roomId).toBe(OWN);
  });

  it('is not a module that was taken apart', () => {
    noteLastRoom(boot('casino'), OWN);
    expect(readLastRoom(facts({ gone: (id) => id === 'casino' }))).toBeNull();
    expect(readLastRoom(facts({ gone: (id) => id === 'casino', ownMade: true }))?.roomId).toBe(OWN);
    noteLastRoom(boot(OWN), OWN);
    expect(readLastRoom(facts({ gone: (id) => id === OWN, ownMade: true }))).toBeNull();
  });

  it('is put back as it was', () => {
    noteLastRoom(boot('casino'), OWN);
    const was = storedLastRoom();
    noteLastRoom(boot('pool'), OWN);
    putLastRoom(was);
    expect(readLastRoom(facts())?.roomId).toBe('casino');
    putLastRoom(null);
    expect(storedLastRoom()).toBeNull();
  });

  it('has beside it when the player was there, which is not known before they first were', () => {
    expect(lastRoomAt()).toBe(0);
    putLastRoomAt(1_782_000_000_000);
    expect(lastRoomAt()).toBe(1_782_000_000_000);
    putLastRoomAt(0);
    expect(lastRoomAt()).toBe(0);
    localStorage.setItem('ssf-last-room-at', 'yesterday');
    expect(lastRoomAt()).toBe(0);
  });

  it('throws nothing where storage is closed', () => {
    const closed = () => {
      throw new Error('privacy mode');
    };
    vi.stubGlobal('localStorage', { getItem: closed, setItem: closed, removeItem: closed });
    expect(() => noteLastRoom(boot('casino'), OWN)).not.toThrow();
    expect(readLastRoom(facts())).toBeNull();
  });
});

describe('the last room in the game (main.ts)', () => {
  const main = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8');
  const between = (from: string, to: string): string => {
    const at = main.indexOf(from);
    expect(at, from).toBeGreaterThan(0);
    return main.slice(at, main.indexOf(to, at));
  };
  const start = between('async function bootstrapNetworking() {', '\n}\n');

  it('no start forgets it: one that fails tries again, and falls back to no module', () => {
    expect(start).not.toMatch(/putLastRoom|noteLastRoom|removeItem/);
    expect(start.slice(start.indexOf('} catch (err) {'))).not.toMatch(/bootstrapNetworking\(\)/);
    // Both ways a start can fail: no node yet, and a node that does not take the join.
    expect(start.match(/scheduleWelcomeRetry\(\);/g)).toHaveLength(2);
  });

  it('counts a room once its own state is here, and no sooner', () => {
    expect(main.match(/\bnoteLastRoom\(/g)).toHaveLength(2);
    expect(between('async function joinRoomAtEpoch(', '\n}\n')).toMatch(
      /onRoomHere\(sync, \(\) => \{\s+if \(yjsSync !== sync \|\| !activeBootstrap\) return;\s+noteLastRoom\(activeBootstrap, getDefaultRoomId\(\)\);/,
    );
    // …and anew, by the same rule, when a pass pasted in the room itself has brought more ways into it.
    expect(main).toContain('if (roomIsHere(yjsSync)) noteLastRoom(activeBootstrap, getDefaultRoomId());');
  });

  it('takes no empty copy for the home or the welcome room, which another computer that waits for it too can hand over', () => {
    // Every other room goes by the sync alone: it may have no owner to wait for.
    expect(between('function roomIsHere(', '\n}\n')).toContain(
      'return alwaysOwned(sync.roomId) ? welcomeStateHere(sync.doc.getMap("roomInfo")) : initialRoomStateReady(sync);',
    );
    expect(between('function onRoomHere(', '\n}\n')).toMatch(
      /if \(alwaysOwned\(sync\.roomId\)\) onWelcomeState\(sync, fn\);\s+else onRoomStateReady\(sync, fn\);/,
    );
    const owned = between('function alwaysOwned(', '\n}\n');
    for (const room of ['DEFAULT_STATION.welcomeRoomId', 'homeNow()?.roomId', 'bound.roomId']) expect(owned).toContain(room);
    // The title, the seek and the notes go by the same rule.
    expect(between('function noteBoundReached(', '\n}\n')).toContain('if (!roomIsHere(sync)) return false;');
    expect(between('const inRoomNow = ', ';\n')).toContain('roomIsHere(yjsSync)');
    expect(main).toContain('seekRoomIn(epoch, sync, lastRoomName(boot.roomId), () => roomIsHere(sync));');
  });

  it('is named to the player\'s other computers once they have a backup, and for nothing that others can write', () => {
    // Copied here, loaded here: that is all.
    expect(main.match(/\bexpectOthers\(/g)).toHaveLength(2);
    expect(between('async function makeBackup(', '\n}\n')).toContain('if (expectOthers(pub, { copied: Date.now() })) noteEntered();');
    expect(between('function becomePlayer(', '\n}\n')).toContain('expectOthers(who.pub, { heard: Date.now() });');
  });

  it('is named with the way in once it has opened, and with that of no other room', () => {
    expect(between('async function roomHere(', '\n}\n')).toContain(
      'if (!boot || !yjsSync || boot.roomId !== yjsSync.roomId || !inRoomNow()) return null;',
    );
  });

  it('a player with no room to go back to seeks the welcome room from the page\'s first step, and at every start after it', () => {
    expect(main).toContain('\nsetOutForWelcome(lastRoomNow());\n');
    // Their home may have come in, and taken the mark down, before they chose
    // the welcome room on the title; or the page was in that room, and went on
    // to one of their other computer that does not answer. A start that finds
    // neither mark nor room would open a module of their own.
    expect(start).toMatch(/const last = lastRoomNow\(\);\s+(?:\/\/[^\n]*\s+)*setOutForWelcome\(last\);\s+route = startRoute\(/);
    expect(between('function setOutForWelcome(', '\n}\n')).toMatch(
      /if \(!welcomeSeeking\(last === null\)\) return;\s+welcomeReachedThisPage = false;\s+markWelcomePending\(welcomeStore\(\)\);/,
    );
    expect(between('function startRoute(', '\n}\n')).toContain('seeking: welcomeSeeking(last === null),');
  });
});
