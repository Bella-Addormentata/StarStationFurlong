/**
 * 👥🖥️ Contacts, keys to friends' rooms and open offers on two computers of one
 * player: what they do at one comes about at the other, and only their word takes
 * a thing away.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomBootstrap } from './network/protocol';

/** What each computer keeps; `at` is the one that is played on now. */
const computers = new Map<string, Map<string, string>>();
let at = 'desktop';
const here = (): Map<string, string> => {
  if (!computers.has(at)) computers.set(at, new Map());
  return computers.get(at)!;
};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => here().get(k) ?? null,
  setItem: (k: string, v: string) => void here().set(k, v),
  removeItem: (k: string) => void here().delete(k),
});
vi.mock('./identity', async (original) => ({ ...(await original<typeof import('./identity')>()), getPlayerId: () => `player at the ${at}` }));
// No room answers here.
vi.mock('./network/NetworkProvider', () => ({
  NetworkProvider: class {
    markPassPrefetch(): void {}
    setAwaitedProbe(): void {}
    connect = (): Promise<void> => new Promise(() => {});
    async disconnect(): Promise<void> {}
  },
}));

const { addContactFromCard, addContactFromRoomEntry, encodeMyCard, getContact, initContacts, listContacts, reconstructCard, removeContact, setFriend } = await import('./contacts');
const { getIdentityPub, importRecoveryKey, signIdentity, signNameCert } = await import('./keypair');
const { sayGone, sayOfModule } = await import('./myModules');
const { listedPass } = await import('./myModulesHere');
const { THINGS, hearOfThings, myComputers, myThing, myThings, readThing } = await import('./myThings');
const { followChanges, learnThings, listThingsHere, thingsArrivedLine } = await import('./myThingsHere');
const { offerSignBytes } = await import('./offerBytes');
const { dropOfferMade, makeOffer, offersMade, recordOfferMade } = await import('./offers');
const { homeSeed } = await import('./playerBackup');
const { addPass, initRoomPasses, listPasses, passName, passSeed, removePass } = await import('./roomPasses');
type Arrived = import('./myThingsHere').Arrived;
type HereDeps = import('./myThingsHere').HereDeps;

const DAY = 24 * 3_600_000;
const NOW = 20_800 * DAY;
let now = NOW;
const key = (fill: number): string => Buffer.alloc(32, fill).toString('base64url');
const nodeId = (n: number): string => n.toString(16).padStart(64, 'a');
const hints = (n: number) => ({ irohNodeId: nodeId(n), irohRelayUrls: ['https://relay.example./'], irohDirectAddrs: ['192.168.1.20:44442'] });
const decode = (seed: string): RoomBootstrap | null => {
  try {
    return JSON.parse(atob(seed)) as RoomBootstrap;
  } catch {
    return null;
  }
};
const pass = (roomId: string, n = 1, over = {}): string =>
  homeSeed({ v: 2, roomId, roomKeyB64: `the key of ${roomId}`, memberHints: [hints(n)], ...over });

/** Who someone is to the player: their card, and how to be them for a moment. */
const ME = key(1);
const as = <T,>(player: string, does: () => T): T => {
  importRecoveryKey(player);
  const result = does();
  importRecoveryKey(ME);
  return result;
};
const [KIM, ROBIN] = [2, 3].map((n) => as(key(n), getIdentityPub));
const cardOf = (n: number, name: string, node = n): string => as(key(n), () => {
  initContacts({ myName: () => name, myHints: () => hints(node) });
  return encodeMyCard();
});

let said = 0;
const deps: HereDeps = {
  decode,
  isWelcome: (roomId) => roomId === 'welcome',
  // As main.ts fileListed does: a pass that is here learns of the computers that
  // keep the room since.
  file: (room) => {
    const way = listedPass(room);
    const held = decode(passSeed(room.roomId) ?? '');
    if (!way) return;
    const ways = [...(held?.memberHints ?? []), ...(way.memberHints ?? [])];
    const all = ways.filter(({ irohNodeId }, i) => ways.findIndex((w) => w.irohNodeId === irohNodeId) === i);
    if (!held || all.length > held.memberHints!.length) addPass(homeSeed({ ...way, memberHints: all }), room.name, { byItself: true });
  },
  said: () => void said++,
  now: () => now,
};
followChanges(deps);

/** The game is open on this computer now. */
const open = (name: string): void => {
  at = name;
  importRecoveryKey(ME);
  initContacts({ myName: () => 'Me', myHints: () => null });
  initRoomPasses({ decode, resolve: async (boot) => boot });
};
/** What the list on one says gets to the other, by the home or by the DHT. */
const over = (from: string, to: string, by = (list: ReturnType<typeof myThings>) => list): Arrived => {
  open(from);
  listThingsHere(deps);
  const list = JSON.stringify(by(myThings(getIdentityPub(), now)));
  open(to);
  listThingsHere(deps);
  return learnThings(hearOfThings(getIdentityPub(), (JSON.parse(list) as unknown[]).map((one) => readThing(one)!), now), deps);
};
const overDht = (from: string, to: string): Arrived => over(from, to, (list) => THINGS.forDht(list, now));
const names = (): string[] => listContacts().map((c) => `${c.name}${c.friend ? ' ★' : ''}`).sort();
const rooms = (): string[] => listPasses().map((p) => p.roomId).sort();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  computers.clear();
  now = NOW;
  open('laptop');
  open('desktop');
  said = 0;
});

describe('what a computer had before there was a list', () => {
  it('comes about on the other one, and the other way round', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    setFriend(KIM, true);
    addPass(pass('greenhouse', 4), 'Greenhouse');
    const offer = makeOffer({ kind: 'deed', roomId: 'den', roomName: 'The Den' }, 'Me', { toPub: KIM });
    recordOfferMade(offer);
    here().delete('ssf-my-things'); // as an older game leaves it
    open('laptop');
    addContactFromCard(cardOf(3, 'Robin'));
    here().delete('ssf-my-things');

    expect(over('desktop', 'laptop')).toEqual({ contacts: ['Kim'], rooms: ['Greenhouse'], offers: 1 });
    expect([names(), rooms(), offersMade().map((made) => made.offer)]).toEqual([['Kim ★', 'Robin'], ['greenhouse'], [offer]]);
    expect(passName('greenhouse')).toBe('Greenhouse');
    expect(decode(passSeed('greenhouse')!)).toEqual({ v: 2, roomId: 'greenhouse', roomKeyB64: 'the key of greenhouse', memberHints: [{ irohNodeId: nodeId(4) }] });
    // The card is as Kim signed it: the player can introduce them from here, too.
    expect(reconstructCard(getContact(KIM)!)).toMatchObject({ pub: KIM, hints: hints(2) });

    expect(over('laptop', 'desktop')).toEqual({ contacts: ['Robin'], rooms: [], offers: 0 });
    expect(names()).toEqual(['Kim ★', 'Robin']);
    expect(myComputers(getIdentityPub(), now)).toEqual(['player at the desktop', 'player at the laptop']);
    expect(over('desktop', 'laptop')).toEqual({ contacts: [], rooms: [], offers: 0 });
  });

  it('makes a friend of one computer a friend on both', () => {
    const card = cardOf(2, 'Kim');
    open('desktop');
    addContactFromCard(card);
    setFriend(KIM, true);
    here().delete('ssf-my-things');
    vi.setSystemTime(NOW + DAY);
    now += DAY;
    open('laptop');
    addContactFromCard(card);
    here().delete('ssf-my-things');
    over('laptop', 'desktop');
    expect(names()).toEqual(['Kim ★']);
    over('desktop', 'laptop');
    expect(names()).toEqual(['Kim ★']);
  });

  it('is not the player themselves, nor what has another way to go', () => {
    const own = cardOf(1, 'Me');
    here().set('ssf-contacts', JSON.stringify([{ pub: getIdentityPub(), name: 'Me', friend: false, addedAt: 1 }]));
    open('desktop');
    addContactFromCard(own);
    for (const roomId of ['welcome', 'den', 'shed', 'attic', 'hut']) addPass(pass(roomId), roomId.toUpperCase());
    here().delete('ssf-my-things');
    sayOfModule(getIdentityPub(), { roomId: 'den', is: 'own', name: 'The Den' }, now);
    sayOfModule(getIdentityPub(), { roomId: 'shed', is: 'building', name: '' }, now);
    sayGone(getIdentityPub(), 'attic', now); // taken apart
    sayGone(getIdentityPub(), 'hut', now, '00001y5vgf3'); // somebody else's now, and still worth a visit
    recordOfferMade(as(key(2), () => makeOffer({ kind: 'deed', roomId: 'den', roomName: '' }, 'Kim', {})));
    here().delete('ssf-my-things');
    listThingsHere(deps);
    expect(myThings(getIdentityPub(), now).map((t) => t.thing).sort()).toEqual(['computer:player at the desktop', 'room:hut']);
  });

  it('leaves out what would take the room of many: no card or pass is as long as its maker likes', () => {
    addContactFromCard(as(key(2), () => {
      initContacts({ myName: () => 'K'.repeat(5_000), myHints: () => ({ ...hints(2), irohDirectAddrs: Array(500).fill('192.168.1.20:44442') }) });
      return encodeMyCard();
    }));
    open('desktop');
    const theirs = as(key(2), () => { initContacts({ myName: () => 'K', myHints: () => null }); return encodeMyCard(); });
    expect(theirs).toBeTruthy();
    addPass(pass('greenhouse', 4, { roomKeyB64: 'k'.repeat(5_000) }));
    addPass(btoa(JSON.stringify({ v: 1, roomId: 'keyless', wtUrl: '', certHashesB64: [] })));
    listThingsHere(deps);
    const list = myThings(getIdentityPub(), now);
    expect(JSON.stringify(list).length).toBeLessThan(1_000);
    expect(list.filter((t) => t.thing.startsWith('room'))).toEqual([]);
  });

  it('is on it with no name where nobody gave the room one', () => {
    addPass(pass('module-0123456789'));
    expect(passName('module-0123456789')).not.toBe('');
    expect(myThing(getIdentityPub(), 'room:module-0123456789', now)?.name).toBe('');
  });

  it('is left as it is, with nothing written, where the list says the same', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    open('desktop');
    addPass(pass('greenhouse', 4), 'Greenhouse');
    recordOfferMade(makeOffer({ kind: 'deed', roomId: 'den', roomName: 'The Den' }, 'Me', { toPub: KIM }));
    listThingsHere(deps);
    const written = vi.spyOn(here(), 'set');
    listThingsHere(deps);
    expect(written).not.toHaveBeenCalled();
  });
});

describe('what the player does at one computer', () => {
  beforeEach(() => {
    addContactFromCard(cardOf(2, 'Kim'));
    open('desktop');
    addPass(pass('greenhouse', 4), 'Greenhouse');
    recordOfferMade(makeOffer({ kind: 'deed', roomId: 'den', roomName: 'The Den' }, 'Me', { toPub: KIM }));
    over('desktop', 'laptop');
    said = 0;
    now += 60_000;
  });

  it('is said at once, and comes about at the other', () => {
    setFriend(KIM, true);
    expect(said).toBe(1);
    over('laptop', 'desktop');
    expect(names()).toEqual(['Kim ★']);
    removeContact(KIM);
    removePass('greenhouse');
    dropOfferMade(offersMade()[0].offer.nonce);
    expect(said).toBe(4);
    recordOfferMade(makeOffer({ kind: 'deed', roomId: 'den', roomName: 'The Den' }, 'Me', {}));
    expect(said).toBe(5);
    expect(over('desktop', 'laptop').offers).toBe(1);
    dropOfferMade(offersMade()[0].offer.nonce);
    open('desktop');
    dropOfferMade(offersMade()[0].offer.nonce);
    expect(over('desktop', 'laptop')).toEqual({ contacts: [], rooms: [], offers: 0 });
    expect([names(), rooms(), offersMade()]).toEqual([[], [], []]);
  });

  it('is not undone by what the other one had: that knew no better', () => {
    removeContact(KIM);
    removePass('greenhouse');
    over('laptop', 'desktop');
    over('desktop', 'laptop');
    expect([names(), rooms()]).toEqual([[], []]);
    // It is their word again when they add it once more, there.
    now += 60_000;
    addPass(pass('greenhouse', 5), 'Greenhouse');
    expect(over('laptop', 'desktop').rooms).toEqual(['Greenhouse']);
    expect(rooms()).toEqual(['greenhouse']);
  });

  it('counts for more than what the game files by itself: a key thrown out stays out', () => {
    // Thrown out while they were in the room. They go on from there at a computer
    // that was not on before, and its game files the way into the room they are in.
    removePass('greenhouse');
    computers.delete('desktop');
    open('desktop');
    now += 60_000;
    vi.setSystemTime(now);
    addPass(pass('greenhouse', 4), 'Greenhouse', { byItself: true });
    addPass(pass('greenhouse', 5), '', { byItself: true });
    addPass(pass('cellar'), 'Cellar', { byItself: true });
    expect([rooms(), said]).toEqual([['cellar', 'greenhouse'], 1]);
    // One that they said nothing of goes along like any other.
    expect(over('desktop', 'laptop').rooms).toEqual(['Cellar']);
    expect(rooms()).toEqual(['cellar']);
    over('laptop', 'desktop');
    expect(rooms()).toEqual(['cellar']);
  });

  it('is said once: what came from the other computer is not their word again', () => {
    over('laptop', 'desktop');
    const before = JSON.stringify(myThings(getIdentityPub(), now));
    expect(said).toBe(0);
    listThingsHere(deps);
    expect([said, JSON.stringify(myThings(getIdentityPub(), now))]).toEqual([0, before]);
    // Nor is another way into a room, beside the one that is here.
    addPass(pass('greenhouse', 5));
    expect(said).toBe(1);
    over('desktop', 'laptop');
    expect(decode(passSeed('greenhouse')!)!.memberHints!.map((h) => h.irohNodeId)).toEqual([nodeId(4), nodeId(5)]);
    expect([said, myThing(getIdentityPub(), 'room:greenhouse', now)]).toEqual([1, expect.objectContaining({ at: now, nodes: [nodeId(5)] })]);
    // Nor is what a newer game says there with more than this one knows of.
    const more = readThing({ thing: `contact:${KIM}`, at: now, gone: true, why: 'moved' })!;
    learnThings(hearOfThings(getIdentityPub(), [more], now), deps);
    expect([names(), said, myThing(getIdentityPub(), more.thing, now)]).toEqual([[], 1, more]);
  });

  it('comes about with the next look where the game was closed right after it came in', () => {
    open('desktop');
    removeContact(KIM);
    addPass(pass('cellar'), 'Cellar');
    const list = myThings(getIdentityPub(), now);
    open('laptop');
    hearOfThings(getIdentityPub(), list, now);
    expect([names(), rooms()]).toEqual([['Kim'], ['greenhouse']]);
    listThingsHere(deps);
    expect([names(), rooms()]).toEqual([[], ['cellar', 'greenhouse']]);
  });

  it('takes nothing away that a list only lacks', () => {
    here().delete('ssf-my-things');
    over('laptop', 'desktop', () => []);
    expect([names(), rooms(), offersMade()]).toEqual([['Kim'], ['greenhouse'], [expect.anything()]]);
  });

  it('keeps a room that becomes theirs in step where it was a friend\'s before', () => {
    sayOfModule(getIdentityPub(), { roomId: 'greenhouse', is: 'own', name: 'Greenhouse', key: 'k' }, now);
    // Thrown out there, before they heard that it is theirs.
    learnThings([{ now: { thing: 'room:greenhouse', at: now, gone: true }, before: null }], deps);
    expect(rooms()).toEqual(['greenhouse']);
    removePass('greenhouse');
    expect(myThing(getIdentityPub(), 'room:greenhouse', now)?.gone).toBe(true);
    // One of theirs that was nobody else's is left to the list of their modules.
    sayOfModule(getIdentityPub(), { roomId: 'den', is: 'own', name: 'The Den', key: 'k' }, now);
    addPass(pass('den'));
    removePass('den');
    expect(myThing(getIdentityPub(), 'room:den', now)).toBeNull();
  });
});

describe('a contact', () => {
  it('goes by the newest card, whichever computer was given it', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    over('desktop', 'laptop');
    vi.setSystemTime(NOW + DAY);
    now += DAY;
    const newer = cardOf(2, 'Kim', 7);
    open('laptop');
    addContactFromCard(newer);
    over('laptop', 'desktop');
    expect(getContact(KIM)?.hints).toEqual(hints(7));
    expect(reconstructCard(getContact(KIM)!)).not.toBeNull();
    expect(listContacts()).toHaveLength(1);
  });

  it('has the newest card there is here, though that is too long for the list', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    vi.setSystemTime(NOW + DAY);
    now += DAY;
    const long = { ...hints(2), irohDirectAddrs: Array<string>(60).fill('192.168.1.20:44442') };
    const newer = as(key(2), () => { initContacts({ myName: () => 'Kim', myHints: () => long }); return encodeMyCard(); });
    open('desktop');
    addContactFromCard(newer);
    expect(getContact(KIM)?.hints).toEqual(long);
    expect(myThing(getIdentityPub(), `contact:${KIM}`, now)?.card?.hints).toEqual(hints(2));
    listThingsHere(deps);
    expect(getContact(KIM)?.hints).toEqual(long);
  });

  it('has the way to them from the DHT, and the whole card with the list of the home', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    setFriend(KIM, true);
    expect(overDht('desktop', 'laptop').contacts).toEqual(['Kim']);
    expect(getContact(KIM)).toMatchObject({ name: 'Kim', friend: true, hints: { irohNodeId: nodeId(2) } });
    expect(reconstructCard(getContact(KIM)!)).toBeNull();
    // Their node is off the list again if the player says something else of them there.
    setFriend(KIM, false);
    expect(over('desktop', 'laptop')).toEqual({ contacts: [], rooms: [], offers: 0 });
    expect(getContact(KIM)).toMatchObject({ friend: false, hints: hints(2), discoverable: true });
    expect(reconstructCard(getContact(KIM)!)).not.toBeNull();
  });

  it('that an older game kept without their card can be called from the other computer too', () => {
    const met = { pub: KIM, name: 'Kim', friend: true, addedAt: 1 };
    here().set('ssf-contacts', JSON.stringify([{ ...met, hints: hints(2) }]));
    over('desktop', 'laptop');
    expect(getContact(KIM)).toMatchObject({ friend: true, hints: { irohNodeId: nodeId(2) } });
    // One who knows a way to them keeps it: nothing says which is the later one.
    here().set('ssf-contacts', JSON.stringify([{ ...met, hints: hints(7) }]));
    now += DAY;
    open('desktop');
    setFriend(KIM, false);
    over('desktop', 'laptop');
    expect(getContact(KIM)).toMatchObject({ friend: false, hints: hints(7) });
    // A newer card counts, though it has no way to them any more.
    addContactFromCard(cardOf(2, 'Kim'));
    open('desktop');
    here().set('ssf-contacts', JSON.stringify([met]));
    over('laptop', 'desktop');
    expect(getContact(KIM)?.hints).toEqual(hints(2));
  });

  it('has their newest card back with the next look, where an older one was pasted', () => {
    const older = cardOf(2, 'Kim');
    vi.setSystemTime(NOW + DAY);
    now += DAY;
    const newer = cardOf(2, 'Kim', 7);
    open('desktop');
    addContactFromCard(newer);
    addContactFromCard(older);
    listThingsHere(deps);
    expect(getContact(KIM)?.hints).toEqual(hints(7));
    expect(reconstructCard(getContact(KIM)!)).not.toBeNull();
  });

  it('that was met in a room has no card, and loses none by that', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    over('desktop', 'laptop');
    now += DAY;
    const signed = as(key(2), () => signNameCert('Kimberly'));
    addContactFromRoomEntry(KIM, 'Kimberly', signed, { friend: true });
    for (const [from, to] of [['laptop', 'desktop'], ['desktop', 'laptop']]) {
      over(from, to);
      expect(getContact(KIM)).toMatchObject({ name: 'Kimberly', friend: true, hints: hints(2) });
      // They can still be introduced, by the name that they signed.
      expect(reconstructCard(getContact(KIM)!)?.name).toBe('Kim');
    }
    computers.delete('desktop');
    over('laptop', 'desktop');
    expect([getContact(KIM)!.name, reconstructCard(getContact(KIM)!)?.name]).toEqual(['Kimberly', 'Kim']);
    // One that an older game kept has only the one name.
    const { cardName: _, ...before } = { ...getContact(KIM)!, name: 'Kim' };
    here().set('ssf-contacts', JSON.stringify([before]));
    open('laptop');
    expect(reconstructCard(getContact(KIM)!)?.name).toBe('Kim');
    addContactFromRoomEntry(KIM, 'Kimberly', signed);
    expect([getContact(KIM)!.name, reconstructCard(getContact(KIM)!)?.name]).toEqual(['Kimberly', 'Kim']);
  });

  it('goes by the name in their newest card, though the player said something else of them since', () => {
    addContactFromCard(cardOf(2, 'Kim'));
    over('desktop', 'laptop');
    vi.setSystemTime(NOW + DAY);
    const newer = cardOf(2, 'Kimberly', 7);
    open('laptop');
    now += DAY;
    addContactFromCard(newer);
    open('desktop');
    now += DAY;
    setFriend(KIM, true);
    for (const [from, to] of [['laptop', 'desktop'], ['desktop', 'laptop']]) {
      over(from, to);
      expect(names()).toEqual(['Kimberly ★']);
      expect(reconstructCard(getContact(KIM)!)).toMatchObject({ name: 'Kimberly', hints: hints(7) });
    }
    // On the DHT, too, which has only so much of a name.
    computers.delete('laptop');
    overDht('desktop', 'laptop');
    expect(names()).toEqual(['Kimberly ★']);
    const long = cardOf(2, 'K'.repeat(100));
    open('desktop');
    addContactFromCard(long);
    expect(overDht('desktop', 'laptop').contacts).toEqual([]);
    expect(names()).toEqual([`${'K'.repeat(60)} ★`]);
    over('desktop', 'laptop');
    expect(reconstructCard(getContact(KIM)!)?.name).toBe('K'.repeat(100));
  });
});

describe('a key', () => {
  it('that can\'t be read is not one that came over', () => {
    const cellar = { thing: 'room:cellar', at: now, name: 'Cellar' };
    expect(learnThings([{ now: cellar, before: null }], deps).rooms).toEqual([]);
    expect(learnThings([{ now: { ...cellar, key: 'k' }, before: null }], deps).rooms).toEqual(['Cellar']);
  });
});

describe('an offer', () => {
  it('is taken over only as the player signed it', () => {
    const offer = makeOffer({ kind: 'deed', roomId: 'den', roomName: 'The Den' }, 'Me', { toPub: KIM });
    const { sig: _sig, ...bare } = { ...offer, makerPub: KIM };
    const kims = { ...bare, sig: as(key(2), () => signIdentity(offerSignBytes(bare))) };
    const forged = [
      ['offer:another', offer],
      [`offer:${offer.nonce}`, { ...offer, toPub: ROBIN }],
      [`offer:${offer.nonce}`, kims],
      [`offer:${offer.nonce}`, { nonce: offer.nonce }],
      [`offer:${offer.nonce}`, undefined],
    ].map(([thing, offered]) => ({ thing, at: now, offer: offered }) as never);
    for (const one of forged) expect(learnThings([{ now: one, before: null }], deps).offers).toBe(0);
    expect(offersMade()).toEqual([]);
    expect(learnThings([{ now: { thing: `offer:${offer.nonce}`, at: now, offer }, before: null }], deps).offers).toBe(1);
    expect(offersMade().map((made) => made.offer)).toEqual([offer]);
  });
});

describe('the phone', () => {
  it('says what came over', () => {
    const line = (contacts: string[], roomNames: string[], offers: number): string => thingsArrivedLine({ contacts, rooms: roomNames, offers });
    expect(line([], [], 0)).toBe('');
    expect(line(['Kim'], [], 0)).toBe('👥 Your contact Kim came over from your other computer.');
    expect(line([], ['Greenhouse'], 0)).toBe('👥 The way into Greenhouse came over from your other computer.');
    expect(line([], [''], 1)).toBe('👥 The way into a room and an offer you made came over from your other computer.');
    expect(line(['Kim', 'Robin'], ['A', ''], 3)).toBe('👥 2 contacts (Kim, Robin), 2 rooms and 3 offers you made came over from your other computer.');
    expect(line(['A', 'B', 'C', 'D', 'E'], [], 0)).toBe('👥 5 contacts came over from your other computer.');
  });
});

describe('the game', () => {
  const main = readFileSync(fileURLToPath(new URL('./main.ts', import.meta.url)), 'utf8');
  const bodyOf = (from: string, to = '\n}\n'): string => main.slice(main.indexOf(from), main.indexOf(to, main.indexOf(from)));
  const exchange = bodyOf('const thingsExchange = createListExchange(THINGS, {', '\n});\n');

  it('says what is here only once it was read from storage, and of the player who is here', () => {
    expect(exchange).toContain('hasOthers: () => roomPassesInited && !takenOver() && otherComputers(getIdentityPub()) !== null,');
    expect(exchange).toContain('notice: () => listThingsHere(thingsHere),');
    const join = bodyOf('async function joinRoomAtEpoch(');
    expect(join.indexOf('roomPassesInited = true;')).toBeGreaterThan(0);
    expect(join).toMatch(/roomPassesInited = true;\s+initRoomPasses\(\{[^]*?\}\);\s+(?:\/\/[^\n]*\s+)*initContacts\(\{/);
  });

  it('ends an offer of the module they are in that came over long after it ran out', () => {
    const steps = ['learnThings(news, thingsHere)', 'if (activeBootstrap && roomStateArrivedNow()) standByOffers(activeBootstrap.roomId);'].map((step) => exchange.indexOf(step));
    expect(steps[0]).toBeGreaterThan(0);
    expect(steps[1]).toBeGreaterThan(steps[0]);
  });

  it('goes the ways of the modules\' list, at the same times', () => {
    for (const list of ['MODULES', 'THINGS']) expect(main).toMatch(new RegExp(`createListExchange\\(${list}, \\{\\s+\\.\\.\\.listWays,`));
    expect(bodyOf('const lastRoomKeeper = createLastRoomKeeper({', '\n});\n')).toMatch(/moduleExchange\.soon\(\);[^\n]*\s+thingsExchange\.soon\(\);/);
    expect(bodyOf('async function listRoomHere(')).toMatch(/moduleExchange\.once\(\);\s+thingsExchange\.once\(\);/);
    expect(bodyOf('function becomePlayer(')).toContain('thingsExchange.stop();');
  });

  it('files a room of the list as one of the player\'s own, and tells the list of every change', () => {
    const wired = bodyOf('const thingsHere: HereDeps = {', '\nfollowChanges(thingsHere);');
    expect(wired).toContain('file: (room) => void fileListed(room, true),');
    expect(bodyOf('function fileListed(')).toContain('addPass(encodeBootstrapSeed(more), "", { byItself: true });');
    expect(wired).toContain('said: () => thingsExchange.soon(),');
    expect(wired).toContain('isWelcome: (roomId) => roomId === DEFAULT_STATION.welcomeRoomId,');
    expect(main.match(/\nfollowChanges\(thingsHere\);\n/g)).toHaveLength(1);
  });
});
