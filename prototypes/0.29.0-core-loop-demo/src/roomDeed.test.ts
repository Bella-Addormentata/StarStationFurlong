/**
 * 🔏 The signed deed of a room (roomDeed.ts): whose it is by the lines that lie
 * in it, which of them hold, and what counts where they say two things.
 */
import * as ed from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { describe, expect, it, vi } from 'vitest';
import { verifyIdentityStrict } from './keypair';
import { offerSignBytes, type TransferOffer } from './offerBytes';
import {
  deedLineId, deedThen, firstDeedLine, isMadeRoomId, madeRoomId, nextDeedLine, offeredDeed, plainRoomName, readDeed, roomSalt, signDeedLine, toRemember,
  type Deed, type DeedDraft, type DeedLine, type DeedMemory,
} from './roomDeed';

const b64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

function player(name: string) {
  const seed = sha256(new TextEncoder().encode(`ssf-deed-test|${name}`));
  const pub = b64url(ed.getPublicKey(seed));
  const sign = (bytes: Uint8Array): string => b64url(ed.sign(bytes, seed));
  return { pub, sign, line: (draft: DeedDraft): DeedLine => signDeedLine(draft, sign) };
}
const ann = player('ann');
const ben = player('ben');
const cat = player('cat');
type Player = typeof ann;

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;
const ROOM_KEY = Buffer.alloc(32, 7).toString('base64url');
const MADE = madeRoomId(ann.pub, roomSalt(ROOM_KEY));
const OLD = 'module-a1b2c3';

const first = (room = MADE, who = ann): DeedLine => who.line(firstDeedLine(room, who.pub, ROOM_KEY));
const read = (lines: readonly unknown[], known: readonly DeedLine[] = [], plain?: string, room = MADE): Deed | null =>
  readDeed(room, lines, { known: { lines: [...known] }, plain });
/** The line after `lines`, as `who` writes it. */
const next = (lines: readonly DeedLine[], who: Player, line: Pick<DeedDraft, 'k' | 'to' | 'offer' | 'nonce'>, now = NOW, room = MADE): DeedLine =>
  who.line(nextDeedLine(read(lines, lines, undefined, room)!, line, now));
function offer(maker: Player, over: Partial<TransferOffer> = {}, room = MADE): TransferOffer {
  const unsigned = {
    v: 1, kind: 'transfer-offer', asset: { kind: 'deed', roomId: room, roomName: 'Den' }, makerPub: maker.pub, makerName: 'Ann',
    price: 0, issuedAt: NOW, expiresAt: NOW + 24 * HOUR, nonce: 'n1', ...over,
  } as Omit<TransferOffer, 'sig'>;
  return { ...unsigned, sig: maker.sign(offerSignBytes(unsigned)) };
}

describe('the id of a new room', () => {
  it('is worked out from the key of who makes it and the key of the room, and never changes', () => {
    // Rooms go by it for good: another way to work it out would leave them without an owner.
    expect(roomSalt(ROOM_KEY)).toBe('StbHH-MEkrPjsbnxqZDmbg');
    expect(madeRoomId('A'.repeat(43), 'salt')).toBe('module-nhlwiyr3ruxh3b5mtqejwkls3k');
    expect(isMadeRoomId(MADE)).toBe(true);
    expect(madeRoomId(ben.pub, roomSalt(ROOM_KEY))).not.toBe(MADE);
    expect(madeRoomId(ann.pub, roomSalt(b64url(new Uint8Array(32))))).not.toBe(MADE);
  });

  it('is not taken for one from before, nor the other way round', () => {
    for (const id of [OLD, 'module-abcdef', 'home-1', '', `${MADE}x`, MADE.toUpperCase()]) expect(isMadeRoomId(id)).toBe(false);
  });

  it('is too long for a name: the room goes by its beginning', () => {
    expect(plainRoomName(MADE)).toBe(MADE.slice(0, 13));
    expect(plainRoomName(OLD)).toBe(OLD);
  });
});

describe('the first line', () => {
  it('makes a new room its maker’s, and nobody else’s', () => {
    expect(first().k).toBe('made');
    expect(read([first()])).toMatchObject({ owner: ann.pub, since: 0 });
    // Ben can't sign one that fits this id, in either way.
    expect(firstDeedLine(MADE, ben.pub, ROOM_KEY).k).toBe('old');
    expect(read([first(MADE, ben), ben.line({ v: 1, k: 'made', room: MADE, to: ben.pub, salt: roomSalt(ROOM_KEY) })])).toBeNull();
    // Nor sign for Ann, or write over what she signed.
    expect(read([ben.line(firstDeedLine(MADE, ann.pub, ROOM_KEY)), { ...first(), to: ben.pub }])).toBeNull();
  });

  it('is the same one on every computer of its owner’s', () => {
    expect(first()).toEqual(first());
    expect(first()).not.toHaveProperty('at');
  });

  it('is of another kind in a room from before deeds, where only the plain line can tell which one is right', () => {
    const [anns, bens] = [first(OLD), first(OLD, ben)];
    expect(anns.k).toBe('old');
    expect(read([bens, anns], [], ann.pub, OLD)?.owner).toBe(ann.pub);
    expect(read([anns, bens], [], ben.pub, OLD)?.owner).toBe(ben.pub);
    expect(read([anns, bens], [anns], ben.pub, OLD)?.owner).toBe(ann.pub);
  });

  it('counts in its own room only', () => {
    expect(read([first()], [], undefined, madeRoomId(ann.pub, 'other'))).toBeNull();
    expect(read([first(OLD)], [], ann.pub, 'module-d4e5f6')).toBeNull();
  });
});

describe('a room that changes hands', () => {
  const gave = next([first()], ann, { k: 'gave', to: ben.pub });

  it('is whose the last of its owners gave it to', () => {
    expect(read([gave, first()])).toMatchObject({ owner: ben.pub, since: NOW });
    const on = next([first(), gave], ben, { k: 'gave', to: cat.pub }, NOW + 5);
    expect(read([on, gave, first()])).toMatchObject({ owner: cat.pub, since: NOW + 5, lines: [first(), gave, on] });
    const back = next([first(), gave, on], cat, { k: 'gave', to: ann.pub }, NOW + 9);
    expect(read([back, on, gave, first()])?.owner).toBe(ann.pub);
  });

  it('is not given by anybody else, nor by one who had it before', () => {
    const deed = read([first()])!;
    expect(read([first(), ben.line(nextDeedLine(deed, { k: 'gave', to: ben.pub }, NOW))])?.owner).toBe(ann.pub);
    // Ann gives it a second time, once it is Ben's, as if it still were hers.
    const twice = ann.line(nextDeedLine(read([first(), gave])!, { k: 'gave', to: cat.pub }, NOW + 5));
    expect(read([first(), gave, twice])?.owner).toBe(ben.pub);
  });

  it('keeps nothing that was changed after it was signed', () => {
    for (const changed of [{ ...gave, to: cat.pub }, { ...gave, at: NOW + 1 }, { ...gave, note: 'x' }, { ...gave, prev: undefined }]) {
      expect(read([first(), changed])?.owner).toBe(ann.pub);
    }
  });

  it('gives each line a time after the room came to its owner, though the clock is behind', () => {
    const late = next([first(), gave], ben, { k: 'gave', to: cat.pub }, NOW - HOUR);
    expect(late.at).toBe(NOW + 1);
    expect(read([first(), gave, late])?.owner).toBe(cat.pub);
    // One from before that, or without a time, is none of Ben's.
    for (const at of [NOW, undefined]) expect(read([first(), gave, ben.line({ ...late, sig: undefined, at } as DeedDraft)])?.owner).toBe(ben.pub);
  });

  it('can be given on, whatever time the one before dated it', () => {
    const dated = ann.line({ ...nextDeedLine(read([first()])!, { k: 'gave', to: ben.pub }, NOW), at: Number.MAX_SAFE_INTEGER });
    const lines = [first(), dated];
    expect(read(lines)?.owner).toBe(ben.pub);
    for (const [who, to] of [[ben, cat], [cat, ann]]) {
      lines.push(next(lines, who, { k: 'gave', to: to.pub }));
      expect(read(lines)?.owner).toBe(to.pub);
    }
  });
});

describe('an offer that somebody takes', () => {
  const take = (who: Player, taken: TransferOffer, now = NOW + HOUR, lines = [first()], room = MADE) =>
    next(lines, who, { k: 'took', to: who.pub, offer: taken }, now, room);

  it('makes the room theirs, by the owner’s signature on the offer and their own', () => {
    expect(read([first(), take(ben, offer(ann))])).toMatchObject({ owner: ben.pub, since: NOW + HOUR });
    expect(read([first(), take(ben, offer(ann, { toPub: ben.pub }))])?.owner).toBe(ben.pub);
  });

  it('does not where the offer is another one’s, over, for sale, or not the owner’s', () => {
    const bad = [
      take(ben, offer(ann, { toPub: cat.pub })),
      take(ben, offer(ann), NOW + 25 * HOUR),
      take(ben, offer(ann, { price: 5 })),
      take(ben, offer(cat)),
      take(ben, offer(ann, {}, OLD)),
      take(ben, { ...offer(ann, { toPub: cat.pub }), toPub: ben.pub }),
      take(ann, offer(ann)),
      ann.line({ ...take(ben, offer(ann)) }),
      next([first()], ben, { k: 'took', to: ben.pub }),
      { ...take(ben, offer(ann)), offer: 5 },
    ];
    for (const line of bad) expect(read([first(), line])?.owner).toBe(ann.pub);
  });

  it('does not where the offer is from before the room came to who made it', () => {
    // Ann made one, gave the room to Ben and got it back: the old offer is dead.
    const lines = [first()];
    lines.push(next(lines, ann, { k: 'gave', to: ben.pub }, NOW + 1));
    lines.push(next(lines, ben, { k: 'gave', to: ann.pub }, NOW + 2));
    expect(read([...lines, take(cat, offer(ann), NOW + HOUR, lines)])?.owner).toBe(ann.pub);
    expect(read([...lines, take(cat, offer(ann, { issuedAt: NOW + 3 }), NOW + HOUR, lines)])?.owner).toBe(cat.pub);
  });

  it('is signed in a room from before deeds too, before its owner has signed the first line', () => {
    const taken = offer(ann, {}, OLD);
    const took = ben.line(nextDeedLine(offeredDeed(OLD, taken), { k: 'took', to: ben.pub, offer: taken }, NOW + HOUR));
    expect(read([took], [], ben.pub, OLD)?.owner).toBe(ben.pub);
    // Ann's computer, off meanwhile, signs hers: that is the line Ben's names.
    expect(read([took, first(OLD)], [first(OLD)], ann.pub, OLD)?.owner).toBe(ben.pub);
    // What Ben's game remembers of it is his line alone.
    expect(read([], [took], undefined, OLD)?.owner).toBe(ben.pub);
    // An offer that does not hold stands for nothing.
    const late = ben.line(nextDeedLine(offeredDeed(OLD, taken), { k: 'took', to: ben.pub, offer: taken }, NOW + 25 * HOUR));
    expect(read([late], [], ann.pub, OLD)).toBeNull();
  });

  it('is refused once its owner took the offer back, and any other one is not', () => {
    const ends = next([first()], ann, { k: 'ends', to: ann.pub, nonce: 'n1' }, NOW + 1);
    const deed = read([first(), ends])!;
    expect(deed).toMatchObject({ owner: ann.pub, since: 0, ended: new Map([['n1', NOW + 1]]) });
    expect(read([first(), ends, take(ben, offer(ann))], [first(), ends])?.owner).toBe(ann.pub);
    // One that Cat took on a copy of the room without that line.
    const other = take(cat, offer(ann, { nonce: 'n2' }));
    expect(read([first(), ends, other], [first(), ends])?.owner).toBe(cat.pub);
    // Nobody but Ann can end it.
    const bens = ben.line(nextDeedLine(read([first()])!, { k: 'ends', to: ann.pub, nonce: 'n1' }, NOW + 1));
    expect(read([first(), bens, take(ben, offer(ann))], [first()])?.owner).toBe(ben.pub);
  });

  it('has a number that is not too long to remember', () => {
    for (const [nonce, holds] of [['n'.repeat(64), true], ['n'.repeat(65), false]] as const) {
      expect(read([first(), take(ben, offer(ann, { nonce }))])?.owner).toBe(holds ? ben.pub : ann.pub);
      expect(read([first(), next([first()], ann, { k: 'ends', to: ann.pub, nonce }, NOW + 1)])?.ended.has(nonce)).toBe(holds);
    }
  });

  it('taken by one and taken back by the other at a time is as each game heard of it first', () => {
    const took = take(ben, offer(ann), NOW + 5);
    const [before, after] = [NOW + 2, NOW + 8].map((at) => next([first()], ann, { k: 'ends', to: ann.pub, nonce: 'n1' }, at));
    expect(read([first(), before, took], [first(), before])?.owner).toBe(ann.pub);
    expect(read([first(), before, took], [first(), before], ben.pub)?.owner).toBe(ann.pub);
    expect(read([first(), before, took], [first(), took])?.owner).toBe(ben.pub);
    // A game that heard of neither goes by the plain line, then by which came first.
    expect(read([first(), before, took], [], ben.pub)?.owner).toBe(ben.pub);
    expect(read([first(), after, took], [], ann.pub)?.owner).toBe(ann.pub);
    expect(read([first(), before, took])?.owner).toBe(ann.pub);
    expect(read([first(), after, took])?.owner).toBe(ben.pub);
  });
});

describe('a room given to two', () => {
  const [bens, cats] = [ben, cat].map((to, i) => next([first()], ann, { k: 'gave', to: to.pub }, NOW + i));

  it('stays with the one this game heard of first, whoever got it next from them', () => {
    const on = next([first(), cats], cat, { k: 'gave', to: ann.pub }, NOW + 9);
    expect(read([first(), bens, cats, on], [first(), bens], ann.pub)?.owner).toBe(ben.pub);
    expect(read([first(), bens, cats, on], [first(), cats], ben.pub)?.owner).toBe(ann.pub);
  });

  it('is by the plain line for a game that heard of neither, then the earlier one’s', () => {
    expect(read([first(), cats, bens], [], cat.pub)?.owner).toBe(cat.pub);
    expect(read([first(), cats, bens], [], 'somebody')?.owner).toBe(ben.pub);
  });
});

describe('what a game remembers of a deed', () => {
  const lines = [first()];
  lines.push(next(lines, ann, { k: 'gave', to: ben.pub }));
  for (const nonce of ['n1', 'n2', 'n3']) lines.push(next(lines, ben, { k: 'ends', to: ben.pub, nonce }, NOW + lines.length));
  const [made, gave, , ...ends] = lines;
  const deed = read(lines)!;
  const size = (some: readonly DeedLine[]): number => some.reduce((sum, line) => sum + JSON.stringify(line).length + 1, 0);
  /** Cat takes an offer of Ben's. */
  const took = (nonce: string) => cat.line(nextDeedLine(read([made, gave])!, {
    k: 'took', to: cat.pub, offer: offer(ben, { issuedAt: NOW + 1, nonce }),
  }, NOW + 50));

  it('is all of it while there is room, then without the first ends of offers, then without the first hand-overs', () => {
    expect(deed.lines).toEqual(lines);
    const from = { owner: ann.pub, head: deedLineId(made), since: 0 };
    const takenBack = [['n1', NOW + 2], ['n2', NOW + 3], ['n3', NOW + 4]];
    for (const [kept, rest] of [
      [lines, {}],
      [[made, gave, ...ends], { takenBack: takenBack.slice(0, 1) }],
      [[made, gave], { takenBack }],
      [[gave], { from, takenBack }],
    ] as const) {
      const memory = toRemember(deed, undefined, size(kept));
      expect(memory).toEqual({ lines: kept, over: NOW, ...rest });
      if (kept !== lines) expect(toRemember(deed, undefined, size(kept) - 1)).not.toEqual(memory);
      // It says the same, with nothing in the room or all of it, and bit by bit comes to the same.
      for (const raw of [[], lines]) {
        const on = readDeed(MADE, raw, { known: memory })!;
        expect(on).toMatchObject({ owner: ben.pub, head: deed.head, since: NOW, over: NOW, ended: deed.ended });
        expect(toRemember(on, memory.from, size([gave]))).toEqual({ lines: [gave], from, over: NOW, takenBack });
      }
    }
  });

  it('says whose the room is, and which offers are dead, whatever somebody took out or put in', () => {
    const known = toRemember(deed, undefined, size([gave]));
    const after = (...raw: DeedLine[]) => readDeed(MADE, raw, { known });
    for (const nonce of ['n1', 'n2', 'n3']) expect(after(made, gave, took(nonce))?.owner).toBe(ben.pub);
    // Who had it before can't give it away again.
    expect(after(made, next([made], ann, { k: 'gave', to: cat.pub }, NOW + 60))?.owner).toBe(ben.pub);
    // What Ben took back is over with the room.
    const cats = after(took('n4'))!;
    expect(cats).toMatchObject({ owner: cat.pub, lines: [gave, took('n4')], ended: new Map() });
    expect(toRemember(cats, known.from, size(cats.lines))).toEqual({ lines: cats.lines, from: known.from, over: NOW + 50 });
    expect(toRemember(cats, known.from, size([took('n4')]))).toEqual({ lines: [took('n4')], from: { owner: ben.pub, head: deed.head, since: NOW }, over: NOW + 50 });
  });

  it('begins with the owner by whose offer the room went on, where that one signed no first line', () => {
    const by = offer(ann, {}, OLD);
    const [unsigned] = offeredDeed(OLD, by).lines;
    const bens = ben.line(nextDeedLine(offeredDeed(OLD, by), { k: 'took', to: ben.pub, offer: by }, NOW + 5));
    const old = read([bens], [], ben.pub, OLD)!;
    expect(old.lines).toEqual([unsigned, bens]);
    expect(toRemember(old, undefined, size(old.lines))).toEqual({ lines: [bens], over: NOW + 5 });
    const known = toRemember(old, undefined, size([bens]));
    expect(known).toEqual({ lines: [bens], from: { owner: ann.pub, head: deedLineId(unsigned), since: 0 }, over: NOW + 5 });
    expect(readDeed(OLD, [], { known })?.owner).toBe(ben.pub);
  });
});

describe('more offers taken back than a game remembers', () => {
  const made = first();
  const gave = next([made], ann, { k: 'gave', to: ben.pub });
  /** Ben took back an offer at each of these times. */
  const back = (times: readonly number[]): DeedLine[] => times.map((at, i) => (
    { v: 1, k: 'ends', room: MADE, to: ben.pub, prev: deedLineId(gave), at, nonce: `x${i}`, sig: 'A'.repeat(86) }
  ));
  const numbers = (some: readonly DeedLine[]) => some.map(({ nonce, at }) => [nonce, at]);
  /** What a game remembers that finds these in the room. */
  const remembers = (raw: readonly DeedLine[], known?: DeedMemory): DeedMemory =>
    toRemember(readDeed(MADE, [made, gave, ...raw], { known, verify: () => true })!, undefined, JSON.stringify([made, gave]).length);
  const backs = back(Array.from({ length: 203 }, (_, i) => NOW + 10 + i));
  const known = remembers(backs);

  it('are the last two hundred, and a time until which all are over', () => {
    expect(remembers(backs.slice(0, 200))).toEqual({ lines: [made, gave], over: NOW, takenBack: numbers(backs.slice(0, 200)) });
    expect(known).toEqual({ lines: [made, gave], over: NOW + 12, takenBack: numbers(backs.slice(3)) });
  });

  it('are the same ones whatever is left of them in the room, and in whichever order they came in', () => {
    const late: DeedLine = { ...backs[0], nonce: 'late', at: NOW + 5 };
    for (const raw of [[], backs, backs.slice(0, 3), [late]]) expect(remembers(raw, known)).toEqual(known);
    let bits: DeedMemory | undefined;
    for (const some of [backs.slice(100), backs.slice(0, 50), backs.slice(50, 100)]) bits = remembers(some, bits);
    expect(bits).toEqual(known);
    // Also where all of them have the same time.
    const atOnce = back(Array.from({ length: 203 }, () => NOW + 10));
    const once = remembers(atOnce);
    expect(once).toMatchObject({ over: NOW + 10, takenBack: { length: 200 } });
    expect(remembers(atOnce, once)).toEqual(once);
  });

  it('are over all the same, and so is any other one made until then, but none made later', () => {
    for (const [nonce, issuedAt, holds] of [['x0', NOW + 1, false], ['y', NOW + 12, false], ['y', NOW + 13, true], ['x50', NOW + 13, false]] as const) {
      const took = cat.line(nextDeedLine(read([made, gave])!, { k: 'took', to: cat.pub, offer: offer(ben, { nonce, issuedAt }) }, NOW + 300));
      const deed = readDeed(MADE, [took], { known })!;
      expect(deed.owner).toBe(holds ? cat.pub : ben.pub);
      // The next owner begins anew.
      if (holds) expect(toRemember(deed, undefined, 10_000)).toEqual({ lines: [made, gave, took], over: NOW + 300 });
    }
  });

  it('don’t keep the room from being given on, also at a time before that', () => {
    const given = next([made, gave], ben, { k: 'gave', to: cat.pub }, NOW + 5);
    for (const at of [NOW + 10, Number.MAX_SAFE_INTEGER]) {
      const over = remembers(back(Array.from({ length: 201 }, () => at)));
      expect(over.over).toBe(at);
      expect(readDeed(MADE, [given], { known: over })).toMatchObject({ owner: cat.pub, since: NOW + 5, over: NOW + 5 });
    }
  });
});

describe('what was signed once', () => {
  it('holds in every later game', () => {
    // Rooms go by these lines for good: another way to write one down, or to name
    // it, would leave them without an owner.
    const made = first();
    const gave = next([made], ann, { k: 'gave', to: ben.pub });
    const took = next([made, gave], cat, { k: 'took', to: cat.pub, offer: offer(ben, { issuedAt: NOW + 1 }) }, NOW + 2);
    const ends = next([made, gave, took], cat, { k: 'ends', to: cat.pub, nonce: 'n2' }, NOW + 3);
    expect([made, gave, took, ends, first(OLD)].map((line) => `${line.k} ${deedLineId(line)} ${line.sig}`)).toEqual([
      'made INUshCY0bVwSna5UuV9nAaal79RQpJPuv2jhbta5PC4 Bu5NcxWg6120Ul6zNwwKp1sHtCCKIdv8YVtK2rKCqkmO_RgffDEs8Tjv7u968YvUCdNFRvXb5hJGyqzOrwroBQ',
      'gave EeQsdBACXsdWTPhkndTSA_Mh-Of78cX-DaYYlpQROoo akQB0W_kPmPuxaZqRdSOjARaXi5-TiDskFj5B0LY0vMovqmNRu8eJn6lWBtdTKc9I939Exjbp3zlIFlQYQXDAg',
      'took zaEV9VBBtoTKHYIsT60toCdRvTPOj-MFBGAtn3CE6io 7N78H91G4DNHcoZjfP-3a2V296gd5WySVNTxb5sBYZ4G1XXW7J1GeYVQ0OrLljicbcNoh9kd3IcKSgaxM4fUCQ',
      'ends HN7PsPoyA_7PRBCF5LusbZN1vlu6qLiY224hmjjgl34 KLp7kFrI04Mt9kt9zLtRrM1MR_o7c_QoPXstcTwcND9q_P2kVi2JJbkXt6kSVQ7835_7JZBemKpLx5LY1QB-Dw',
      'old xORdLOJsW09qnze0lnDFK3vTZpiXCeJG1qsZ0Z6QIX4 a7S8M7dV2f-2njaa3x36YUH1_VIMs2J-tr76_iJfwiBRwQ0NgKzJcETIGfuMcccOyJL3APGH3p4RB96ceZKjAg',
    ]);
  });
});

describe('what a later game may write', () => {
  const nft = ann.line({ ...nextDeedLine(read([first()])!, { k: 'nft', to: ann.pub }, NOW), launcher: 'nft1abc' } as DeedDraft);

  it('leaves the room nobody’s that this one can tell, and stays as it is', () => {
    expect(read([first(), nft])).toMatchObject({ owner: null, lines: [first(), nft] });
    const over = ann.line(nextDeedLine({ ...read([first(), nft])!, owner: ann.pub }, { k: 'gave', to: ben.pub }, NOW + 5));
    expect(read([first(), nft, over])?.owner).toBeNull();
  });

  it('only by who has the room', () => {
    expect(read([first(), ben.line({ ...nft, sig: undefined } as unknown as DeedDraft)])?.owner).toBe(ann.pub);
  });

  it('can add to the lines this one knows', () => {
    const more = ann.line({ ...nextDeedLine(read([first()])!, { k: 'gave', to: ben.pub }, NOW), memo: { for: 'you' } } as DeedDraft);
    expect(read([first(), more])).toMatchObject({ owner: ben.pub, lines: [first(), more] });
  });
});

describe('a room somebody filled with lines', () => {
  it('reads past what is none', () => {
    const junk = [null, 5, 'x', {}, [], { ...first(), sig: 'short' }, { ...first(), to: 'me' }];
    expect(read([...junk, first()])?.owner).toBe(ann.pub);
    expect(read(junk)).toBeNull();
    // Whoever signed it: of another version, or without an end.
    const draft = firstDeedLine(MADE, ann.pub, ROOM_KEY);
    for (const signed of [{ ...draft, v: 2 }, { ...draft, more: 'x'.repeat(5_000) }]) expect(read([ann.line(signed as DeedDraft)])).toBeNull();
  });

  it('checks a line once, however many times it was signed', () => {
    // An owner's changed game can sign one line in many ways; each further one
    // must not double the work.
    let looks = 0;
    const verify = (): boolean => {
      if (++looks > 100) throw new Error('goes through the same lines again and again');
      return true;
    };
    const lines: DeedLine[] = [first()];
    let deed = readDeed(MADE, lines, { verify })!;
    for (let i = 1; i <= 12; i++) {
      const draft = nextDeedLine(deed, { k: 'gave', to: i % 2 ? ben.pub : ann.pub }, NOW + i);
      const signed = ['A', 'B', 'C', 'D'].map((c) => ({ ...draft, sig: c.repeat(86) }));
      lines.push(...signed);
      deed = { ...deed, head: deedLineId(signed[0]), since: NOW + i };
    }
    looks = 0;
    expect(readDeed(MADE, lines, { verify })).toMatchObject({ owner: ann.pub, since: NOW + 12 });
  });

  it('finds the owner’s behind any number of them, and looks at the signatures of those alone that could count', () => {
    const verify = vi.fn(verifyIdentityStrict);
    const { head } = read([first()])!;
    const gave = next([first()], ann, { k: 'gave', to: ben.pub });
    const junk = (n: number, prev: (i: number) => string | undefined): DeedLine[] => Array.from({ length: n }, (_, i) => (
      { v: 1, k: 'gave', room: MADE, to: cat.pub, prev: prev(i), at: i + 1, sig: 'A'.repeat(86) }
    ));
    const elsewhere = [...junk(3_000, (i) => `${i}`.padStart(43, 'A')), ...junk(500, () => undefined)];
    expect(readDeed(MADE, [...elsewhere, first(), gave], { verify })?.owner).toBe(ben.pub);
    expect(verify.mock.calls.length).toBe(2);
    expect(readDeed(MADE, [...junk(100, () => head), first(), gave], { verify })?.owner).toBe(ben.pub);
  });

  it('reads one that changed hands any number of times', () => {
    const lines: DeedLine[] = [first()];
    let deed: Deed = read(lines)!;
    for (let i = 1; i <= 4_000; i++) {
      const draft = nextDeedLine(deed, { k: 'gave', to: i % 2 ? ben.pub : ann.pub }, NOW + i);
      lines.push({ ...draft, sig: 'A'.repeat(86) });
      deed = { ...deed, head: deedLineId(draft), since: NOW + i };
    }
    expect(readDeed(MADE, lines, { verify: () => true })).toMatchObject({ owner: ann.pub, since: NOW + 4_000 });
  });
});

describe('who had a room at some time', () => {
  it('is who it was given to last until then, by which line, and since when', () => {
    const lines = [first()];
    lines.push(next(lines, ann, { k: 'gave', to: ben.pub }, NOW));
    lines.push(next(lines, ben, { k: 'gave', to: cat.pub }, NOW + HOUR));
    const deed = read(lines)!;
    const [a, b, c] = [ann, ben, cat].map(({ pub }, i) => ({ to: pub, head: deedLineId(lines[i]), since: i ? NOW + (i - 1) * HOUR : 0 }));
    expect([0, NOW - 1, NOW, NOW + HOUR - 1, NOW + HOUR, Infinity].map((at) => deedThen(deed, at))).toEqual([a, a, b, b, c, c]);
    // (An offer that was taken back hands on nothing.)
    lines.push(next(lines, cat, { k: 'ends', to: cat.pub, nonce: 'n1' }, NOW + 2 * HOUR));
    expect(read(lines)!.lines).toHaveLength(4);
    expect(deedThen(read(lines)!, Infinity)).toEqual(c);
  });

  it('is nobody where the deed says so, and whom it names where it says nothing more', () => {
    const none: Deed = { ...read([first()])!, lines: [], owner: null };
    expect(deedThen(none, NOW)).toBeNull();
    const kept: Deed = { ...none, owner: ben.pub, head: 'h', since: NOW };
    expect([deedThen(kept, NOW - 1), deedThen(kept, NOW)]).toEqual([null, { to: ben.pub, head: 'h', since: NOW }]);
    expect(deedThen({ ...kept, co: { id: 'acme', by: 'h' } }, NOW)?.co).toBe('acme');
  });
});

describe('a room that is given to a company', () => {
  const ACME = 'c'.repeat(43);
  const ASK = 'q'.repeat(43);
  const corp = ann.line(nextDeedLine(read([first()])!, { k: 'corp', to: ann.pub, co: ACME }, NOW));
  const mine = [first(), corp];
  const by = deedLineId(corp);
  const sold = (who: Player, lines = mine, now = NOW + 5): DeedLine => who.line(nextDeedLine({ ...read(lines, [], undefined)!, head: deedLineId(lines[lines.length - 1]), since: NOW }, { k: 'sold', to: who.pub, ask: ASK }, now));
  /** The book says that Ben keeps it, and who bought it. */
  const word = (buyer?: Player, keeper: string | null = ben.pub) => ({
    keeper: vi.fn(() => keeper),
    sold: vi.fn((_co: string, _by: string, { to }: DeedLine): number => (to === buyer?.pub ? 2 : 0)),
  });
  const readBy = (lines: readonly unknown[], book: ReturnType<typeof word> | undefined, known: DeedMemory = { lines: [] }, plain?: string): Deed | null => readDeed(MADE, lines, { known, plain, word: book });

  it('is the company’s, and kept by whom its book names', () => {
    const book = word();
    expect(readBy(mine, book)).toMatchObject({ owner: ben.pub, co: { id: ACME, by }, head: by, since: NOW, over: NOW });
    expect(book.keeper).toHaveBeenCalledWith(ACME, ann.pub);
    // Whoever doesn't have that book can't tell, and knows which one it takes.
    expect(readBy(mine, undefined)).toMatchObject({ owner: null, co: { id: ACME, by }, lacks: ACME });
  });

  it('is given by nobody but its owner, and in their own name', () => {
    expect(readBy([first(), ben.line({ ...corp, sig: undefined } as unknown as DeedDraft)], word())?.co).toBeUndefined();
    for (const wrong of [{ to: ben.pub }, { co: undefined }, { co: 'acme' }]) expect(readBy([first(), ann.line({ ...corp, ...wrong, sig: undefined } as unknown as DeedDraft)], word())).toMatchObject({ owner: ann.pub, head: deedLineId(first()) });
  });

  it('goes on by nobody’s own signature, neither that of who brought it nor of who keeps it', () => {
    const deed = { ...read([first()])!, head: by, since: NOW };
    for (const who of [ann, ben]) {
      const lines = [
        ...(['gave', 'nft'] as const).map((k) => nextDeedLine(deed, { k, to: cat.pub }, NOW + 1)),
        nextDeedLine(deed, { k: 'corp', to: who.pub, co: 'x'.repeat(43) }, NOW + 1), nextDeedLine(deed, { k: 'ends', to: who.pub, nonce: 'n1' }, NOW + 1),
        nextDeedLine(deed, { k: 'took', to: cat.pub, offer: offer(who, { issuedAt: NOW + 1 }) }, NOW + 2),
      ].map((draft) => (draft.k === 'took' ? cat : who).line(draft));
      expect(readBy([...mine, ...lines], word(cat))).toMatchObject({ owner: ben.pub, co: { id: ACME }, lines: mine });
    }
  });

  it('is theirs to whom it was sold, by their signature and the company’s book', () => {
    const book = word(cat);
    expect(readBy([...mine, sold(cat)], book)).toMatchObject({ owner: cat.pub, head: deedLineId(sold(cat)), since: NOW + 5 });
    expect(readBy([...mine, sold(cat)], book)?.co).toBeUndefined();
    expect(book.sold).toHaveBeenCalledWith(ACME, by, sold(cat));
    expect(readBy([...mine, sold(ben)], book)?.co).toBeDefined(); // it wasn't sold to Ben
    expect(readBy([...mine, ben.line({ ...sold(cat), sig: undefined } as unknown as DeedDraft)], book)?.co).toBeDefined(); // Ben signs for Cat
    expect(readBy([...mine, cat.line({ ...sold(cat), ask: 'that one', sig: undefined } as unknown as DeedDraft)], book)?.co).toBeDefined();
    // And they can do with it what they like.
    const on = cat.line(nextDeedLine(readBy([...mine, sold(cat)], book)!, { k: 'gave', to: ann.pub }, NOW + 9));
    expect(readBy([...mine, sold(cat), on], book)).toMatchObject({ owner: ann.pub });
    // One that is no company's isn't sold in that way.
    expect(readBy([first(), cat.line(nextDeedLine(read([first()])!, { k: 'sold', to: cat.pub, ask: ASK }, NOW))], book)?.owner).toBe(ann.pub);
  });

  it('is theirs who had more of a right to it, where two took it, whatever the plain line says', () => {
    const [bens, cats] = [sold(ben), sold(cat, mine, NOW + 9)];
    const both = (ben_: number, cat_: number) => ({ ...word(), sold: vi.fn((_co: string, _by: string, { to }: DeedLine) => (to === ben.pub ? ben_ : cat_)) });
    expect(readBy([...mine, bens, cats], both(1, 2), undefined, ben.pub)?.owner).toBe(cat.pub);
    expect(readBy([...mine, bens, cats], both(2, 1))?.owner).toBe(ben.pub);
    expect(readBy([...mine, bens, cats], both(2, 2))?.owner).toBe(ben.pub); // the earlier one
    expect(readBy([...mine, bens, cats], both(1, 1), undefined, cat.pub)?.owner).toBe(cat.pub);
    // But for a game that saw one of them first.
    const known = toRemember(readBy([...mine, bens], both(1, 2))!, undefined, 10_000);
    expect(readBy([...mine, bens, cats], both(1, 2), known)?.owner).toBe(ben.pub);
  });

  it('stays theirs once a game has seen that, whatever the book says later', () => {
    const lines = [...mine, sold(cat)];
    const known = toRemember(readBy(lines, word(cat))!, undefined, 10_000);
    expect(known.sold).toEqual([deedLineId(sold(cat))]);
    for (const book of [word(), undefined]) expect(readBy([], book, known)?.owner).toBe(cat.pub);
  });

  it('is nobody’s that a game can tell without the book, which it doesn’t take for sold', () => {
    const lines = [...mine, sold(cat)];
    const doubt = readBy(lines, undefined)!;
    expect(doubt).toMatchObject({ owner: null, lacks: ACME });
    const known = toRemember(doubt, undefined, 10_000);
    expect(known.sold).toBeUndefined();
    expect(readBy(lines, word(), known)).toMatchObject({ owner: ben.pub, co: { id: ACME } });
    expect(readBy(lines, word(cat), known)?.owner).toBe(cat.pub);
  });

  it('is remembered as sold by the company where there is no room for how it came to them', () => {
    const lines = [...mine, sold(cat)];
    const known = toRemember(readBy(lines, word(cat))!, undefined, JSON.stringify(sold(cat)).length + 1);
    expect(known).toMatchObject({ lines: [sold(cat)], from: { owner: ann.pub, head: by, co: { id: ACME, by } } });
    expect(readBy([], undefined, known)?.owner).toBe(cat.pub);
    // One that was sold is a player's own again.
    const on = cat.line(nextDeedLine(readBy(lines, word(cat))!, { k: 'gave', to: ann.pub }, NOW + 9));
    const after = toRemember(readBy([...lines, on], word(cat))!, undefined, JSON.stringify(on).length + 1);
    expect(after.from).toMatchObject({ owner: cat.pub });
    expect(after.from!.co).toBeUndefined();
    expect(readBy([], undefined, after)?.owner).toBe(ann.pub);
  });

  it('counts for the keeper where the plain line says so', () => {
    expect(readBy(mine, word(), { lines: [] }, ben.pub)?.owner).toBe(ben.pub);
  });
});
