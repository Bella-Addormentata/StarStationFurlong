/**
 * 👥🔑 The list of what goes along with the player beside their modules: the
 * later word on a thing counts, a newer card by itself, and nothing that the
 * player did away with comes back.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) });

const { THINGS, addThings, hearOfThings, myComputers, myThing, myThings, readThing, sayThing, sayThingGone, thingId } = await import('./myThings');
const { MODULES } = await import('./myModules');
const { inParts } = await import('./listTravel');
const { importRecoveryKey } = await import('./keypair');
type Thing = import('./myThings').Thing;
type TransferOffer = import('./offerBytes').TransferOffer;

const ME = 'my-key';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = 20_800 * DAY;
const nodeId = (n: number): string => n.toString(16).padStart(64, 'a');
const KIM = thingId('contact', 'K'.repeat(43));
/** A card as one is: with the ways to the computer, and signed. */
const card = (issuedAt: number, n: number, name = 'Kim') => ({
  issuedAt,
  name,
  sig: 'S'.repeat(86),
  hints: { irohNodeId: nodeId(n), irohRelayUrls: ['https://euw1-1.relay.iroh.network./'], irohDirectAddrs: ['192.168.1.20:44442', '[2001:db8::1]:44442'] },
  discoverable: true,
});
const contact = (at: number, over: Partial<Thing> = {}): Thing => readThing({ thing: KIM, at, name: 'Kim', friend: true, nodes: [nodeId(1)], ...over })!;
const gone = (thing: string, at: number): Thing => ({ thing, at, gone: true });
const offer = (nonce: string, over: Partial<TransferOffer> = {}): TransferOffer => ({
  v: 1, kind: 'transfer-offer', asset: { kind: 'deed', roomId: 'module-0123456789abcdef0123456789', roomName: 'Greenhouse number five' },
  makerPub: 'M'.repeat(43), makerName: 'A name of twenty letters', toPub: 'T'.repeat(43), price: 0,
  issuedAt: NOW, expiresAt: NOW + 7 * DAY, nonce, sig: 'S'.repeat(86), ...over,
});
const offerEntry = (nonce: string, over: Partial<TransferOffer> = {}): Thing => ({ thing: thingId('offer', nonce), at: NOW, offer: offer(nonce, over) });
const shares = { kind: 'shares' as const, ventureId: 'v', ventureName: 'Foxes Ltd', officeRoomId: 'office', count: 5 };
const told = (now = NOW): string[] => myThings(ME, now).map((t) => `${t.thing.slice(0, 9)} ${t.gone ? 'gone' : t.name ?? ''} ${t.at - NOW}`);

beforeEach(() => {
  stored.clear();
  importRecoveryKey(Buffer.alloc(32, 1).toString('base64url'));
});

describe('the list on one computer', () => {
  it('keeps what is said of a thing, and what is not spoken of as it was', () => {
    expect(sayThing(ME, { thing: KIM, name: 'Kim', friend: false, nodes: [nodeId(1)], card: card(5, 1) }, NOW)).toBe(true);
    expect(sayThing(ME, { thing: KIM, name: 'Kim', friend: true }, NOW + 5)).toBe(true);
    expect(sayThing(ME, { thing: KIM, name: 'Kim', friend: true }, NOW + 9)).toBe(false);
    expect(myThing(ME, KIM, NOW)).toEqual(contact(NOW + 5, { card: card(5, 1) }));
    expect([myThing(ME, thingId('contact', 'Robin'), NOW), myThings('another-key', NOW)]).toEqual([null, []]);
  });

  it('has nothing left of what went, and begins anew with one that is back', () => {
    sayThing(ME, { thing: KIM, name: 'Kim', friend: true, nodes: [nodeId(1)], card: card(5, 1) }, NOW);
    expect(sayThingGone(ME, KIM, NOW)).toBe(true);
    expect(sayThingGone(ME, KIM, NOW + 5)).toBe(false);
    expect(myThing(ME, KIM, NOW)).toEqual(gone(KIM, NOW + 1));
    // Said in the same moment, and still after it.
    expect(sayThing(ME, { thing: KIM, name: 'Kim', friend: false }, NOW)).toBe(true);
    expect(myThing(ME, KIM, NOW)).toEqual({ thing: KIM, at: NOW + 2, name: 'Kim', friend: false });
  });

  it('takes nothing that was here before over what is said already, a thing that is gone least of all', () => {
    sayThingGone(ME, KIM, NOW);
    addThings(ME, [contact(NOW + 5), offerEntry('n')], NOW);
    expect(told()).toEqual(['contact:K gone 0', 'offer:n  0']);
  });

  it('speaks for half a year of what is gone, of an offer of shares until it runs out, and of one of a module until it is ended', () => {
    addThings(ME, [gone(KIM, NOW), offerEntry('shares', { asset: shares }), offerEntry('deed')], NOW);
    expect(told(NOW + 7 * DAY - 1)).toHaveLength(3);
    expect(told(NOW + 7 * DAY)).toEqual(['contact:K gone 0', 'offer:dee  0']);
    expect(told(NOW + 180 * DAY)).toEqual(['offer:dee  0']);
  });

  it('knows the player\'s computers by what the rooms call them', () => {
    addThings(ME, [contact(NOW), ...['a', 'b'].map((id, i) => ({ thing: thingId('computer', id), at: NOW - i }))], NOW);
    expect(myComputers(ME, NOW)).toEqual(['a', 'b']);
  });
});

describe('two computers', () => {
  /** What stands on the list once their words came together, in any order. */
  const agreed = (...words: Thing[]): Thing[] => {
    const [list, theOther] = [words, [...words].reverse()].map((order) => {
      stored.clear();
      for (const said of order) hearOfThings(ME, [said], NOW);
      return myThings(ME, NOW);
    });
    expect(JSON.stringify(list)).toBe(JSON.stringify(theOther)); // the home has it by its very letters
    for (const said of words) expect(hearOfThings(ME, [said], NOW)).toEqual([]); // or they would go on telling each other
    return list;
  };

  it('go by the later word', () => {
    const [friend, no] = [contact(NOW), contact(NOW + 5, { friend: false, name: 'Kimberly' })];
    expect(agreed(friend, no)).toEqual([no]);
    expect(agreed(friend, gone(KIM, NOW + 5))).toEqual([gone(KIM, NOW + 5)]);
    expect(agreed(gone(KIM, NOW), no)).toEqual([no]);
    // Said at the same moment: either will do, if it is the same on both.
    expect(agreed(friend, contact(NOW, { friend: false }))).toHaveLength(1);
  });

  it('go by the newer card, whichever of them was given it, with the way to them that is in it', () => {
    const [old, late] = [contact(NOW, { card: card(5, 1) }), contact(NOW + 5, { friend: false, card: card(4, 2), nodes: [nodeId(2)] })];
    expect(agreed(old, late)).toEqual([contact(NOW + 5, { friend: false, card: card(5, 1), nodes: [nodeId(1)] })]);
    // Read in a room's list of players there, which has no card.
    const noCard = readThing({ ...late, card: undefined, nodes: undefined })!;
    expect(agreed(old, noCard)).toEqual([contact(NOW + 5, { friend: false, card: card(5, 1) })]);
    // The newest one has no way to them any more.
    const { hints: _hints, ...nowhere } = card(6, 1);
    expect(agreed(old, readThing({ ...noCard, card: nowhere })!)[0].nodes).toBeUndefined();
    expect(agreed(old, gone(KIM, NOW + 5))).toEqual([gone(KIM, NOW + 5)]);
  });

  it('keep the whole of a card where the DHT had only when it was made', () => {
    const whole = contact(NOW, { card: card(5, 1) });
    const [onDht] = THINGS.forDht([whole], NOW);
    expect(onDht).toEqual({ ...whole, card: { issuedAt: 5, name: 'Kim' } });
    expect(agreed(whole, onDht)).toEqual([whole]);
    expect(hearOfThings(ME, [whole, onDht], NOW)).toEqual([]);
    expect(agreed(whole, { ...onDht, at: NOW + 5, name: 'Kimberly' })).toEqual([{ ...whole, at: NOW + 5, name: 'Kimberly' }]);
    // A card pasted here that is older than the one another computer was given.
    expect(sayThing(ME, { thing: KIM, name: 'Kim', friend: true, nodes: [nodeId(2)], card: card(4, 2) }, NOW + 9)).toBe(true);
    expect(myThing(ME, KIM, NOW)).toEqual({ ...whole, at: NOW + 9 });
  });

  it('come to the same list in any order, whatever each heard and missed', () => {
    let seed = 7;
    const random = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    const word = (): Thing => {
      const [thing, at] = [thingId((['contact', 'room', 'offer'] as const)[random(3)], `${random(2)}`), NOW + random(5)];
      if (random(4) === 0) return gone(thing, at);
      const n = random(4);
      const name = n > 0 && random(2) === 0 ? {} : { name: `n${random(3)}` }; // or as their card says
      const whole = readThing({ thing, at, ...name, friend: random(2) === 0, ...(n > 0 ? { nodes: [nodeId(n)], card: card(n, n, `n${n}`) } : {}) })!;
      return random(3) === 0 ? THINGS.forDht([whole], NOW)[0] : whole;
    };
    for (let round = 0; round < 300; round++) {
      const kept = ['', '', ''];
      const on = <T,>(i: number, does: () => T): T => {
        stored.set('ssf-my-things', kept[i]);
        const result = does();
        kept[i] = stored.get('ssf-my-things')!;
        return result;
      };
      for (let i = 0; i < 9; i++) on(random(3), () => hearOfThings(ME, Array.from({ length: random(3) }, word), NOW));
      // Each hears of the others' lists until that is no news to any of them.
      let news = 0;
      let rounds = 0;
      do {
        news = 0;
        for (const [from, to] of [[0, 1], [1, 2], [2, 0], [0, 2], [2, 1], [1, 0]]) {
          const list = on(from, () => myThings(ME, NOW));
          news += on(to, () => hearOfThings(ME, list, NOW)).length;
        }
      } while (news > 0 && ++rounds < 5);
      expect(rounds).toBeLessThan(5);
      expect(new Set([0, 1, 2].map((i) => on(i, () => JSON.stringify(myThings(ME, NOW))))).size).toBe(1);
    }
  });
});

describe('a list of a newer game', () => {
  it('keeps what this game does not know of it, through all this one says of it', () => {
    const newer = { thing: KIM, at: NOW, name: 'Kim', friend: true, card: { ...card(5, 1), photo: 'fox' }, since: 'the fair' };
    hearOfThings(ME, [newer as Thing, { thing: 'recipe:soup', at: NOW, salt: 2 } as Thing], NOW);
    sayThing(ME, { thing: KIM, name: 'Kim', friend: false }, NOW + 5);
    expect(myThings(ME, NOW)).toEqual([{ ...newer, at: NOW + 5, friend: false }, { thing: 'recipe:soup', at: NOW, salt: 2 }]);
  });

  it('loses only what is not as it should be', () => {
    for (const none of [null, 7, 'x', {}, { thing: '', at: NOW }, { thing: KIM }, { thing: KIM, at: 1.5 }, { thing: 4, at: NOW }]) expect(readThing(none)).toBeNull();
    const odd = { thing: KIM, at: NOW, gone: 'yes', name: 4, friend: 1, nodes: [nodeId(1), 7, ...Array(5).fill('n')], card: 'x', key: 7, offer: {} };
    expect(readThing(odd)).toEqual({ thing: KIM, at: NOW, nodes: [nodeId(1), 'n', 'n', 'n'] });
  });
});

describe('the list on its way', () => {
  it('lies apart from that of the modules, on the DHT and in the home', () => {
    for (const of of [(l: typeof THINGS | typeof MODULES) => l.homeMap, (l: typeof THINGS | typeof MODULES) => l.notes.tag('player'), (l: typeof THINGS | typeof MODULES) => l.notes.dhtKey('dht:1')]) {
      expect(of(THINGS)).not.toBe(of(MODULES));
    }
  });

  it('has room in one item for a computer, a contact and an offer, and for the player\'s computers first in a long one', () => {
    const computers = [1, 2].map((n) => ({ thing: thingId('computer', `00000000-0000-4000-8000-00000000000${n}`), at: 0 }));
    const some = [contact(NOW, { card: card(5, 1) }), offerEntry('0123456789abcdef0123456789abcdef')];
    expect(inParts(THINGS, THINGS.forDht([...some, computers[0]], NOW)).others).toEqual([]);
    const contacts = Array.from({ length: 200 }, (_, i) => contact(NOW - i, { thing: thingId('contact', `${i}`.padStart(43, 'K')), nodes: [nodeId(i)] }));
    const { first, others } = inParts(THINGS, THINGS.forDht([...contacts, ...computers], NOW));
    expect((JSON.parse(first) as { m: Thing[] }).m.slice(0, 2)).toEqual(computers);
    expect(others).toHaveLength(15);
  });

  it('tells the DHT of what is gone for a month', () => {
    const things = [gone(KIM, NOW), contact(NOW - 90 * DAY, { thing: 'contact:a' })];
    expect(THINGS.forDht(things, NOW + 30 * DAY - 1)).toHaveLength(2);
    expect(THINGS.forDht(things, NOW + 30 * DAY)).toEqual([things[1]]);
  });
});
