/**
 * 🔏 The signed deed in a room's data (roomDeedDoc.ts): what a game goes by,
 * remembers and puts right when somebody in the room writes over its owner, and
 * offers (offers.ts) settled on it. Each player here has a computer of their
 * own, and the room's data is on all of them.
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';

let storage = new Map<string, string>();
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error('QuotaExceededError');
    storage.set(k, v);
  },
  removeItem: (k: string) => void storage.delete(k),
});
const heard: ((e: { key: string | null }) => void)[] = [];
vi.stubGlobal('window', { addEventListener: (type: string, fn: (typeof heard)[number]) => { if (type === 'storage') heard.push(fn); } });
/** The game in another window of this computer wrote something under `key`. */
const otherWindow = (key: string | null): void => { for (const fn of heard) fn({ key }); };

const { getIdentityPub, hasStoredIdentity, importRecoveryKey, previewRecoveryKey, signIdentity } = await import('./keypair');
const {
  DEED_MAP, beginDeed, bringToCompany, companyWordChanged, deedIn, deedMender, deedOfferTime, deedOwnerIn, deedToMend, endDeedOffer, giveDeed, keptDeed, keyByDeed, ownerKeyIn, plainOwnerKey, provenKey, setCompanyWord, takeDeed, takeFromCompany,
} = await import('./roomDeedDoc');
const { deedLineId, firstDeedLine, madeRoomId, nextDeedLine, roomSalt, signDeedLine } = await import('./roomDeed');
const {
  bindOffers, makeOffer, nonceMark, offerMark, offersMade, recordOfferMade, redeemDeedOffer, revokeOffer, settleDeedInDoc, standByOffers,
} = await import('./offers');
const { sayGone, sayOfModule } = await import('./myModules');
const { ownerWrite } = await import('./ownerWrites');

const NOW = 1_800_000_000_000;
const DAY = 24 * 3_600_000;
const ROOM_KEY = Buffer.alloc(32, 7).toString('base64url');

/** A player on a computer of their own. */
function player(name: string, n: number) {
  const seed = Buffer.alloc(32, n).toString('base64url');
  const kept = new Map<string, string>();
  return {
    name,
    id: `id-${name}`,
    pub: previewRecoveryKey(seed)!.pub,
    /** They are the ones at the game now. */
    plays() {
      storage = kept;
      importRecoveryKey(seed);
    },
    forgets: () => kept.clear(),
  };
}
const ann = player('ann', 1);
const annsLaptop = player('ann', 1);
const ben = player('ben', 2);
const cat = player('cat', 3);
type Player = typeof ann;

const MADE = madeRoomId(ann.pub, roomSalt(ROOM_KEY));
const OLD = 'module-a1b2c3';

function enters(doc: Y.Doc, who: Player): void {
  doc.getMap('players').set(who.id, { name: who.name, keyB64: who.pub, joinedAt: doc.getMap('players').size + 1 });
}
const setOwner = (doc: Y.Doc, id: string): void => void doc.getMap('roomInfo').set('owner', id);

/** Ann's room, with Ben and Cat in it; `made` with a deed, or from before them. */
function room(made = true): Y.Doc {
  const doc = new Y.Doc();
  ann.plays();
  for (const who of [ann, ben, cat]) enters(doc, who);
  setOwner(doc, ann.id);
  if (made) beginDeed(doc, MADE, ROOM_KEY);
  return doc;
}
/** Another computer's copy of it, with what it has been sent so far. */
function copyOf(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}
const sync = (a: Y.Doc, b: Y.Doc): void => {
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
};
/** The room as `who` finds it, coming in now; they are the ones at the game. */
function seenBy(who: Player, doc: Y.Doc, roomId = MADE): Y.Doc {
  who.plays();
  const copy = copyOf(doc);
  deedIn(copy, roomId);
  return copy;
}
/** What a changed game of Ben's does to take the room. */
function takeover(doc: Y.Doc): void {
  doc.transact(() => {
    doc.getMap(DEED_MAP).forEach((_line, id) => doc.getMap(DEED_MAP).delete(id));
    setOwner(doc, ben.id);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  for (const who of [ann, annsLaptop, ben, cat]) who.forgets();
  full = false;
  ann.plays();
});
afterEach(() => { vi.useRealTimers(); });

describe('whose a room is', () => {
  it('is said by the plain line in a room from before deeds, never by the legacy marker', () => {
    const doc = new Y.Doc();
    expect(plainOwnerKey(doc)).toBeUndefined();
    setOwner(doc, ann.id);
    expect(plainOwnerKey(doc)).toBeUndefined();
    enters(doc, ann);
    expect(plainOwnerKey(doc)).toBe(ann.pub);
    expect(deedOwnerIn(doc, OLD)).toBeUndefined();
    expect(ownerKeyIn(doc, OLD)).toBe(ann.pub);
    doc.getMap('players').set('Local-Clone', { keyB64: ben.pub });
    setOwner(doc, 'Local-Clone');
    expect(plainOwnerKey(doc)).toBeUndefined();
    expect(ownerKeyIn(doc, OLD)).toBeUndefined();
  });

  it('is said by the deed where it has one, whatever the plain line says', () => {
    const doc = room();
    for (const id of [ann.id, ben.id, 'nobody', 'Local-Clone']) {
      setOwner(doc, id);
      expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
    }
  });

  it('is not told by a plain line in a room that was made with a deed, once that is gone', () => {
    const doc = room();
    takeover(doc);
    const cats = seenBy(cat, doc); // has not been here before
    expect(deedOwnerIn(cats, MADE)).toBeNull();
    expect(ownerKeyIn(cats, MADE)).toBeUndefined();
  });

  it('is known as soon as a line of the deed comes in, whoever asks first', () => {
    const doc = room();
    doc.getMap(DEED_MAP).set('x', 'junk');
    const seen: unknown[] = [ownerKeyIn(doc, MADE)];
    const there = copyOf(doc);
    there.transact(() => {
      there.getMap(DEED_MAP).delete('x'); // as many as before
      giveDeed(there, MADE, ben.pub);
    });
    doc.on('beforeObserverCalls', () => { seen.push(ownerKeyIn(doc, MADE)); }); // the casino counts here
    sync(there, doc);
    expect(seen).toEqual([ann.pub, ben.pub]);
  });

  it('is not known yet while the room’s own data is on its way', () => {
    expect(deedOwnerIn(new Y.Doc(), MADE)).toBeUndefined();
  });

  it('is said by the deed all the same once somebody takes the plain line out', () => {
    const doc = room();
    const seen: unknown[] = [deedOwnerIn(doc, MADE)];
    doc.on('beforeObserverCalls', () => { seen.push(deedOwnerIn(doc, MADE)); }); // the casino counts here
    doc.getMap('roomInfo').delete('owner');
    deedToMend(doc, MADE)!();
    expect(seen).toEqual([ann.pub, ann.pub, ann.pub]);
    expect(doc.getMap('roomInfo').get('owner')).toBe(ann.id);
    // Nor with all of the deed.
    doc.transact(() => {
      doc.getMap(DEED_MAP).clear();
      doc.getMap('roomInfo').delete('owner');
    });
    expect(deedOwnerIn(doc, MADE)).toBe(ann.pub);
    deedToMend(doc, MADE)!();
    // Also for whoever comes in just then, and in a copy that is empty yet it says nothing.
    doc.getMap('roomInfo').delete('owner');
    for (const who of [ben, ann]) {
      const copy = seenBy(who, doc);
      expect(deedOwnerIn(copy, MADE)).toBe(ann.pub);
      expect(deedOwnerIn(new Y.Doc(), MADE)).toBeUndefined();
    }
    // In a room from before deeds there is nothing else that says it.
    const old = room(false);
    expect(deedOwnerIn(old, OLD)).toBeUndefined();
    old.getMap('roomInfo').delete('owner');
    expect(deedOwnerIn(old, OLD)).toBeUndefined();
  });

  it('is the same in all copies of the room on this computer, as soon as one of them has it', () => {
    const doc = room();
    const copies = [1, 2, 3].map(() => seenBy(cat, doc));
    ann.plays();
    giveDeed(doc, MADE, ben.pub);
    cat.plays();
    sync(doc, copies[0]);
    expect(copies.map((copy) => ownerKeyIn(copy, MADE))).toEqual([ben.pub, ben.pub, ben.pub]);
  });

  it('is the same in the game in another window', () => {
    const doc = room();
    const cats = seenBy(cat, doc);
    const before = storage.get('ssf-room-deeds')!;
    ann.plays();
    giveDeed(doc, MADE, ben.pub);
    seenBy(cat, doc);
    const after = storage.get('ssf-room-deeds')!;
    for (const [kept, key, owner] of [[before, 'ssf-room-deeds', ann], [after, 'ssf-room-deeds', ben], ['[]', null, ann]] as const) {
      storage.set('ssf-room-deeds', kept);
      otherWindow(key);
      expect(ownerKeyIn(cats, MADE)).toBe(owner.pub);
    }
  });

  it('is not said by a deed that somebody signs for a room from before them', () => {
    const doc = room(false);
    ben.plays();
    expect(beginDeed(doc, OLD)).toBeNull();
    expect(doc.getMap(DEED_MAP).size).toBe(0);
    const bens = new Y.Doc();
    enters(bens, ben);
    setOwner(bens, ben.id);
    beginDeed(bens, OLD);
    bens.getMap(DEED_MAP).forEach((line, id) => doc.getMap(DEED_MAP).set(id, line));
    for (const who of [ann, cat]) {
      const theirs = seenBy(who, doc, OLD);
      expect(deedOwnerIn(theirs, OLD)).toBeUndefined();
      expect(ownerKeyIn(theirs, OLD)).toBe(ann.pub);
      // It counts once the room was given to him with a game from before deeds.
      setOwner(theirs, ben.id);
      expect(deedOwnerIn(theirs, OLD)).toBe(ben.pub);
    }
  });
});

describe('a deed begins', () => {
  it('for a new module with its maker, on whichever of their computers, and only once', () => {
    const doc = room(false);
    const other = copyOf(doc);
    expect(beginDeed(doc, MADE, ROOM_KEY)?.owner).toBe(ann.pub);
    beginDeed(other, MADE, ROOM_KEY);
    beginDeed(doc, MADE, ROOM_KEY);
    sync(doc, other);
    expect(doc.getMap(DEED_MAP).size).toBe(1);
  });

  it('for no one else there, with the way in or without', () => {
    const doc = room(false);
    setOwner(doc, ben.id);
    ben.plays();
    expect(beginDeed(doc, MADE, ROOM_KEY)).toBeNull();
    ann.plays();
    expect(beginDeed(doc, MADE)).toBeNull();
    expect(doc.getMap(DEED_MAP).size).toBe(0);
  });

  it('for a module from before deeds with the owner on its plain line', () => {
    const doc = room(false);
    expect(beginDeed(doc, OLD, ROOM_KEY)?.owner).toBe(ann.pub);
    const cats = seenBy(cat, doc, OLD);
    setOwner(cats, ben.id);
    expect(ownerKeyIn(cats, OLD)).toBe(ann.pub);
  });

  it('is there within the transaction that writes it', () => {
    const doc = room(false);
    doc.transact(() => {
      expect(deedIn(doc, MADE)).toBeNull();
      beginDeed(doc, MADE, ROOM_KEY);
      giveDeed(doc, MADE, ben.pub);
      expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
    });
    expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
  });
});

describe('a changed game that takes a room', () => {
  it('changes nothing for whoever has been there, and they put it right', () => {
    const cats = seenBy(cat, room());
    takeover(cats);
    expect(ownerKeyIn(cats, MADE)).toBe(ann.pub);
    deedToMend(cats, MADE)!();
    expect(cats.getMap('roomInfo').get('owner')).toBe(ann.id);
    expect(deedToMend(cats, MADE)).toBeNull();
    // Somebody new finds it as it was.
    expect(ownerKeyIn(seenBy(ben, cats), MADE)).toBe(ann.pub);
  });

  it('is undone by the owner’s own game even if nobody remembers the deed', () => {
    const doc = room();
    takeover(doc);
    ann.forgets();
    const anns = seenBy(ann, doc);
    expect(ownerKeyIn(anns, MADE)).toBeUndefined();
    beginDeed(anns, MADE, ROOM_KEY);
    deedToMend(anns, MADE)!();
    expect(plainOwnerKey(anns)).toBe(ann.pub);
  });

  it('can’t take an older room from whoever has been there either', () => {
    const doc = room(false);
    beginDeed(doc, OLD);
    const cats = seenBy(cat, doc, OLD);
    takeover(doc);
    const bens = seenBy(ben, doc, OLD);
    expect(beginDeed(bens, OLD)?.owner).toBe(ben.pub); // his own first line, with his id on the plain one
    sync(bens, cats);
    cat.plays();
    expect(plainOwnerKey(cats)).toBe(ben.pub);
    expect(ownerKeyIn(cats, OLD)).toBe(ann.pub);
  });

  it('spoils a line, or puts another in its place', () => {
    const doc = seenBy(cat, room());
    const lines = doc.getMap<Record<string, unknown>>(DEED_MAP);
    const [[id, line]] = [...lines.entries()];
    for (const spoilt of [{ ...line, sig: 'A'.repeat(86) }, { ...line, to: ben.pub }, 5]) {
      lines.set(id, spoilt as Record<string, unknown>);
      expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
      deedToMend(doc, MADE)!();
      expect(lines.get(id)).toEqual(line);
    }
  });

  it('puts its own key in the owner’s entry: the deed still names the owner’s', () => {
    const doc = room();
    doc.getMap('players').set(ann.id, { name: 'ann', keyB64: ben.pub });
    expect(plainOwnerKey(doc)).toBe(ben.pub);
    expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
    // No id of Ann's is left to put on the plain line. Her game brings one back.
    expect(deedToMend(doc, MADE)).toBeNull();
    doc.getMap('players').set('id-ann-2', { name: 'ann', keyB64: ann.pub });
    deedToMend(doc, MADE)!();
    expect(doc.getMap('roomInfo').get('owner')).toBe('id-ann-2');
  });

  it('puts the owner back under the id they had, though they have been here longer under another one', () => {
    const doc = room();
    doc.getMap('players').set('id-ann-0', { name: 'ann', keyB64: ann.pub, joinedAt: 0 });
    const cats = seenBy(cat, doc);
    takeover(cats);
    deedToMend(cats, MADE)!();
    expect(cats.getMap('roomInfo').get('owner')).toBe(ann.id);
  });
});

describe('a room is put right', () => {
  const minding = (doc: Y.Doc, ready = () => true) => {
    const mend = deedMender(doc, MADE, ready);
    doc.getMap('roomInfo').observe(mend);
    return mend;
  };

  it('by the owner’s game at once, and by another one some seconds later', () => {
    const doc = room();
    minding(doc);
    takeover(doc);
    vi.advanceTimersByTime(499);
    expect(plainOwnerKey(doc)).toBe(ben.pub);
    vi.advanceTimersByTime(1);
    expect(plainOwnerKey(doc)).toBe(ann.pub);

    ann.forgets();
    const other = seenBy(cat, room());
    minding(other);
    takeover(other);
    vi.advanceTimersByTime(1_999);
    expect(plainOwnerKey(other)).toBe(ben.pub);
    vi.advanceTimersByTime(4_001);
    expect(plainOwnerKey(other)).toBe(ann.pub);
  });

  it('each time later, for one who goes on at it', () => {
    const doc = room();
    minding(doc);
    let writes = 0;
    doc.getMap('roomInfo').observe(() => { writes += 1; if (plainOwnerKey(doc) === ann.pub) setOwner(doc, ben.id); });
    setOwner(doc, ben.id);
    vi.advanceTimersByTime(60 * 60_000);
    expect(writes).toBeLessThan(150); // two a round, one round a minute in the end
  });

  it('not before the room’s own data is here, nor after the player left', () => {
    let here = false;
    const doc = room();
    const mend = minding(doc, () => here);
    takeover(doc);
    vi.advanceTimersByTime(60_000);
    expect(plainOwnerKey(doc)).toBe(ben.pub);
    here = true;
    mend();
    here = false;
    vi.advanceTimersByTime(60_000);
    expect(plainOwnerKey(doc)).toBe(ben.pub);
  });

  it('by nobody but the two it was given to, where its owner gave it to both', () => {
    const doc = room();
    const other = seenBy(annsLaptop, doc);
    giveDeed(other, MADE, cat.pub);
    const cats = seenBy(cat, other);
    vi.setSystemTime(NOW + 5);
    ann.plays();
    giveDeed(doc, MADE, ben.pub);
    setOwner(doc, ben.id);
    // Ann's laptop heard of Cat's first, and so did Cat's computer.
    for (const [who, theirs, mends] of [[annsLaptop, other, false], [cat, cats, true]] as const) {
      sync(doc, theirs);
      who.plays();
      expect(plainOwnerKey(theirs)).toBe(ben.pub);
      expect(ownerKeyIn(theirs, MADE)).toBe(cat.pub);
      expect(deedToMend(theirs, MADE) !== null).toBe(mends);
    }
  });
});

describe('a hand-over', () => {
  it('is signed, and a room from before deeds gets its first line with it', () => {
    for (const [id, doc] of [[MADE, room()], [OLD, room(false)]] as const) {
      ann.plays();
      giveDeed(doc, id, ben.pub, ROOM_KEY);
      setOwner(doc, ben.id);
      expect(ownerKeyIn(seenBy(cat, doc, id), id)).toBe(ben.pub);
      expect(doc.getMap(DEED_MAP).size).toBe(2);
      // Ann's game can't take it back.
      ann.plays();
      giveDeed(doc, id, cat.pub);
      expect(ownerKeyIn(doc, id)).toBe(ben.pub);
    }
  });

  it('is none to oneself, to what is no key, or by somebody else', () => {
    const doc = room();
    for (const to of [ann.pub, '', 'somebody']) expect(giveDeed(doc, MADE, to)).toBe(false);
    ben.plays();
    expect(giveDeed(doc, MADE, ben.pub.replace(/^./, 'x'))).toBe(false);
    const offer = makeOffer({ kind: 'deed', roomId: MADE, roomName: 'Den' }, 'Ben', {});
    takeDeed(doc, MADE, offer);
    endDeedOffer(doc, MADE, offer);
    expect(doc.getMap(DEED_MAP).size).toBe(1);
  });
});

describe('what a game remembers', () => {
  const kept = (): { room: string; lines: unknown[]; from?: unknown; over: number; id: string }[] => JSON.parse(storage.get('ssf-room-deeds') ?? '[]') as never;

  it('is the deeds of two hundred rooms, and all of the player’s own', () => {
    ann.plays();
    const own = room();
    for (let i = 0; i < 230; i++) {
      const doc = new Y.Doc();
      ben.plays();
      enters(doc, ben);
      setOwner(doc, ben.id);
      const id = `module-${(0x100000 + i).toString(16)}`;
      beginDeed(doc, id);
      seenBy(ann, doc, id);
    }
    expect(kept()).toHaveLength(200);
    expect(kept().some((r) => r.room === MADE)).toBe(true);
    expect(kept().at(-1)?.room).toBe(`module-${(0x100000 + 229).toString(16)}`);
    expect(ownerKeyIn(own, MADE)).toBe(ann.pub);
  });

  it('is not all of a deed that two owners wrote full, but whose the room is', () => {
    const doc = room();
    const goesBackAndForth = (times: number): void => {
      for (let i = 0; i < times; i++) {
        const [who, to] = ownerKeyIn(doc, MADE) === ann.pub ? [ann, ben] : [ben, ann];
        who.plays();
        expect(giveDeed(doc, MADE, to.pub)).toBe(true);
      }
    };
    goesBackAndForth(20);
    seenBy(cat, doc);
    expect(kept()).toMatchObject([{ lines: { length: 21 } }]);
    expect(kept()[0].from).toBeUndefined();
    goesBackAndForth(61);
    seenBy(ben, doc);
    const offer = makeOffer({ kind: 'deed', roomId: MADE, roomName: 'Den' }, 'Ben', {});
    vi.setSystemTime(NOW + 1_000);
    const before = copyOf(doc);
    endDeedOffer(doc, MADE, offer);

    // Cat has been there. Then somebody takes the last lines out, the way to Ben and
    // the end of his offer with them, and puts in that Ann took the offer.
    const cats = seenBy(cat, doc);
    expect(JSON.stringify(kept()[0].lines).length).toBeGreaterThan(15_000);
    expect(JSON.stringify(kept()[0]).length).toBeLessThan(17_000);
    // It begins after the first line, which alone tells the room's own key.
    expect(kept()[0].from).toBeDefined();
    expect(keyByDeed(MADE, ROOM_KEY, Buffer.alloc(32, 8).toString('base64url'), cat.pub)).toBeNull();
    annsLaptop.plays();
    takeDeed(before, MADE, offer);
    expect(ownerKeyIn(before, MADE)).toBe(ann.pub);
    cat.plays();
    sync(before, cats);
    const { head, lines } = deedIn(cats, MADE)!;
    for (const id of [head, deedLineId(lines.at(-1)!)]) cats.getMap(DEED_MAP).delete(id);
    expect(ownerKeyIn(cats, MADE)).toBe(ben.pub);
    deedToMend(cats, MADE)!();
    expect(ownerKeyIn(copyOf(cats), MADE)).toBe(ben.pub);
    expect(cats.getMap(DEED_MAP).has(head)).toBe(true);
    // Or all of them.
    takeover(cats);
    setOwner(cats, ann.id);
    expect(ownerKeyIn(cats, MADE)).toBe(ben.pub);
    expect(keptDeed(MADE)).toMatchObject({ owner: ben.pub, ended: new Map([[offer.nonce, NOW + 1_000]]) });
  });

  it('is there for a room they are not in', () => {
    const doc = room();
    expect(keptDeed(MADE)?.owner).toBe(ann.pub);
    giveDeed(doc, MADE, ben.pub);
    expect(keptDeed(MADE)?.owner).toBe(ben.pub);
    expect(keptDeed(OLD)).toBeNull();
    cat.plays();
    expect(keptDeed(MADE)).toBeNull();
  });

  it('tells the room’s own key from one that somebody made up, in a room that was made with a deed', () => {
    const [MADE_UP, MADE_UP_TOO] = [8, 9].map((n) => Buffer.alloc(32, n).toString('base64url'));
    /** For who is at the game: with the room's own key in hand beside a made-up one, the other way round, with none in hand, and with neither right. */
    const ways: [key: string | undefined, other: string][] = [[ROOM_KEY, MADE_UP], [MADE_UP, ROOM_KEY], [undefined, ROOM_KEY], [MADE_UP, MADE_UP_TOO]];
    const told = (who: Player, roomId = MADE) => {
      who.plays();
      return ways.map(([key, other]) => keyByDeed(roomId, key, other, who.pub));
    };
    const doc = room();
    expect(told(ann)).toEqual([true, false, false, false]);
    // For whoever has been there, and whoever has the room by now.
    giveDeed(doc, MADE, ben.pub);
    seenBy(cat, doc);
    expect(told(cat)).toEqual([true, false, false, false]);
    // On another computer of whoever made it, which has not seen its deed, the room's id tells: it was worked out from their key and the room's.
    expect(told(annsLaptop)).toEqual([true, false, false, null]);
    // It tells nobody else, and a room from before deeds has nothing that does.
    expect(told(ben)).toEqual([null, null, null, null]);
    beginDeed(room(false), OLD, ROOM_KEY);
    expect(keptDeed(OLD)?.owner).toBe(ann.pub);
    expect(told(ann, OLD)).toEqual([null, null, null, null]);
  });

  it('finds the room\'s own key among those at hand', () => {
    const [MADE_UP, MADE_UP_TOO] = [8, 9].map((n) => Buffer.alloc(32, n).toString('base64url'));
    const found = (who: Player, keys: (string | undefined)[], roomId = MADE) => {
      who.plays();
      return provenKey(roomId, keys, who.pub);
    };
    seenBy(cat, room());
    // By the deed for whoever has been there, by the room's id on any computer of whoever made it.
    for (const who of [cat, annsLaptop]) {
      expect(found(who, [undefined, MADE_UP, ROOM_KEY, MADE_UP_TOO])).toBe(ROOM_KEY);
      expect(found(who, [MADE_UP, undefined, MADE_UP_TOO])).toBeUndefined();
    }
    // Nothing tells it to anybody else, before the player has a key of their own, or of a home, whose deed says nothing of its key.
    expect(found(ben, [ROOM_KEY])).toBeUndefined();
    expect(provenKey(MADE, [ROOM_KEY], '')).toBeUndefined();
    expect(found(ann, [ROOM_KEY], 'home-a1b2c3')).toBeUndefined();
  });

  it('holds for this session where the storage takes nothing', () => {
    const doc = room();
    const second = new Y.Doc();
    ben.plays();
    enters(second, ben);
    setOwner(second, ben.id);
    beginDeed(second, OLD);
    full = true;
    const cats = seenBy(cat, doc);
    takeover(cats);
    expect(ownerKeyIn(cats, MADE)).toBe(ann.pub);
    expect(kept()).toEqual([]);
    full = false;
    seenBy(cat, second, OLD);
    expect(kept().map((r) => r.room)).toEqual([MADE, OLD]);
  });

  it('is no reason to make a newcomer a key', async () => {
    const doc = room();
    vi.resetModules();
    storage = new Map();
    const fresh = { ...(await import('./keypair')), ...(await import('./roomDeedDoc')) };
    expect(fresh.ownerKeyIn(doc, MADE)).toBe(ann.pub);
    expect(kept()).toHaveLength(1);
    expect(fresh.hasStoredIdentity()).toBe(false);
  });

  it('is what an offer made from afar goes by, where the clock of who gave the room is ahead', () => {
    const doc = room();
    ann.plays();
    vi.setSystemTime(NOW + DAY);
    giveDeed(doc, MADE, ben.pub);
    vi.setSystemTime(NOW);
    ben.plays();
    expect(deedOfferTime(MADE, NOW)).toBe(NOW);
    seenBy(ben, doc);
    expect(deedOfferTime(MADE, NOW)).toBe(NOW + DAY + 1);
    expect(makeOffer({ kind: 'deed', roomId: MADE, roomName: 'Den' }, 'Ben', {})).toMatchObject({ issuedAt: NOW + DAY + 1, expiresAt: NOW + 8 * DAY + 1 });
    // The hand-over alone says it, and all offers may be over until a later time.
    const [{ over: _, ...lines }] = kept();
    for (const [memory, time] of [[lines, NOW + DAY], [{ ...lines, over: NOW + 2 * DAY }, NOW + 2 * DAY]] as const) {
      storage.set('ssf-room-deeds', JSON.stringify([memory]));
      expect(deedOfferTime(MADE, NOW)).toBe(time + 1);
    }
  });

  it('is one that an offer can be made and taken at, also where the room was given at the end of time', () => {
    const doc = room();
    ann.plays();
    const dated = signDeedLine({ ...nextDeedLine(deedIn(doc, MADE)!, { k: 'gave', to: ben.pub }, NOW), at: Number.MAX_SAFE_INTEGER }, signIdentity);
    doc.getMap(DEED_MAP).set(deedLineId(dated), dated);
    ben.plays();
    seenBy(ben, doc);
    const offer = makeOffer({ kind: 'deed', roomId: MADE, roomName: 'Den' }, 'Ben', {});
    cat.plays();
    takeDeed(doc, MADE, offer);
    expect(deedOwnerIn(doc, MADE)).toBe(cat.pub);
  });
});

const offerOf = (who: Player, roomId: string, to?: Player) => {
  who.plays();
  const offer = makeOffer({ kind: 'deed', roomId, roomName: 'Den' }, who.name, to ? { toPub: to.pub } : {});
  recordOfferMade(offer);
  return offer;
};
const redeem = (doc: Y.Doc, who: Player, offer: ReturnType<typeof makeOffer>, roomId: string) => {
  who.plays();
  bindOffers(doc);
  return redeemDeedOffer(offer, { currentRoomId: roomId, myPlayerId: who.id, myPub: who.pub, myName: who.name });
};

describe('offers', () => {
  it('that are taken are signed, in a room from before deeds too', () => {
    for (const [id, doc] of [[MADE, room()], [OLD, room(false)]] as const) {
      const offer = offerOf(ann, id);
      vi.setSystemTime(Date.now() + 1_000);
      expect(redeem(doc, ben, offer, id)).toEqual({ ok: true });
      for (const who of [ann, ben, cat]) expect(ownerKeyIn(seenBy(who, doc, id), id)).toBe(ben.pub);
      expect(plainOwnerKey(doc)).toBe(ben.pub);
      expect(redeem(doc, cat, offer, id)).toEqual({ ok: false, error: 'Already redeemed.' });
    }
  });

  it('taken in a room from before deeds stand, when their maker’s copy of it hears of it last', () => {
    const doc = room(false);
    const anns = copyOf(doc);
    const offer = offerOf(ann, OLD);
    vi.setSystemTime(NOW + 1_000);
    redeem(doc, ben, offer, OLD);
    // Ann is alone with her copy, and her game signs the first line.
    ann.plays();
    beginDeed(anns, OLD);
    expect(ownerKeyIn(anns, OLD)).toBe(ann.pub);
    sync(doc, anns);
    expect(ownerKeyIn(anns, OLD)).toBe(ben.pub);
    expect(deedToMend(anns, OLD)).toBeNull();
  });

  it('that their maker took back are dead, on a copy that lost the mark of it too', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    bindOffers(doc);
    vi.setSystemTime(NOW + 1_000);
    revokeOffer(offer, 'Ann');
    doc.getMap('offers').clear();
    expect(redeem(doc, ben, offer, MADE)).toEqual({ ok: false, error: 'The maker revoked this offer.' });
    // Another one of hers is not.
    const second = offerOf(ann, MADE, ben);
    vi.setSystemTime(NOW + 2_000);
    expect(redeem(doc, ben, second, MADE)).toEqual({ ok: true });
  });

  it('taken back are dead by their time alone, where a game no longer knows their numbers', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    bindOffers(doc);
    vi.setSystemTime(NOW - DAY); // Ann's clock was set back
    revokeOffer(offer, 'Ann');
    const [, over] = [...deedIn(doc, MADE)!.ended][0];
    // The end of the offer is out of the room, and out of what these two remember.
    const [first] = deedIn(doc, MADE)!.lines;
    doc.getMap('offers').clear();
    doc.getMap(DEED_MAP).forEach((_line, id) => { if (id !== deedLineId(first)) doc.getMap(DEED_MAP).delete(id); });
    for (const who of [ann, ben]) {
      who.plays();
      storage.set('ssf-room-deeds', JSON.stringify([{ room: MADE, lines: [first], over, id: ann.id }]));
    }
    vi.setSystemTime(NOW + 1_000);
    expect(redeem(doc, ben, offer, MADE)).toEqual({ ok: false, error: 'The maker revoked this offer.' });
    // The next one she makes is good.
    vi.setSystemTime(NOW - DAY);
    const second = offerOf(ann, MADE);
    vi.setSystemTime(NOW + 1_000);
    expect(redeem(doc, ben, second, MADE)).toEqual({ ok: true });
    expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
  });

  it('older than one that a game forgets are dead for it from then on', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    seenBy(ben, doc);
    const [memory] = JSON.parse(storage.get('ssf-room-deeds')!);
    const takenBack = Array.from({ length: 201 }, (_, i) => [`x${i}`, NOW + i]);
    storage.set('ssf-room-deeds', JSON.stringify([{ ...memory, takenBack }]));
    vi.setSystemTime(NOW + 1_000);
    expect(redeem(copyOf(doc), ben, offer, MADE)).toEqual({ ok: false, error: 'The maker revoked this offer.' });
    expect(keptDeed(MADE)).toMatchObject({ over: NOW, ended: { size: 200 } });
  });

  it('are dead once the room changed hands, though it came back', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    vi.setSystemTime(NOW + 1_000);
    giveDeed(doc, MADE, ben.pub);
    ben.plays();
    giveDeed(doc, MADE, ann.pub);
    expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
    expect(redeem(doc, cat, offer, MADE)).toEqual({ ok: false, error: 'The deed has changed hands since this offer was made.' });
    // Nobody has to put an end to it.
    const lines = doc.getMap(DEED_MAP).size;
    vi.setSystemTime(offer.expiresAt + 30 * DAY);
    ann.plays();
    standByOffers(MADE);
    expect([doc.getMap(DEED_MAP).size, offersMade()]).toEqual([lines, []]);
  });

  it('settled by their maker for somebody who is not there are signed by the maker', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    vi.setSystemTime(NOW + 1_000);
    expect(settleDeedInDoc(doc, offer, { playerId: ben.id, name: 'ben', keyB64: ben.pub })).toMatchObject({ ok: true });
    expect(ownerKeyIn(seenBy(cat, doc), MADE)).toBe(ben.pub);
    expect(plainOwnerKey(doc)).toBe(ben.pub);
  });

  it('that ran out are ended a month later, so that no changed game takes them after all', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    const month = offer.expiresAt + 30 * DAY;
    /** Ben's changed game says that it was in time. Whose the room is for Cat, who
     *  has been there before. */
    const late = (): string | undefined => {
      cat.forgets();
      seenBy(cat, doc);
      const copy = seenBy(ben, doc);
      vi.setSystemTime(offer.expiresAt - 1);
      takeDeed(copy, MADE, offer);
      setOwner(copy, ben.id);
      return ownerKeyIn(seenBy(cat, copy), MADE);
    };
    /** Ann comes by, with her other modules' offers on her list. */
    const comesBy = (now: number): string[] => {
      vi.setSystemTime(now);
      ann.plays();
      bindOffers(doc);
      standByOffers(MADE);
      return offersMade().map((made) => made.offer.nonce);
    };
    const other = offerOf(ann, OLD);
    const lines = doc.getMap(DEED_MAP).size;
    expect(comesBy(month - 1)).toEqual([other.nonce, offer.nonce]);
    expect(doc.getMap(DEED_MAP).size).toBe(lines);
    expect(late()).toBe(ben.pub);

    for (const now of [month, month + 1]) expect(comesBy(now)).toEqual([other.nonce]);
    expect(doc.getMap(DEED_MAP).size).toBe(lines + 1);
    expect(deedIn(doc, MADE)).toMatchObject({ owner: ann.pub, ended: new Map([[offer.nonce, month]]) });
    expect(late()).toBe(ann.pub);
  });

  it('that ran out stay on their maker’s list until then, where those of shares go with the next one made', () => {
    const shares = makeOffer({ kind: 'shares', ventureId: 'v1', ventureName: 'Ore Inc', officeRoomId: OLD, count: 2 }, 'ann', {});
    recordOfferMade(shares);
    const offer = offerOf(ann, MADE);
    expect(offersMade().map((made) => made.offer.nonce)).toEqual([offer.nonce, shares.nonce]);
    vi.setSystemTime(offer.expiresAt);
    const next = offerOf(ann, OLD);
    expect(offersMade().map((made) => made.offer.nonce)).toEqual([next.nonce, offer.nonce]);
  });

  it('stay on that list however many there are, where of those of shares the last ones do', () => {
    ann.plays();
    const share = () => makeOffer({ kind: 'shares', ventureId: 'v1', ventureName: 'Ore Inc', officeRoomId: OLD, count: 2 }, 'ann', {});
    const [shares, deeds] = [[] as string[], [] as string[]];
    for (let i = 0; i < 40; i++) {
      deeds.unshift(offerOf(ann, MADE).nonce);
      const offer = share();
      recordOfferMade(offer);
      shares.unshift(offer.nonce);
    }
    const kept = (kind: string) => offersMade().filter(({ offer }) => offer.asset.kind === kind).map(({ offer }) => offer.nonce);
    expect(kept('deed')).toEqual(deeds);
    expect(kept('shares')).toEqual(shares.slice(0, 32));
    offerOf(ann, MADE);
    expect(kept('shares')).toEqual(shares.slice(0, 32));
  });

  describe('taken by an older game, which signs nothing', () => {
    const mark = (doc: Y.Doc, byPub: string, nonce: string, status = 'redeemed') => {
      doc.getMap('offers').set(nonce, { status, byPub, byName: 'somebody', at: Date.now(), exp: NOW + 7 * DAY, kind: 'deed' });
    };
    /** What such a game writes. */
    const oldGameTakes = (doc: Y.Doc, who: Player, nonce: string) => doc.transact(() => {
      setOwner(doc, who.id);
      mark(doc, who.pub, nonce);
    });

    it('are signed by the maker’s game, once it is there', () => {
      const doc = room();
      const offer = offerOf(ann, MADE, ben);
      vi.setSystemTime(NOW + 1_000);
      oldGameTakes(doc, ben, offer.nonce);
      const cats = seenBy(cat, doc); // goes by the deed, and puts Ann back
      deedToMend(cats, MADE)!();
      expect(plainOwnerKey(cats)).toBe(ann.pub);
      sync(cats, doc);
      ann.plays();
      expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
      bindOffers(doc);
      standByOffers(MADE);
      expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
      deedToMend(doc, MADE)?.();
      expect(plainOwnerKey(doc)).toBe(ben.pub);
      const lines = doc.getMap(DEED_MAP).size;
      standByOffers(MADE);
      expect(doc.getMap(DEED_MAP).size).toBe(lines);
    });

    it('are out of the maker’s modules by it, also where the plain owner is the taker already', () => {
      const doc = room();
      const offer = offerOf(ann, MADE, ben);
      vi.setSystemTime(NOW + 1_000);
      oldGameTakes(doc, ben, offer.nonce);
      sayOfModule(ann.pub, { roomId: MADE, is: 'own', name: '', by: ownerWrite(doc) }, NOW);
      bindOffers(doc);
      standByOffers(MADE);
      expect([plainOwnerKey(doc), ownerKeyIn(doc, MADE)]).toEqual([ben.pub, ben.pub]);
      expect(sayGone(ann.pub, MADE, NOW + 1_000, ownerWrite(doc))).toBe(true);
    });

    it('are not once the offer has run out, whenever the mark says it was', () => {
      const doc = room();
      const offer = offerOf(ann, MADE, ben);
      vi.setSystemTime(NOW + 1_000);
      oldGameTakes(doc, ben, offer.nonce);
      vi.setSystemTime(offer.expiresAt);
      bindOffers(doc);
      standByOffers(MADE);
      expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
      vi.setSystemTime(offer.expiresAt - 1);
      standByOffers(MADE);
      expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
    });

    it('are not where the mark is of another player than the offer names, or of no offer of theirs', () => {
      const doc = room();
      const offer = offerOf(ann, MADE, ben);
      vi.setSystemTime(NOW + 1_000);
      bindOffers(doc);
      for (const nonce of [offer.nonce, 'made-up']) {
        oldGameTakes(doc, cat, nonce);
        standByOffers(MADE);
        expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
      }
      expect(nonceMark(offer.nonce)?.status).toBe('redeemed');
    });

    it('are not where the offer was open to anyone: whoever has it can still take it', () => {
      const doc = room();
      const offer = offerOf(ann, MADE);
      vi.setSystemTime(NOW + 1_000);
      oldGameTakes(doc, ben, offer.nonce);
      mark(doc, cat.pub, offer.nonce); // she saw its number there
      bindOffers(doc);
      standByOffers(MADE);
      expect(ownerKeyIn(doc, MADE)).toBe(ann.pub);
      expect(offerMark(offer)).toBeNull();
      expect(redeem(doc, ben, offer, MADE)).toEqual({ ok: true });
      expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
      expect(offerMark(offer)?.byPub).toBe(ben.pub);
      expect(redeem(doc, cat, offer, MADE)).toEqual({ ok: false, error: 'Already redeemed.' });
    });

    it('can be settled by their maker all the same, and stay dead where the mark says that the maker took them back', () => {
      const doc = room();
      const [offer, back] = [offerOf(ann, MADE), offerOf(ann, MADE)];
      vi.setSystemTime(NOW + 1_000);
      oldGameTakes(doc, ben, offer.nonce);
      mark(doc, ann.pub, back.nonce, 'revoked');
      bindOffers(doc);
      expect(offerMark(back)?.status).toBe('revoked');
      expect(redeem(doc, ben, back, MADE)).toEqual({ ok: false, error: 'The maker revoked this offer.' });
      const to = { playerId: ben.id, name: 'ben', keyB64: ben.pub };
      ann.plays();
      expect(settleDeedInDoc(doc, back, to)).toEqual({ ok: false, error: 'The maker revoked this offer.' });
      expect(settleDeedInDoc(doc, offer, to)).toEqual({ ok: true });
      expect(settleDeedInDoc(doc, offer, to)).toEqual({ ok: false, error: 'Already redeemed.' });
      expect(ownerKeyIn(doc, MADE)).toBe(ben.pub);
    });

    it('go by the mark alone in a room without a deed', () => {
      const doc = room(false);
      const offer = offerOf(ann, OLD);
      vi.setSystemTime(NOW + 1_000);
      mark(doc, ben.pub, offer.nonce);
      expect(redeem(doc, ben, offer, OLD)).toEqual({ ok: false, error: 'Already redeemed.' });
    });

    it('change nothing where a mark names their maker, or no key', () => {
      for (const key of [ann.pub, 'no key', '']) {
        const doc = room();
        ann.plays();
        const offer = makeOffer({ kind: 'deed', roomId: MADE, roomName: 'Den' }, 'Ann', { toPub: key });
        const open = offerOf(ann, MADE);
        recordOfferMade(offer);
        vi.setSystemTime(NOW + 1_000);
        for (const { nonce } of [offer, open]) mark(doc, key, nonce);
        bindOffers(doc);
        let writes = 0;
        doc.on('update', () => {
          if (++writes > 20) throw new Error('writes again and again');
          standByOffers(MADE); // as the game does whenever the room's owner is written
        });
        standByOffers(MADE);
        expect([writes, ownerKeyIn(doc, MADE)]).toEqual([0, ann.pub]);
      }
    });
  });
});

it('the first line of a room is the maker’s own, on the maker’s own computer', () => {
  expect(hasStoredIdentity()).toBe(true);
  expect(firstDeedLine(MADE, getIdentityPub(), ROOM_KEY)).toMatchObject({ k: 'made', to: ann.pub });
});

describe('a company’s room', () => {
  const ACME = 'c'.repeat(43);
  const ASK = 'q'.repeat(43);
  let keeper: string | null;
  let buyer: string | null;
  afterAll(() => setCompanyWord({ keeper: () => null, sold: () => null }));
  beforeEach(() => {
    [keeper, buyer] = [ann.pub, null];
    setCompanyWord({ keeper: () => keeper, sold: (co, by, { ask, to }) => (co === ACME && by.length === 43 && ask === ASK && to === buyer ? 2 : 0) });
  });

  it('is given by its owner alone, and not by them again', () => {
    const doc = room();
    ben.plays();
    expect(bringToCompany(doc, MADE, ACME)).toBe(false);
    ann.plays();
    expect([bringToCompany(doc, MADE, 'acme'), doc.getMap(DEED_MAP).size]).toEqual([false, 1]);
    expect(bringToCompany(doc, MADE, ACME)).toBe(true);
    expect(deedIn(doc, MADE)).toMatchObject({ owner: ann.pub, co: { id: ACME } });
    const lines = doc.getMap(DEED_MAP).size;
    expect(giveDeed(doc, MADE, ben.pub)).toBe(false);
    expect(bringToCompany(doc, MADE, 'd'.repeat(43))).toBe(false);
    endDeedOffer(doc, MADE, { nonce: 'n', issuedAt: 1 } as never);
    takeDeed(doc, MADE, { makerPub: ann.pub, issuedAt: NOW } as never);
    expect(doc.getMap(DEED_MAP).size).toBe(lines); // none of that is written there
  });

  it('is out of reach of an offer from before', () => {
    const doc = room();
    const offer = offerOf(ann, MADE);
    vi.setSystemTime(NOW + 1_000);
    ann.plays();
    bringToCompany(doc, MADE, ACME);
    expect(redeem(doc, ben, offer, MADE)).toEqual({ ok: false, error: 'The module belongs to a company now.' });
    expect(deedIn(doc, MADE)?.co?.id).toBe(ACME);
  });

  it('is kept by whom the book names from the moment it says so', () => {
    const doc = room();
    bringToCompany(doc, MADE, ACME);
    keeper = ben.pub;
    expect(deedIn(doc, MADE)?.owner).toBe(ann.pub); // it is not looked up with every question
    companyWordChanged();
    expect(deedIn(doc, MADE)?.owner).toBe(ben.pub);
    expect(keptDeed(MADE)?.owner).toBe(ben.pub);
    // The plain line follows.
    deedToMend(doc, MADE)!();
    expect(doc.getMap('roomInfo').get('owner')).toBe(ben.id);
  });

  it('is taken over by who bought it, and by nobody else', () => {
    const doc = room();
    expect(takeFromCompany(doc, MADE, ASK)).toBe(false); // it is no company's
    bringToCompany(doc, MADE, ACME);
    const lines = doc.getMap(DEED_MAP).size;
    ben.plays();
    expect(takeFromCompany(doc, MADE, ASK)).toBe(false);
    expect(doc.getMap(DEED_MAP).size).toBe(lines);
    buyer = ben.pub;
    companyWordChanged();
    expect(takeFromCompany(doc, MADE, 'r'.repeat(43))).toBe(false);
    expect(takeFromCompany(doc, MADE, ASK)).toBe(true);
    expect(deedIn(doc, MADE)).toMatchObject({ owner: ben.pub });
    // It stays theirs, should the book say something else later.
    buyer = null;
    companyWordChanged();
    expect(deedIn(doc, MADE)).toMatchObject({ owner: ben.pub });
    expect(giveDeed(doc, MADE, cat.pub)).toBe(true);
  });

  it('is not put right by a game that doesn’t have the book', () => {
    const doc = room();
    bringToCompany(doc, MADE, ACME);
    keeper = null;
    companyWordChanged();
    cat.plays();
    doc.getMap('roomInfo').set('owner', ben.id);
    expect(deedOwnerIn(doc, MADE)).toBeNull();
    expect(deedToMend(doc, MADE)).toBeNull();
  });
});
