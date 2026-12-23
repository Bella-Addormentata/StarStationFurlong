/**
 * 📝🧭 The note of where a player was last: the player's other computers open
 * it and nobody else does, it tells whoever keeps it nothing, and it lies on
 * the DHT and in the home the way both take it.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import type { RoomBootstrap } from './network/protocol';
import vector from './lastRoomNote.vector.json';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => void stored.set(k, v),
  removeItem: (k: string) => void stored.delete(k),
});

const { HOME_NOTES_MAP, newestNote, noteKey, notePass, openFromDht, placeAtHome, readAtHome, readNote, sealForDht } = await import('./lastRoomNote');
const { hourOf, hoursToRead, momentAfter } = await import('./sealedNotes');
const { getIdentityPub, identitySecret, importRecoveryKey, verifyIdentity } = await import('./keypair');
type LastRoomNote = import('./lastRoomNote').LastRoomNote;

const HOUR = 3_600_000;
const NOW = 495_000 * HOUR + 30 * 60_000;
const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, '0');
const hint = (n: number) => ({
  irohNodeId: nodeId(n), irohRelayUrls: ['https://relay.example/'], irohDirectAddrs: ['192.168.1.4:44442', '203.0.113.7:44442'],
});
const note = (over: Partial<LastRoomNote> = {}): LastRoomNote => ({
  at: NOW, from: 'laptop', name: 'Casino Royale', pass: { v: 2, roomId: 'casino', roomKeyB64: key(9), memberHints: [hint(1)] }, ...over,
});

beforeEach(() => { importRecoveryKey(key(1)); });

describe('a secret of the player\'s own', () => {
  it('is the same on every computer they play on, and another for every purpose and every player', () => {
    const mine = identitySecret('a');
    expect(mine).toHaveLength(32);
    expect(identitySecret('a')).toEqual(mine);
    expect(identitySecret('b')).not.toEqual(mine);
    importRecoveryKey(key(2));
    expect(identitySecret('a')).not.toEqual(mine);
  });
});

describe('a note', () => {
  it('counts by when the player was there, and says the same on every computer for two of one moment', () => {
    const [early, late] = [note({ at: 1 }), note({ at: 2 })];
    expect(newestNote([early, null, late, undefined])).toBe(late);
    expect(newestNote([late, early])).toBe(late);
    const [a, b] = [note({ from: 'a' }), note({ from: 'b' })];
    expect(newestNote([a, b])).toBe(b);
    expect(newestNote([b, a])).toBe(b);
    expect(newestNote([])).toBeNull();
  });

  it('stands after every note known before it, one from a computer with a fast clock too', () => {
    expect(momentAfter(1_000.7, 0)).toBe(1_000);
    expect(momentAfter(1_000, 5_000)).toBe(5_001);
  });

  it('has the way in without contact cards, and first a computer that is not the one just closed', () => {
    const boot = {
      v: 2, roomId: 'casino', roomKeyB64: key(9), wtUrl: 'https://127.0.0.1:4443', certHashesB64: ['h'],
      memberHints: [hint(1), hint(2), hint(3)], issuedAt: 1,
    } as RoomBootstrap;
    const ids = (self: string | null) => notePass(boot, self)!.memberHints!.map((h) => h.irohNodeId);
    expect(ids(nodeId(1))).toEqual([nodeId(2), nodeId(1), nodeId(3)]);
    expect(ids(nodeId(3))).toEqual([nodeId(1), nodeId(3), nodeId(2)]);
    expect(ids(null)).toEqual([nodeId(1), nodeId(2), nodeId(3)]);
    expect(notePass(boot, null)).toEqual({ v: 2, roomId: 'casino', roomKeyB64: key(9), memberHints: [hint(1), hint(2), hint(3)] });
    expect(notePass({ ...boot, roomKeyB64: undefined }, null)).toBeNull();
  });

  it('is none where a piece of it is missing or not what it should be', () => {
    expect(readNote(JSON.parse(JSON.stringify(note())))).toEqual(note());
    for (const bad of [
      null, 'x', {}, { ...note(), at: 0 }, { ...note(), at: 1.5 }, { ...note(), at: '1' }, { ...note(), from: '' }, { ...note(), from: 7 },
      { ...note(), from: 'x'.repeat(65) }, { ...note(), pass: null }, { ...note(), pass: { v: 2, roomId: 'casino' } },
    ]) expect(readNote(bad)).toBeNull();
  });
});

describe('on the DHT', () => {
  const HOURS = hourOf(NOW);

  it('is opened by the player on another computer, in the hour it was left in', async () => {
    const item = (await sealForDht(note(), HOURS))!;
    expect(item.k).toBe(noteKey(HOURS));
    expect(await openFromDht(item, HOURS)).toEqual(note());
    expect(await openFromDht(item, HOURS - 1)).toBeNull();
    importRecoveryKey(key(2));
    expect(noteKey(HOURS)).not.toBe(item.k);
    expect(await openFromDht(item, HOURS)).toBeNull();
  });

  it('stays the player\'s where another one takes over the computer while it is sealed', async () => {
    const sealing = sealForDht(note(), HOURS);
    importRecoveryKey(key(2));
    const item = (await sealing)!;
    expect(item.k).not.toBe(noteKey(HOURS));
    importRecoveryKey(key(1));
    expect(item).toEqual(await sealForDht(note(), HOURS));
  });

  it('is what the node\'s own test takes, byte for byte (dht_note.rs)', async () => {
    importRecoveryKey(vector.key);
    expect(await sealForDht(vector.note as LastRoomNote, vector.hour)).toEqual(vector.item);
    expect(await openFromDht(vector.item, vector.hour)).toEqual(vector.note);
  });

  it('names nobody: a key that changes with the hour and is not the player\'s, and one length for every room', async () => {
    const me = Buffer.from(getIdentityPub(), 'base64url').toString('hex');
    expect(new Set([me, noteKey(HOURS), noteKey(HOURS + 1), noteKey(HOURS + 2)]).size).toBe(4);
    const lengths = new Set<number>();
    for (const name of ['', 'Casino Royale', '🦊'.repeat(24)]) {
      const item = (await sealForDht(note({ name }), HOURS))!;
      lengths.add(Buffer.from(item.v, 'base64').length);
      expect(Buffer.from(item.v, 'base64').toString('latin1')).not.toMatch(/casino/i);
    }
    expect([...lengths]).toEqual([992]);
  });

  it('is signed the way BEP 44 has it, by the key it lies under', async () => {
    const item = (await sealForDht(note(), HOURS))!;
    const value = Buffer.from(item.v, 'base64');
    const signed = Buffer.concat([Buffer.from(`3:seqi${NOW}e1:v992:`), value]);
    const b64url = (hex: string): string => Buffer.from(hex, 'hex').toString('base64url');
    expect(item.seq).toBe(NOW);
    expect(verifyIdentity(b64url(item.k), signed, b64url(item.sig))).toBe(true);
  });

  it('comes out the same for the same note and another for any change, so no seal is ever used twice', async () => {
    const [one, again, other] = await Promise.all([note(), note(), note({ at: NOW + 1 })].map((n) => sealForDht(n, HOURS)));
    expect(again).toEqual(one);
    expect(other!.v.slice(0, 16)).not.toBe(one!.v.slice(0, 16));
  });

  it('keeps the way in short enough: addresses go first, then the last computers, and never the room or its key', async () => {
    const many = note({ pass: { ...note().pass, memberHints: Array.from({ length: 6 }, (_, i) => hint(i + 1)) } });
    const read = (await openFromDht((await sealForDht(many, HOURS))!, HOURS))!;
    expect(read).toMatchObject({ at: NOW, name: 'Casino Royale', pass: { roomId: 'casino', roomKeyB64: key(9) } });
    const hints = read.pass.memberHints!;
    expect(hints.length).toBeGreaterThanOrEqual(3);
    expect(hints[0]).toEqual(hint(1));
    expect(hints.map((h) => h.irohNodeId)).toEqual(hints.map((_, i) => nodeId(i + 1)));
    // A name that leaves no room for the way in goes as well.
    const wordy = note({ name: '🦊'.repeat(24), pass: { ...note().pass, roomId: 'r'.repeat(128), roomKeyB64: 'k'.repeat(128) } });
    expect((await openFromDht((await sealForDht(wordy, HOURS))!, HOURS))!.pass).toMatchObject({ roomId: 'r'.repeat(128), roomKeyB64: 'k'.repeat(128) });
    expect(await sealForDht(note({ pass: { ...note().pass, roomId: 'r'.repeat(2_000) } }), HOURS)).toBeNull();
  });

  it('is looked for under every hour it can still be from', () => {
    const hour = 495_000 * HOUR;
    expect(hoursToRead(hour + 30 * 60_000)).toEqual([495_000, 494_999, 494_998]);
    // A computer whose clock is a little ahead has begun the next hour.
    expect(hoursToRead(hour - 60_000)).toEqual([495_000, 494_999, 494_998, 494_997]);
  });

  it('is none where the value was changed on the way', async () => {
    const item = (await sealForDht(note(), HOURS))!;
    const bytes = Buffer.from(item.v, 'base64');
    bytes[500] ^= 1;
    for (const v of [bytes.toString('base64'), '', '*', item.v.slice(0, 400), 'undefined']) expect(await openFromDht({ v }, HOURS)).toBeNull();
  });
});

describe('in the home', () => {
  const HOME = 'home-1';
  const left = (doc: Y.Doc): Map<string, unknown> => new Map(doc.getMap(HOME_NOTES_MAP).entries());
  const leaveAtHome = async (...it: Parameters<typeof placeAtHome>): Promise<void> => (await placeAtHome(...it))?.();

  it('is sealed first, and then written in one step', async () => {
    const doc = new Y.Doc();
    const write = await placeAtHome(doc, HOME, note(), NOW);
    expect(left(doc).size).toBe(0);
    write?.();
    expect(left(doc).size).toBe(1);
  });

  it('has one of each computer, the newest in its place', async () => {
    const doc = new Y.Doc();
    await leaveAtHome(doc, HOME, note(), NOW);
    await leaveAtHome(doc, HOME, note({ from: 'desk', at: NOW + 1, name: 'Pool' }), NOW);
    await leaveAtHome(doc, HOME, note({ at: NOW + 2, name: 'Garden' }), NOW);
    const read = await readAtHome(doc, HOME);
    expect(read.map((n) => `${n.from} ${n.name}`).sort()).toEqual(['desk Pool', 'laptop Garden']);
  });

  it('tells a visitor nothing, and opens in no other home', async () => {
    const doc = new Y.Doc();
    await leaveAtHome(doc, HOME, note(), NOW);
    const [[tag, kept]] = left(doc);
    expect(`${tag} ${JSON.stringify(kept)}`).not.toMatch(/casino|laptop/i);
    expect(tag).not.toContain(getIdentityPub());
    expect(Object.keys(kept as object).sort()).toEqual(['day', 'sealed']);
    expect(await readAtHome(doc, 'home-2')).toEqual([]);
    importRecoveryKey(key(2));
    expect(await readAtHome(doc, HOME)).toEqual([]);
  });

  it('opens nothing longer than a note, whatever others leave under its name', async () => {
    const doc = new Y.Doc();
    await leaveAtHome(doc, HOME, note(), NOW);
    const [[tag, kept]] = left(doc);
    const { sealed, day } = kept as { sealed: string; day: number };
    const opens = vi.spyOn(crypto.subtle, 'decrypt');
    doc.getMap<unknown>(HOME_NOTES_MAP).set(tag, { day, sealed: 'A'.repeat(sealed.length + 4) });
    expect(await readAtHome(doc, HOME)).toEqual([]);
    expect(opens).not.toHaveBeenCalled();
    doc.getMap<unknown>(HOME_NOTES_MAP).set(tag, { day, sealed });
    expect(await readAtHome(doc, HOME)).toEqual([note()]);
    opens.mockRestore();
  });

  it('leaves the other players\' where they are', async () => {
    const doc = new Y.Doc();
    await leaveAtHome(doc, HOME, note(), NOW);
    importRecoveryKey(key(2));
    await leaveAtHome(doc, HOME, note({ name: 'Pool' }), NOW);
    expect(left(doc).size).toBe(2);
    expect((await readAtHome(doc, HOME)).map((n) => n.name)).toEqual(['Pool']);
    importRecoveryKey(key(1));
    expect((await readAtHome(doc, HOME)).map((n) => n.name)).toEqual(['Casino Royale']);
  });

  it('is cleared once its computer was not played on for two months, and so is what is no note', async () => {
    const doc = new Y.Doc();
    const DAY = 24 * HOUR;
    await leaveAtHome(doc, HOME, note({ from: 'old' }), NOW - 61 * DAY);
    await leaveAtHome(doc, HOME, note({ from: 'desk' }), NOW - 59 * DAY);
    doc.getMap<unknown>(HOME_NOTES_MAP).set('x', 'not a note');
    doc.getMap<unknown>(HOME_NOTES_MAP).set('y', { day: 1e9, sealed: '' });
    await leaveAtHome(doc, HOME, note(), NOW);
    expect((await readAtHome(doc, HOME)).map((n) => n.from).sort()).toEqual(['desk', 'laptop']);
    expect(left(doc).size).toBe(2);
  });

  it('takes 64 at most, and still renews one that is in it', async () => {
    const doc = new Y.Doc();
    await leaveAtHome(doc, HOME, note(), NOW);
    const notes = doc.getMap<unknown>(HOME_NOTES_MAP);
    for (let i = 0; i < 70; i++) notes.set(`n${i}`, { day: Math.floor(NOW / (24 * HOUR)), sealed: 'x' });
    await leaveAtHome(doc, HOME, note({ from: 'desk' }), NOW);
    expect((await readAtHome(doc, HOME)).map((n) => n.from)).toEqual(['laptop']);
    await leaveAtHome(doc, HOME, note({ name: 'Pool' }), NOW);
    expect((await readAtHome(doc, HOME)).map((n) => n.name)).toEqual(['Pool']);
  });
});
