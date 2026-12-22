/**
 * 🏠 Where a player's home is (#79): the module where they last pressed WAKE
 * UP HERE, else one of their own. It belongs to the player's key, so a
 * computer that becomes another player forgets nobody and misleads nobody.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const { doneGoingHome, forgetHome, givenName, goingHome, homeOf, homeToFile, refreshHome, saveHome, savedHome } =
  await import('./playerHome');
const { deedsLedger, stampDeeds, upsertDeed } = await import('./deeds');
const { setPreferredSpawnVat } = await import('./spawnPoint');

const ME = 'key-of-robin';
const OTHER = 'key-of-wren';
const DEN = { roomId: 'home-1', name: "Robin's Den", pass: 'ssf://room?seed=den' };

beforeEach(() => stored.clear());

describe('the home a player chose', () => {
  it('is the last one chosen, with its name and the way in', () => {
    expect(savedHome(ME)).toBeNull();
    saveHome(ME, { roomId: 'home-0', name: '', pass: null });
    saveHome(ME, DEN);
    expect(savedHome(ME)).toEqual(DEN);
  });

  it('belongs to the player: another one on this computer has none', () => {
    saveHome(ME, DEN);
    expect(savedHome(OTHER)).toBeNull();
    forgetHome(OTHER, DEN.roomId);
    expect(savedHome(ME)).toEqual(DEN);
  });

  it('is forgotten only from its own module', () => {
    saveHome(ME, DEN);
    forgetHome(ME, 'module-2');
    expect(savedHome(ME)).toEqual(DEN);
    forgetHome(ME, DEN.roomId);
    expect(savedHome(ME)).toBeNull();
  });

  it('keeps up with the room while the player is there, and only then', () => {
    saveHome(ME, DEN);
    refreshHome(ME, { ...DEN, name: 'The Burrow', pass: 'ssf://room?seed=newer' });
    expect(savedHome(ME)).toEqual({ ...DEN, name: 'The Burrow', pass: 'ssf://room?seed=newer' });
    // No link could be made this time: the one on file stands.
    refreshHome(ME, { ...DEN, name: 'The Burrow', pass: null });
    expect(savedHome(ME)?.pass).toBe('ssf://room?seed=newer');
    refreshHome(ME, { roomId: 'module-2', name: 'Casino', pass: 'x' });
    expect(savedHome(ME)?.name).toBe('The Burrow');
  });

  it('is where the next starts go for a player who came with a backup, until they get there', () => {
    saveHome(ME, DEN);
    expect(goingHome(ME)).toBe(false);
    saveHome(ME, DEN, true);
    expect(goingHome(ME)).toBe(true);
    expect(goingHome(OTHER)).toBe(false);
    refreshHome(ME, { ...DEN, name: 'The Burrow' });
    expect(goingHome(ME)).toBe(true);
    doneGoingHome(ME);
    expect(goingHome(ME)).toBe(false);
    expect(savedHome(ME)?.name).toBe('The Burrow');
  });

  it('is handed to MY ROOMS once, so a pass removed there stays removed', () => {
    expect(homeToFile(ME)).toBeNull();
    saveHome(ME, { ...DEN, pass: null });
    expect(homeToFile(ME)).toBeNull(); // no way in known yet
    refreshHome(ME, DEN);
    expect(homeToFile(OTHER)).toBeNull();
    expect(homeToFile(ME)).toEqual(DEN);
    expect(homeToFile(ME)).toBeNull();
    refreshHome(ME, { ...DEN, name: 'The Burrow', pass: 'ssf://room?seed=newer' });
    expect(homeToFile(ME)).toBeNull();
    // Loaded from a backup again: that pass is a new one to keep.
    saveHome(ME, DEN, true);
    expect(homeToFile(ME)).toEqual(DEN);
    expect(goingHome(ME)).toBe(true);
    doneGoingHome(ME);
    expect(homeToFile(ME)).toBeNull();
  });

  it('is none where the saved record cannot be read', () => {
    for (const bad of ['', '{', '7', 'null', '[]', JSON.stringify({ pub: ME }), JSON.stringify({ pub: ME, roomId: 4 })]) {
      stored.set('ssf-home', bad);
      expect(savedHome(ME), bad).toBeNull();
      expect(goingHome(ME), bad).toBe(false);
    }
    stored.set('ssf-home', JSON.stringify({ pub: ME, roomId: 'home-1', pass: 5, name: [] }));
    expect(savedHome(ME)).toEqual({ roomId: 'home-1', name: '', pass: null });
  });
});

describe('home for a player who never chose one', () => {
  const deed = (roomId: string, pub?: string, name = roomId) => ({ roomId, name, lastSeen: 1, ...(pub ? { pub } : {}) });
  const facts = (over = {}) => ({
    pub: ME,
    deeds: deedsLedger(),
    passFor: (roomId: string): string | null => (roomId.startsWith('far') ? `pass to ${roomId}` : null),
    hostedHere: (roomId: string) => roomId.startsWith('home') || roomId.startsWith('module'),
    gone: () => false,
    ...over,
  });

  it('is their own module visited last', () => {
    upsertDeed(deed('home-1', ME, 'The Den'));
    upsertDeed(deed('module-2', ME, 'Casino'));
    expect(homeOf(facts())).toEqual({ roomId: 'module-2', name: 'Casino', pass: null });
  });

  it('is one where they had picked a tank, ahead of the rest', () => {
    upsertDeed(deed('home-1', ME, 'The Den'));
    upsertDeed(deed('module-2', ME));
    setPreferredSpawnVat('home-1', 'vat-7');
    setPreferredSpawnVat('friends-room', 'vat-1');
    expect(homeOf(facts())?.roomId).toBe('home-1');
  });

  it('is a module this computer can reach, never another player\'s and never one taken apart', () => {
    upsertDeed(deed('far-1', ME, 'Ferry'));
    upsertDeed(deed('lost-1', ME));
    upsertDeed(deed('home-9', OTHER));
    expect(homeOf(facts())).toEqual({ roomId: 'far-1', name: 'Ferry', pass: 'pass to far-1' });
    expect(homeOf(facts({ gone: (id: string) => id === 'far-1' }))).toBeNull();
  });

  it('gives way to the one they chose, unless that one was taken apart', () => {
    upsertDeed(deed('module-2', ME));
    saveHome(ME, DEN);
    expect(homeOf(facts())).toEqual(DEN);
    expect(homeOf(facts({ gone: (id: string) => id === DEN.roomId }))?.roomId).toBe('module-2');
  });

  it('knows a deed from before keys were kept as the one\'s who was here then', () => {
    upsertDeed(deed('module-2'));
    expect(homeOf(facts())?.roomId).toBe('module-2');
    stampDeeds(ME); // …and then the computer becomes Wren
    expect(homeOf(facts({ pub: OTHER, deeds: deedsLedger() }))).toBeNull();
    expect(homeOf(facts())?.roomId).toBe('module-2');
  });

  it('takes a chosen one with no way in on file from the pass this computer holds, or passes it over', () => {
    upsertDeed(deed('module-2', ME));
    saveHome(ME, { roomId: 'far-1', name: 'Ferry', pass: null });
    expect(homeOf(facts())).toEqual({ roomId: 'far-1', name: 'Ferry', pass: 'pass to far-1' });
    // This computer's own module needs none.
    saveHome(ME, { roomId: 'home-1', name: 'The Den', pass: null });
    expect(homeOf(facts())).toEqual({ roomId: 'home-1', name: 'The Den', pass: null });
    // Neither: nothing leads there from here.
    saveHome(ME, { roomId: 'lost-1', name: 'Lost', pass: null });
    expect(homeOf(facts())?.roomId).toBe('module-2');
  });

  it('is called by the name it was given, not by the id a room is born with', () => {
    expect(givenName('module-2', 'module-2')).toBe('');
    expect(givenName('module-2', undefined)).toBe('');
    expect(givenName('module-2', 'Casino')).toBe('Casino');
    upsertDeed(deed('module-2', ME));
    expect(homeOf(facts())?.name).toBe('');
  });
});
