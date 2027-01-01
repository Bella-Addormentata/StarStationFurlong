// market.ts: the goods' codes, what may be listed, an entry and its signature, and what every game
// makes of the entries on the board.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CARGO } from './cargo';
import {
  ENTRY_MAX, GOODS, LONGEST, MOST_LISTED, MOST_OPEN, MOST_UNITS, asEntry, asListing, costOf, endingEntry, entryBytes, entryKey, goodOf, listingEntry,
  newListingId, priceOf, readBoard, termsIn, termsProblem, type Entry, type Signed, type Terms,
} from './market';

const DAY = 24 * 60 * 60_000;
const NOW = 1_800_000_000_000;
const seller = (n: number): string => `${n}`.padEnd(43, 'k');
const listingId = (n: number): string => `${n}`.padStart(12, '0');
/** (No signature, but as good as one here: other bytes have another.) */
const sign = (bytes: Uint8Array): string => bytes.reduce((sum, byte) => Math.imul(sum ^ byte, 0x01000193) >>> 0, 0x811c9dc5).toString(36).padStart(7, '0');

const PLACE = { room: 'home-1', roomName: 'Cargo Bay', station: 'welcome-1', stationName: 'Furlong Station' };
const TERMS: Terms = { side: 'sell', good: 'iron', units: 40, price: priceOf('copper', 1, 2), least: 10, region: 'planet-sovereign', place: PLACE };
/** A listing of the `n`th seller's, signed `ago` ms before NOW and open for a week from then. */
function listed(n: number, of: { id?: number; rev?: number; ago?: number; days?: number; terms?: Partial<Terms> } = {}): Signed {
  const from = NOW - (of.ago ?? 0);
  return listingEntry({ seller: seller(n), id: listingId(of.id ?? 1), rev: of.rev ?? 1, from, until: from + (of.days ?? 7) * DAY }, `Seller ${n}`, { ...TERMS, ...of.terms }, sign);
}
const read = (entries: Signed[], now = NOW, me = seller(0)) => {
  const { listings, mine, prune } = readBoard(entries, me, now);
  return { shown: listings.map((one) => `${one.seller[0]}/${Number(one.id)}/${one.rev}`), mine: mine.map(entryKey), prune: [...prune].sort() };
};
const keys = (...entries: Entry[]): string[] => entries.map(entryKey).sort();

describe('the goods', () => {
  it('have a code each, that no other has, and are named as elsewhere', () => {
    expect(new Set(GOODS.map(({ code }) => code)).size).toBe(GOODS.length);
    expect(new Set(GOODS.map(({ kind }) => kind)).size).toBe(GOODS.length);
    for (const { kind, many } of CARGO) expect(goodOf(kind)?.name).toBe(many);
    expect(GOODS.map(({ code }) => code)).toEqual(['FE-ORE', 'SIO2', 'CU-ORE', 'ANOR', 'ICE', 'CO2-ICE', 'COTTON', 'CO-ORE', 'AU-ORE', 'WILLEM', 'BEAM', 'PLATE', 'INSUL', 'PIPE', 'E-MOTOR', 'C-BOARD', 'M-BLOCK', 'NOZZLE', 'E-BELL', 'GAS-CYL', 'VALVES', 'N-RING', 'F-PANEL', 'SQ-TUBE', 'RD-TUBE', 'F-HOSE', 'H2', 'O2', 'H2O', 'CO2']);
    expect(goodOf('plutonium')).toBeUndefined();
  });

  it('keep their codes to themselves: the node lets no company have one', () => {
    const node = readFileSync(fileURLToPath(new URL('../ssf-p2p-node/src/chia_shares/founding.rs', import.meta.url)), 'utf8');
    const kept = [.../^const NO_COMPANYS: [^=]*= \[(.*)\];$/m.exec(node)![1].matchAll(/"(\w+)"/g)].map(([, code]) => code);
    // (A company's is three to five letters.)
    expect(kept).toEqual(expect.arrayContaining(GOODS.map(({ code }) => code).filter((code) => /^[A-Z]{3,5}$/.test(code))));
  });
});

describe('what may be listed', () => {
  it('says a price in its smallest whole numbers, and what so many cost', () => {
    expect(priceOf('copper', 20, 40)).toEqual({ good: 'copper', pay: 1, for: 2 });
    expect(priceOf('copper', 3, 1)).toEqual({ good: 'copper', pay: 3, for: 1 });
    expect([10, 12, 40].map((units) => costOf(TERMS, units))).toEqual([5, 6, 20]);
    // Less than the least, half a lot, more than there is, and no number at all.
    expect([8, 11, 42, 0, -10, 10.5, NaN].map((units) => costOf(TERMS, units))).toEqual(Array(7).fill(null));
    expect(costOf({ ...TERMS, least: 40 }, 20)).toBeNull();
  });

  it('is told what is wrong with it', () => {
    expect(termsProblem(TERMS)).toBeNull();
    expect(termsProblem({ ...TERMS, side: 'want' })).toBeNull();
    const wrong: Array<[object, RegExp]> = [
      [{ side: 'give' }, /CANNOT BE LISTED/],
      [{ good: 'plutonium' }, /PICK WHAT/],
      [{ price: { good: 'plutonium', pay: 1, for: 2 } }, /PICK WHAT/],
      [{ price: priceOf('iron', 1, 2) }, /SOMETHING ELSE/],
      [{ units: 40.5 }, /WHOLE UNITS/],
      [{ units: MOST_UNITS + 1 }, /WHOLE UNITS/],
      [{ least: 0 }, /WHOLE UNITS/],
      [{ price: { good: 'copper', pay: 2, for: 4 } }, /CANNOT BE LISTED/],
      [{ units: 41 }, /LOTS OF 2/],
      [{ least: 5 }, /LOTS OF 2/],
      [{ least: 42 }, /MORE THAN ALL/],
      [{ price: priceOf('copper', MOST_UNITS, 1) }, /TOO MUCH/],
      [{ region: '' }, /PLACE/],
      [{ place: { ...PLACE, room: '' } }, /PLACE/],
      [{ place: { ...PLACE, roomName: 'x'.repeat(200) } }, /PLACE/],
      [{ place: { ...PLACE, pass: 'ssf://' } }, /PLACE/],
      [{ friends: true }, /CANNOT BE LISTED/],
    ];
    for (const [part, why] of wrong) expect(termsProblem({ ...TERMS, ...part }), JSON.stringify(part)).toMatch(why);
    expect(termsProblem(null)).not.toBeNull();
  });

  it('📮 may be sent there, or be what somebody asks a seller to send', () => {
    const whom = seller(2);
    const says = (part: object): boolean => termsProblem({ ...TERMS, ...part }) === null;
    expect([says({ sent: NOW }), says({ side: 'want', asks: whom }), says({ side: 'want', asks: whom, units: 10 })]).toEqual([true, true, true]);
    // Nobody sends what they want, or asks for what they sell; and there are no other times, and no other names.
    for (const part of [{ side: 'want', sent: NOW }, { asks: whom }]) expect(termsProblem({ ...TERMS, ...part })).toBe('THAT CANNOT BE LISTED.');
    for (const sent of [0, -1, 1.5, NaN, `${NOW}`, null]) expect(says({ sent }), String(sent)).toBe(false);
    for (const asks of ['', whom.slice(1), `${whom}0`, whom.replace('k', ' '), `${whom}\n`, 5, null]) expect(says({ side: 'want', asks }), String(asks)).toBe(false);
  });
});

describe('an entry', () => {
  it('reads back as what was listed, with its names as short lines', () => {
    const entry = listed(1, { terms: { place: { ...PLACE, roomName: `Bay\n<b>${'🦊'.repeat(100)}`, stationName: '' } } });
    expect(asEntry(entryKey(entry), entry)).toEqual(entry);
    const listing = asListing(entry)!;
    expect(listing).toMatchObject({ seller: seller(1), name: 'Seller 1', side: 'sell', good: 'iron', units: 40, least: 10, price: { good: 'copper', pay: 1, for: 2 } });
    expect(listing.place).toEqual({ ...PLACE, roomName: `Bay <b>${'🦊'.repeat(57)}`, stationName: 'a station' });
    expect(newListingId()).toMatch(/^[A-Za-z0-9_-]{12}$/);
    // How many were sold before is in it only where there were any.
    expect([listing.sold, 'sold' in entry]).toEqual([0, false]);
    expect([1, 0, -1, 1.5, '1'].map((sold) => asListing({ ...entry, sold })?.sold)).toEqual([1, 0, undefined, undefined, undefined]);
    // 📮 So are when it was sent, and whom they ask; and what it says, without whose it is, can be listed as it is.
    const [sent, asks] = [listed(1, { terms: { sent: 9 } }), listed(1, { terms: { side: 'want', asks: seller(2) } })];
    expect([listing, asListing(sent)!, asListing(asks)!].map((one) => ['sent' in one && one.sent, 'asks' in one && one.asks])).toEqual([[false, false], [9, false], [false, seller(2)]]);
    expect([termsIn(asListing(sent)!), termsIn(asListing(asks)!)]).toEqual([{ ...TERMS, sent: 9 }, { ...TERMS, side: 'want', asks: seller(2) }]);
    expect([{ ...sent, sent: -9 }, { ...asks, asks: 'me' }].map(asListing)).toEqual([null, null]);
  });

  it('is refused for anything it has to be in every version of the game', () => {
    const good = listed(1);
    const at = (change: object, key?: string) => asEntry(key ?? entryKey({ ...good, ...change } as Entry), { ...good, ...change });
    expect(at({})).not.toBeNull();
    for (const change of [
      { seller: 'short' }, { id: 'a:b' }, { rev: 0 }, { rev: 1.5 }, { from: -1 }, { until: good.from }, { until: good.from + LONGEST + 1 },
      { state: 'x'.repeat(13) }, { state: 5 }, { sig: 5 }, { sig: 'x'.repeat(101) }, { offer: 'x'.repeat(ENTRY_MAX) }, { units: Infinity },
    ]) expect(at(change), JSON.stringify(change).slice(0, 80)).toBeNull();
    expect(at({}, `${entryKey(good)}0`)).toBeNull();
    for (const raw of [null, 5, 'x', []]) expect(asEntry(entryKey(good), raw)).toBeNull();
  });

  it('is signed with all that is in it', () => {
    const entry = listed(1);
    const bytes = (change: object): string => new TextDecoder().decode(entryBytes({ ...entry, ...change }));
    expect(bytes({ sig: 'another' })).toBe(bytes({}));
    for (const change of [{ units: 41 }, { place: { ...PLACE, room: 'home-2' } }, { friends: true }, { state: 'sold' }, { v: 2 }]) expect(bytes(change)).not.toBe(bytes({}));
  });

  it('is what was signed, whatever else somebody files with it', () => {
    const entry = listed(1);
    const spoilt = { ...entry, more: undefined, place: { ...PLACE, more: undefined } };
    expect(asEntry(entryKey(entry), spoilt)).toStrictEqual(entry);
    expect(asListing(asEntry(entryKey(entry), spoilt)!)).not.toBeNull();
    // Nor does it count what the entry has only by such a trick, and nobody signed.
    const { from, until, ...rest } = entry;
    expect(asEntry(entryKey(entry), Object.assign(Object.create({ from, until }), rest))).toBeNull();
  });

  it('of a later version is passed on, and not shown', () => {
    const later = [{ ...listed(1), v: 2 }, { ...listed(1, { id: 2 }), offer: 'offer1…' }, listed(1, { id: 3, terms: { good: 'plutonium' as never } })];
    for (const entry of later) expect(asEntry(entryKey(entry), entry)).toEqual(entry);
    expect(read(later)).toEqual({ shown: [], mine: [], prune: [] });
  });
});

describe('the board', () => {
  it('shows the last revision of each listing, and clears the ones before it', () => {
    const [first, second, other] = [listed(1, { ago: 5 }), listed(1, { rev: 2, ago: 3 }), listed(2, { ago: 4 })];
    for (const entries of [[first, second, other], [other, second, first]]) {
      expect(read(entries)).toEqual({ shown: ['1/1/2', '2/1/1'], mine: [], prune: keys(first) });
    }
  });

  it('never opens again what its seller ended, whatever another computer of theirs signed', () => {
    const [first, again] = [listed(1, { ago: 9 }), listed(1, { rev: 2, ago: 1 })];
    const over = endingEntry(first, 'sold', NOW - 5, sign);
    // The same revision, and both are there: neither is filed where the other is.
    expect(entryKey(over)).not.toBe(entryKey(again));
    const later = listed(1, { rev: 9 });
    for (const entries of [[first, over, again, later], [later, again, over, first]]) {
      expect(read(entries, NOW, seller(1))).toEqual({ shown: [], mine: [entryKey(over)], prune: keys(first, again, later) });
    }
    // The note stands for longer than anything that was signed before it.
    expect(over.until).toBeGreaterThanOrEqual(first.from + LONGEST);
    expect(asEntry(entryKey(over), over)).toEqual(over);
  });

  it('lets a listing go by itself, and clears it a day after, if its clock is right', () => {
    const entry = listed(1, { days: 2 });
    const end = entry.until;
    expect(read([entry], end - 1).shown).toEqual(['1/1/1']);
    expect(read([entry], end)).toEqual({ shown: [], mine: [], prune: [] });
    // Nobody else says what time it is: the clock may be wrong.
    expect(read([entry], end + 30 * DAY).prune).toEqual([]);
    // The clocks of two others say the same.
    const fresh = (now: number, ...by: number[]): Signed[] => by.map((n) => listed(n, { ago: NOW - now }));
    expect(read([entry, ...fresh(end + DAY, 2, 3)], end + DAY).prune).toEqual([]);
    expect(read([entry, ...fresh(end + DAY + 1, 2, 3)], end + DAY + 1).prune).toEqual(keys(entry));
    // What one of them signed may come of a clock that is wrong by the same days, however much it is,
    // and what this player signed by their own says nothing.
    const again = listed(2, { id: 2, ago: NOW - end - 30 * DAY });
    expect(read([entry, again, ...fresh(end + 30 * DAY, 0, 2)], end + 30 * DAY).prune).toEqual([]);
    // Nor what others sign by a right one.
    expect(read([entry, listed(2), listed(3)], end + 30 * DAY).prune).toEqual([]);
  });

  it('does not show what is dated days ahead, and clears it if it is months, where others tell the same time', () => {
    const [ahead, far] = [listed(1, { ago: -2 * DAY }), listed(1, { id: 2, ago: -61 * DAY })];
    expect(read([ahead, far])).toEqual({ shown: [], mine: [], prune: [] });
    expect(read([ahead, far, listed(2, { ago: 1 }), listed(3, { ago: 2 })])).toEqual({ shown: ['2/1/1', '3/1/1'], mine: [], prune: keys(far) });
    expect(read([listed(1, { ago: -DAY / 2 })]).shown).toEqual(['1/1/1']);
  });

  it('clears nothing that still stands by a clock that is some days wrong, though old entries agree with it', () => {
    // Two players listed something each day of the last week, and one who is some days ahead does.
    const week = [1, 11].flatMap((n) => Array.from({ length: 8 }, (_, day) => listed(day + n, { ago: day * DAY })));
    week.push(...[2, 3, 5, 8].map((day) => listed(30, { id: day, ago: -day * DAY })));
    // On a quiet board some of what was over long ago may still be there.
    week.push(listed(40, { ago: 30 * DAY }), listed(41, { ago: 30 * DAY }));
    const old = [40, 41, 30].map(seller);
    for (const wrong of [-30, -8, -7, -5, -3, -2, 2, 3, 5, 8]) {
      const { prune } = read(week, NOW + wrong * DAY);
      expect(prune.filter((key) => !old.some((by) => key.startsWith(by))), `${wrong} days`).toEqual([]);
    }
  });

  it('has room for so many of each seller, and what ended by itself takes none of it', () => {
    const many = Array.from({ length: 31 }, (_, i) => listed(1, { id: i + 1, ago: i }));
    const { shown, prune } = read([...many].reverse());
    expect(shown).toEqual(many.slice(0, MOST_OPEN).map(({ id }) => `1/${Number(id)}/1`));
    // A few more than that are only not shown: the end of others may not have come yet.
    expect(prune).toEqual(keys(many[30]!));
    // One for a week, and 19 a day later that were over after a day, twice.
    const old = listed(1, { id: 1, ago: 3 * DAY });
    const short = [2.5, 1.2].flatMap((days, turn) => Array.from({ length: 19 }, (_, i) => listed(1, { id: 100 * (turn + 1) + i, ago: days * DAY, days: 1 })));
    expect(read([...short, old]).shown).toEqual(['1/1/1']);
  });

  it('gives everybody a place before anybody a second one, once it is full', () => {
    const flood = Array.from({ length: 300 }, (_, n) => Array.from({ length: MOST_OPEN }, (_, i) => listed(n + 100_000, { id: i + 1 }))).flat();
    const others = Array.from({ length: 50 }, (_, n) => listed(n + 10, { days: 1 }));
    const names = new Set(others.map(({ seller: by }) => by));
    const { listings, prune } = readBoard([...flood, ...others], seller(0), NOW);
    // (What is only a little too much is not shown, and not cleared: the end of others may not have come yet.)
    expect([listings.length, prune.length]).toEqual([MOST_LISTED, 3_050]);
    expect(listings.filter(({ seller: by }) => names.has(by))).toHaveLength(50);
  });

  it('gives nobody a place before others for how they date theirs', () => {
    // Somebody with 5,000 keys, who dates all of theirs almost a day ahead, and 100 others.
    const flood = Array.from({ length: 5_000 }, (_, n) => listed(n + 100_000, { ago: 1 - DAY }));
    const others = Array.from({ length: 100 }, (_, n) => listed(n + 10, { ago: n * 60_000, days: 1 + (n % 7) }));
    const names = new Set(others.map(({ seller: by }) => by));
    const { listings, prune } = readBoard([...flood, ...others], seller(0), NOW);
    expect([listings.length, prune.length]).toEqual([MOST_LISTED, 2_100]);
    // (About 39 of them.)
    expect(listings.filter(({ seller: by }) => names.has(by)).length).toBeGreaterThan(25);
  });

  it('gives no place to what is dated days ahead before what is there to see', () => {
    // One seller has 25 of those and three others, and somebody with 3,000 keys one for each.
    const early = Array.from({ length: 25 }, (_, i) => listed(1, { id: 100 + i, ago: -50 * DAY }));
    const flood = Array.from({ length: 3_000 }, (_, n) => listed(n + 100_000, { ago: -50 * DAY }));
    const now = [1, 2, 3].map((id) => listed(1, { id, ago: id }));
    const { shown, prune } = read([...early, ...flood, ...now, listed(2, { ago: 4 }), listed(3, { ago: 5 })]);
    expect(shown).toEqual(['1/1/1', '1/2/1', '1/3/1', '2/1/1', '3/1/1']);
    // 20 of the one seller's and 3,002 others, of which there is room for 3,000.
    expect(prune).toHaveLength(22);
    expect(prune.filter((key) => keys(...now).includes(key))).toEqual([]);
  });

  it('takes what is new for dated ahead only by a clock that is right', () => {
    // One seller has 20 of today, and 15 of three days ago that were over after a day.
    const today = Array.from({ length: MOST_OPEN }, (_, i) => listed(1, { id: 100 + i }));
    const over = Array.from({ length: 15 }, (_, i) => listed(1, { id: 200 + i, ago: 3 * DAY, days: 1 }));
    const { prune } = read([...today, ...over], NOW - 3 * DAY);
    expect(prune).toHaveLength(5);
    expect(prune.filter((key) => keys(...today).includes(key))).toEqual([]);
  });

  it("tells a player's own from the others', the ended ones too", () => {
    const [open, other] = [listed(1, { ago: 1 }), listed(2)];
    const over = endingEntry(listed(1, { id: 2 }), 'back', NOW, sign);
    expect(read([open, other, over], NOW, seller(1)).mine).toEqual([over, open].map(entryKey));
  });
});
