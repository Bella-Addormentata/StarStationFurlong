// crtMarketShares.ts: what the MARKET app says of shares of companies, and what a player can press there. Each player has
// a game, a node and a wallet of their own, on a pretended chain. (How it looks is tried in a browser.)

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Company } from './companyBook';
import { markBytes } from './companyOnChia';
import { Member, allMeet, readCode, toChia } from './companyTestKit';
import type { CrtMarketApp } from './crtMarketApp';
import { splashFacts, splashWords, toldWords } from './crtMarketOutside';
import {
  companyFacts, dealSays, draftWords, eachWords, howToBuy, newSharesDraft, officeWords, partsWords, saleWords, sharesDots, stateWords, stockWords, titleWords,
} from './crtMarketShares';
import { sharesIn, type ForSale, type ShareTerms } from './marketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { FakeElement, Reader, beginPages } from './pageTestKit';
import type { Deal, Stock } from './sharesHere';
import { SharesChain, homeOf, type Splash } from './sharesTestKit';

const [MINUTE, DAY, COIN] = [60_000, 24 * 60 * 60_000, 1e12];
const NOW = 1_800_000_000_000;
const deal = (over: Partial<Deal> = {}): Deal => ({
  k: 'buys', at: NOW, word: 'open', co: 'C', company: 'Acme', code: 'ACME', asset: 'ac', net: 'testnet11', shares: 5, price: COIN / 10, text: 'offer1q', until: NOW + 3 * DAY, ...over,
});

describe('what is said of shares', () => {
  it('is how many, what for, and what each comes to, as one can read it', () => {
    expect([[5, COIN / 10], [1, COIN / 50], [3, COIN / 10], [7, 1e9]].map(([shares, price]) => [saleWords({ shares, price }), eachWords({ shares, price })])).toEqual([
      ['5 SHARES FOR 0.1 TXCH', '0.02 TXCH EACH'], ['1 SHARE FOR 0.02 TXCH', '0.02 TXCH EACH'], ['3 SHARES FOR 0.1 TXCH', '0.033333 TXCH EACH'], ['7 SHARES FOR 0.001 TXCH', '0.000143 TXCH EACH'],
    ]);
    expect([titleWords({ company: 'Fox Freight', code: 'FOXF' }), titleWords({ company: 'no idea', code: '' })]).toEqual(['FOX FREIGHT · FOXF', 'NO IDEA']);
  });

  it('is whether somebody can take a part of them, for as long as that is so', () => {
    expect([partsWords({ left: 20 }), partsWords({ left: 20, least: 4 }), partsWords({ left: 8, least: 4 }), partsWords({ left: 7, least: 4 }), partsWords({ left: 2, least: 1 })]).toEqual([
      'ONLY ALL AT ONCE', 'ALSO IN PARTS, FROM 4 SHARES ON', 'ALSO IN PARTS, FROM 4 SHARES ON', 'ONLY ALL AT ONCE', 'ALSO IN PARTS, FROM 1 SHARE ON',
    ]);
  });

  it('is where the company is: its own modules first, each once, and none that are gone', () => {
    const of = (owns: [string, boolean?][], lent: [string, boolean][]): string => officeWords({
      owns: owns.map(([name, gone]) => ({ room: `room-${name}`, name, gone })), lent: lent.map(([name, on]) => ({ room: `room-${name}`, name, on })),
    } as unknown as Company);
    expect([of([], []), of([['Den']], [['Attic', true]]), of([['Den', true]], [['Den', false]]), of([['Den']], [['Den', true]]), of([['A'], ['B'], ['C'], ['D'], ['E']], [])]).toEqual(['NONE', 'DEN, ATTIC', 'NONE', 'DEN', 'A, B, C AND 2 MORE']);
  });

  it('is who has the most of them, who manages it, and whether it was first with its short name', () => {
    const company = (over: object = {}): Company => ({
      id: 'C', name: 'Acme', founder: 'ann', names: new Map([['ann', 'Ann'], ['ben', 'Ben']]), chia: { code: 'ACME', isFirst: true, at: NOW, asset: 'ac' }, owns: [], lent: [],
      managers: [{ who: 'ann', from: NOW - 5 }, { who: 'ben', from: NOW + 5 }], shares: new Map([['ann', 60], ['ben', 40]]), ...over,
    }) as unknown as Company;
    const facts = (of: Company): Record<string, string> => Object.fromEntries(companyFacts(of, NOW));
    expect(facts(company())).toMatchObject({ 'SHORT NAME': 'ACME', MODULES: 'NONE', 'MOST SHARES': 'ANN, 60 OF 100', MANAGERS: 'ANN' });
    expect(facts(company()).FOUNDER).toMatch(/^ANN · KEY /);
    expect(facts(company({ chia: { code: 'ACME', isFirst: false, at: NOW, asset: 'ac' }, managers: [], shares: new Map() }))).toMatchObject({ 'SHORT NAME': 'ACME, BUT NOT THE FIRST ACME', 'MOST SHARES': 'NOBODY SAYS WHO HAS THEM', MANAGERS: 'NONE' });
  });

  it('is what became of those that the player sells, or bought', () => {
    const said = (over: Partial<Deal>, now = NOW): [string, string] => [stateWords(deal(over), now), dealSays(deal(over), now)];
    const sold = (over: Partial<Deal>, now = NOW): [string, string] => said({ k: 'sells', ...over }, now);
    expect(sold({})).toEqual(['OPEN', '3 DAYS LEFT']);
    expect(sold({ word: 'landing' })).toEqual(['ON ITS WAY', 'SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.']);
    expect(sold({ moving: true, back: true })).toEqual(['ON ITS WAY', 'YOU TAKE THEM BACK. UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY THEM.']);
    expect(sold({ moving: true, back: true, unheard: true })[1]).toMatch(/^YOUR NODE GAVE NO ANSWER\. IT MAY HAVE TAKEN THEM BACK /);
    expect(sold({ word: 'back', moving: true, back: true })).toEqual(['ON ITS WAY', 'YOU TAKE THEM BACK. THAT TAKES SOME MINUTES.']);
    expect(sold({ back: true })).toEqual(['OPEN', 'TAKING THEM BACK CAME TO NOTHING. TRY IT AGAIN.']);
    for (const over of [{}, { back: true as const }]) expect(sold(over, NOW + 3 * DAY)).toEqual(['ENDED', 'THEIR TIME IS UP. IN SOME MINUTES YOUR NODE KNOWS WHETHER SOMEBODY PAID AT THE LAST MOMENT.']);
    expect(sold({ word: 'paid' })).toEqual(['SOLD', 'THE TEST COINS ARE IN YOUR WALLET.']);
    expect([sold({ word: 'back' }), sold({ word: 'ended' })].map(([state]) => state)).toEqual(['TAKEN BACK', 'ENDED']);
    expect(said({})).toEqual(['ON ITS WAY', 'YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.']);
    expect(said({ word: 'landing', got: true })).toEqual(said({}));
    expect(said({ word: 'landing' })).toEqual(['TOO LATE?', 'SOMEBODY ELSE SEEMS TO HAVE BEEN FIRST. THEN YOU PAID NOTHING. IN SOME MINUTES THAT IS CERTAIN.']);
    expect(said({ word: 'back', moving: true })).toEqual(['TOO LATE?', 'THE SELLER SEEMS TO HAVE TAKEN THEM BACK. THEN YOU PAID NOTHING. IN SOME MINUTES THAT IS CERTAIN.']);
    expect(said({ unheard: true })[1]).toMatch(/^YOUR NODE GAVE NO ANSWER\. IT MAY HAVE BOUGHT THEM /);
    expect(said({ word: 'paid', got: true })).toEqual(['YOURS', 'THEY ARE IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT THEY ARE YOURS.']);
    expect(said({ word: 'paid', got: true, shares: 1 })[1]).toBe('IT IS IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT IT IS YOURS.');
    expect([said({ word: 'paid' }), said({ word: 'back' }), said({ word: 'ended' }), said({ asOf: NOW + 40 * MINUTE })]).toEqual([
      'SOMEBODY ELSE WAS FIRST.', 'THE SELLER TOOK THEM BACK.', 'THEIR TIME WAS UP.', 'IT DID NOT GET THROUGH.',
    ].map((why) => ['NOT YOURS', `${why} YOU PAID NOTHING.`]));
  });

  it('is how many of them are sold, where they go in parts, and what became of the rest', () => {
    const sold = (over: Partial<Deal>, now = NOW): [string, string] => {
      const one = deal({ k: 'sells', shares: 20, least: 4, left: 8, apart: 'ab', ...over });
      return [stateWords(one, now), dealSays(one, now)];
    };
    expect(sold({ left: 20, apart: undefined })).toEqual(['OPEN', '3 DAYS LEFT']);
    expect(sold({})).toEqual(['PARTLY SOLD', 'SOLD: 12 OF 20. THE REST HAS NO VOTE UNTIL IT IS SOLD, OR YOU TAKE IT BACK. 3 DAYS LEFT']);
    expect(sold({ left: 15.7 })[1]).toMatch(/^SOLD: 4\.3 OF 20\. /); // (another program can buy parts of a share)
    expect(sold({ moving: true, back: true })).toEqual(['ON ITS WAY', 'YOU TAKE THE REST BACK. UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY SOME OF THEM.']);
    expect(sold({ moving: true, back: true, unheard: true })[1]).toMatch(/^YOUR NODE GAVE NO ANSWER\. IT MAY HAVE TAKEN THE REST BACK /);
    expect(sold({ back: true })).toEqual(['PARTLY SOLD', 'SOLD: 12 OF 20. TAKING THE REST BACK CAME TO NOTHING. TRY IT AGAIN.']);
    expect(sold({ word: 'back', back: true })).toEqual(['TAKEN BACK', 'SOLD: 12 OF 20. THE REST IS IN YOUR WALLET, AND NOT FOR SALE ANY MORE.']);
    expect(sold({ left: 0, apart: undefined, word: 'landing' })).toEqual(['ON ITS WAY', 'SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.']);
    expect(sold({ left: 0, apart: undefined, word: 'paid' })).toEqual(['SOLD', 'THE TEST COINS ARE IN YOUR WALLET.']);
    // Their time is up: first nobody knows whether somebody was faster, and then what is left waits for its seller.
    expect(sold({}, NOW + 3 * DAY)).toEqual(['ENDED', 'THEIR TIME IS UP. IN SOME MINUTES YOUR NODE KNOWS WHETHER SOMEBODY PAID AT THE LAST MOMENT.']);
    expect(sold({ word: 'ended' }, NOW + 9 * DAY)).toEqual(['TIME IS UP', 'SOLD: 12 OF 20. TAKE THE REST BACK: UNTIL THEN IT HAS NO VOTE.']);
    expect(sold({ word: 'ended', back: true })).toEqual(['TIME IS UP', 'SOLD: 12 OF 20. TAKING THE REST BACK CAME TO NOTHING. TRY IT AGAIN.']);
    expect(sold({ word: 'ended', back: true, moving: true })).toEqual(['ON ITS WAY', 'YOU TAKE THE REST BACK. THAT TAKES SOME MINUTES.']);
    expect(sold({ word: 'ended', left: 20, apart: undefined })).toEqual(['ENDED', 'THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE.']);
  });

  it('is whether the player\'s Splash program is there, and what comes of what they show outside', () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const [runs, node] = [{ runs: true, heard: 0 }, 'YOUR SPLASH PROGRAM RUNS'];
    const facts = (is: Parameters<typeof splashFacts>[0], mine = 0): Record<string, string> => Object.fromEntries(splashFacts(is, mine, NOW));
    const how = [undefined, null, { runs: false, heard: 0 }, runs, { ...runs, peers: 0 }, { ...runs, peers: 1 }, { ...runs, peers: 12 }];
    expect(how.map((is) => [splashWords(is), facts(is).SPLASH, facts(is)['LINKED WITH']])).toEqual([
      ['LOOKING FOR YOUR SPLASH PROGRAM...', 'LOOKING...', undefined],
      ['YOUR NODE DOES NOT ANSWER JUST NOW.', 'YOUR NODE DOES NOT ANSWER', undefined],
      ['NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER. UNTIL ONE DOES, NOBODY OUTSIDE HEARS OF THEM.', 'NOTHING ANSWERS AT PORT 4000', undefined],
      [`${node}.`, 'RUNS', 'IT DOES NOT SAY'],
      [`${node}, BUT IT IS LINKED WITH NOBODY YET.`, 'RUNS', 'NOBODY YET'],
      [`${node}, LINKED WITH ONE OTHER.`, 'RUNS', '1 OTHER'],
      [`${node}, LINKED WITH 12 OTHERS.`, 'RUNS', '12 OTHERS'],
    ]);
    expect([facts(runs).HEARD, facts({ ...runs, heard: 1, last: NOW }).HEARD, facts({ ...runs, heard: 1_234, last: NOW - 5 * MINUTE }).HEARD]).toEqual([
      'NOTHING YET', '1 OFFER OF ANY KIND, THE LAST ONE JUST NOW', '1,234 OFFERS OF ANY KIND, THE LAST ONE 5 MIN AGO',
    ]);
    expect([0, 1, 2].map((mine) => facts(runs, mine)['YOURS THERE'])).toEqual(['NONE. YOU SAY WHICH UNDER SELL, OR MINE', '1 SALE', '2 SALES']);
    expect([{ times: 0 }, { times: 2, at: NOW - 5 * MINUTE }, { times: 0, why: 'nosplash' as const }, { times: 1, at: NOW, why: 'alone' as const }, { times: 1, at: NOW, why: 'refused' as const, words: 'it says no' }].map((told) => toldWords(told, NOW))).toEqual([
      'SHOWN OUTSIDE THE GAME. IT GOES TO YOUR SPLASH PROGRAM IN A MOMENT.', 'SHOWN OUTSIDE THE GAME. YOUR SPLASH PROGRAM GOT IT 5 MIN AGO.',
      'NOBODY OUTSIDE HEARS OF IT NOW: NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER.', 'NOBODY OUTSIDE HEARS OF IT NOW: YOUR SPLASH PROGRAM IS LINKED WITH NOBODY YET.', 'NOBODY OUTSIDE HEARS OF IT: IT SAYS NO.',
    ]);
    vi.unstubAllGlobals();
  });

  it('is that there are more to buy, after somebody bought some of a lot', () => {
    const lot = { co: 'C', asset: 'ac', who: 'ann', shares: 20, left: 8, least: 4 } as ForSale;
    const some = (over: Partial<Deal>): string => howToBuy(lot, true, deal({ least: 4, ...over }), NOW, over.got ? 5 : 0);
    const NEXT = 'WHOSE SHARES THESE ARE IS IN THE BOOK OF THE COMPANY. LOOK THAT UP FIRST.'; // (which this game lacks)
    // As long as nobody knows whether they have these, they can have no others.
    expect([some({}), some({ moving: true })]).toEqual(Array(2).fill('YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.'));
    expect([some({ word: 'landing', got: true }), some({ word: 'landing' }), some({ word: 'paid', got: true }), some({ word: 'paid' })]).toEqual([NEXT, NEXT, NEXT, NEXT]);
    // …and where nothing is left, it is about theirs.
    expect(howToBuy(lot, false, deal({ least: 4, word: 'paid', got: true }), NOW, 5)).toMatch(/^THEY ARE IN YOUR WALLET\./);
    expect(howToBuy(lot, false, deal({ least: 4, word: 'landing' }), NOW)).toMatch(/^SOMEBODY ELSE SEEMS TO HAVE BEEN FIRST\./);
    expect(howToBuy(lot, false, deal({ least: 4, word: 'paid' }), NOW)).toBe('YOU DID NOT GET THEM. SOMEBODY ELSE WAS FIRST. YOU PAID NOTHING.');
    // Those that go only at once, nobody buys twice.
    expect(howToBuy({ ...lot, least: undefined }, true, deal({ word: 'landing', got: true }), NOW)).toMatch(/^YOU PAID, AND THEY ARE ON THEIR WAY/);
  });

  it('is what stands in the way, or that one can have them', () => {
    expect(howToBuy(undefined, false, undefined)).toBe('SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP.');
    expect(howToBuy(undefined, false, deal({ word: 'paid' }))).toBe('YOU DID NOT GET THEM. SOMEBODY ELSE WAS FIRST. YOU PAID NOTHING.');
    expect(howToBuy(undefined, false, deal({ word: 'paid', got: true }))).toMatch(/^THEY ARE IN YOUR WALLET\./);
    expect(howToBuy(undefined, true, deal({ k: 'sells' }), NOW)).toBe('THESE ARE YOURS. YOU CAN TAKE THEM BACK UNDER MINE.');
    expect([deal({ k: 'sells', word: 'paid' }), deal({ k: 'sells', word: 'back' })].map((one) => howToBuy(undefined, false, one, NOW))).toEqual(['SOLD. THE TEST COINS ARE IN YOUR WALLET.', 'TAKEN BACK. THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE.']);
  });
});

describe('what a player fills in to sell some', () => {
  const stock = (units = 60_000, free = units): Stock => ({ company: { id: 'C', name: 'Acme', chia: { code: 'ACME' } } as unknown as Company, units, free });
  const said = (over: object, of = stock()): string => draftWords({ ...newSharesDraft(), co: 'C', shares: '5', each: '0.02', ...over }, [of]).say;

  it('is said in words, or what is still wrong with it', () => {
    expect(draftWords({ ...newSharesDraft(), co: 'C', shares: ' 5 ', each: ' .02 ' }, [stock()])).toEqual({ say: '5 SHARES FOR 0.1 TXCH, WHICH IS 0.02 TXCH EACH.', isFine: true });
    expect([said({ co: '' }), said({ co: 'D' })]).toEqual(Array(2).fill('PICK THE COMPANY.'));
    for (const shares of ['', '0', '-1', '1.5', 'x', '1000', '1e2']) expect([shares, said({ shares })]).toEqual([shares, 'SAY HOW MANY, IN WHOLE SHARES.']);
    expect([said({ shares: '60' }), said({ shares: '61' }), said({ shares: '6' }, stock(60_000, 5_500))]).toEqual(['60 SHARES FOR 1.2 TXCH, WHICH IS 0.02 TXCH EACH.', 'YOU CAN SELL 60 SHARES AT MOST NOW.', 'YOU CAN SELL 5 SHARES AT MOST NOW.']);
    for (const each of ['', '0', '0.0', '-1', 'x', '1,5', '1e3', '0.0000000000001', '.']) expect([each, said({ each })]).toEqual([each, 'SAY WHAT YOU ASK FOR EACH, LIKE 0.02.']);
  });

  it('is also how many a buyer takes at least, if they can take a part', () => {
    const parts = (over: object): string => said({ shares: '20', inParts: true, ...over });
    expect([parts({}), parts({ least: ' 4 ' }), parts({ least: '10' }), parts({ shares: '2' })]).toEqual([
      '20 SHARES FOR 0.4 TXCH, WHICH IS 0.02 TXCH EACH. ALSO IN PARTS, FROM 1 SHARE ON.', '20 SHARES FOR 0.4 TXCH, WHICH IS 0.02 TXCH EACH. ALSO IN PARTS, FROM 4 SHARES ON.',
      '20 SHARES FOR 0.4 TXCH, WHICH IS 0.02 TXCH EACH. ALSO IN PARTS, FROM 10 SHARES ON.', '2 SHARES FOR 0.04 TXCH, WHICH IS 0.02 TXCH EACH. ALSO IN PARTS, FROM 1 SHARE ON.',
    ]);
    for (const least of ['0', '-1', '1.5', 'x']) expect([least, parts({ least })]).toEqual([least, 'SAY HOW MANY A BUYER HAS TO TAKE AT LEAST, IN WHOLE SHARES.']);
    expect([parts({ least: '11' }), parts({ shares: '5', least: '3' }), parts({ shares: '1' })]).toEqual(['THEY GO IN PARTS ONLY IF A BUYER CAN TAKE 10 OR FEWER.', 'THEY GO IN PARTS ONLY IF A BUYER CAN TAKE 2 OR FEWER.', 'A SINGLE SHARE GOES ONLY AT ONCE.']);
    // (It counts only where they go in parts.)
    expect(said({ least: 'x' })).toBe('5 SHARES FOR 0.1 TXCH, WHICH IS 0.02 TXCH EACH.');
  });

  it('is out of what is in their wallet, less what is for sale already', () => {
    expect([stock(), stock(60_000, 55_000), stock(1_999, 1_999), stock(60_000, 0)].map(stockWords)).toEqual(['60 ACME', '55 OF 60 ACME', '1 ACME', '0 OF 60 ACME']);
  });
});

it('shows each past sale by itself, in test coins for each share', () => {
  const sale = { height: 7, at: NOW, units: 5_000, price: COIN / 10 };
  const dots = sharesDots([sale, sale, { ...sale, units: 1_000 }]);
  expect(dots.map(({ units, cost, each, at }) => [units, cost, each, at])).toEqual([[5, 0.1, 0.02, NOW], [5, 0.1, 0.02, NOW], [1, 0.1, 0.1, NOW]]);
  expect(new Set(dots.map(({ key }) => key)).size).toBe(3);
  // (Their names stay the same as others come before them.)
  expect(sharesDots([{ ...sale, height: 8 }, sale, sale]).slice(1).map(({ key }) => key)).toEqual(dots.slice(0, 2).map(({ key }) => key));
});

// ── At their desks ───────────────────────────────────────────────────────────

let chain: SharesChain;
let co: string;
let [ann, ben]: Trader[] = [];
let all: Trader[] = [];
beforeAll(readCode, 60_000);

/** A player with the MARKET app open. */
class Trader extends Reader {
  app!: CrtMarketApp;
  private constructor(readonly one: Member, page: FakeElement) {
    super(page);
  }
  /** `same`: the same player at another computer. */
  static async make(name: string, same?: Trader): Promise<Trader> {
    let crt!: typeof import('./crtMarketApp');
    const one = (await Member.make(name, same?.one, async () => { crt = await import('./crtMarketApp'); })).on(chain);
    const host = new FakeElement('div');
    const trader = new Trader(one, host);
    trader.open = () => { trader.app = one.as(() => crt.mountCrtMarket(host as unknown as HTMLElement, { onPicture: () => {} })); };
    all.push(trader);
    return trader;
  }
  open!: () => void;
  press(words: string): void {
    this.one.as(() => super.press(words));
  }
  type(name: string, value: string): void {
    this.one.as(() => super.type(name, value));
  }
  /** …and what the page says a moment later. */
  async does(...presses: string[]): Promise<string> {
    for (const words of presses) {
      this.press(words);
      await pass(50);
    }
    return this.text();
  }
  /** (Without the row of pages, the filters, and the last button under SELL.) */
  text(): string {
    return super.text().replace(/^GOODS \/ JOBS \/ SELL \/ MINE \/ /, '').replace('EVERYWHERE ▸ / ALL DEALS ▸ / ', '').replace(/ \/ HOW SELLING OUTSIDE THE GAME WORKS$/, '');
  }
}
/** Seconds go by, in which their games look after things and hear of each other. */
async function live(seconds = 5, ...who: Trader[]): Promise<void> {
  const some = who.length ? who : all;
  for (let i = 0; i < seconds; i += 1) {
    for (const { one } of some) one.as(({ books, market, chain: { lookAt } }) => (lookAt(co), books.tendCompanies(), void market.tendShares()));
    for (const { one } of some) for (const { one: other } of some) if (one !== other) (one.link(other, co), one.game.meet(other.game));
    await pass(1_000);
  }
}
async function blocks(n = 1): Promise<void> {
  for (let i = 0; i < n; i += 1) {
    chain.block();
    await skip(MINUTE);
    await live(3);
  }
}
/** What is on this page of theirs now. */
const sees = (who: Trader): string => who.text();
/** …and in one of its fields. */
const filledIn = (who: Trader, name: string): string => [...who.page.shown()].find((one) => one.getAttribute('aria-label') === name)!.value;

describe('at their desks', () => {
  /** Ann has all shares of Acme, which are on Chia. Ben is nobody to it. */
  beforeEach(async () => {
    beginGames();
    let n = 0;
    chanceIs(() => (n = (n * 16807 + 11) % 2147483647) / 2147483647);
    chain = new SharesChain(() => Date.now());
    all = [];
    [ann, ben] = [await Trader.make('Ann'), await Trader.make('Ben')];
    beginPages();
    co = ann.one.found('Acme');
    await toChia(chain, [ann.one], co);
    for (const one of all) one.open();
  });
  afterEach(() => {
    for (const { one, app } of all) one.as(() => (app.unmount(), one.game.market.closeBoard()));
    vi.unstubAllGlobals();
    endGames();
  });
  /** Ann sells some. */
  const sells = async (shares: number, each: string): Promise<string> => {
    await ann.does('SELL', 'I SELL SHARES');
    await live(3);
    ann.type('HOW MANY', String(shares));
    ann.type('TEST COINS FOR EACH', each);
    return ann.does('LIST THEM', 'YES, SELL THEM');
  };
  /** Ben goes as far as the shares of hers. */
  const finds = async (): Promise<void> => {
    await live();
    await ben.does('SHARES');
    await live(2);
    await ben.does('ACME · ACME');
    if (ben.buttons().includes('LOOK UP ITS BOOK')) await ben.does('LOOK UP ITS BOOK');
    await allMeet([ann.one, ben.one], co);
    await live(3);
  };

  it('one sells and another one buys, and each hears how it stands', async () => {
    await live(10);
    expect(sees(ben)).toBe('NOTHING IS LISTED. BE THE FIRST: PRESS SELL.');
    await ann.does('SELL', 'I SELL SHARES');
    expect(sees(ann)).toBe('I SELL / I LOOK FOR / I SELL SHARES / LOOKING INTO YOUR WALLET...');
    await live(3);
    expect(sees(ann)).toContain('THE SHARES IN YOUR WALLET: / 100 ACME / OF ACME: / HOW MANY / TEST COINS FOR EACH / PAST PRICES / ALSO IN PARTS / ONLY ALL AT ONCE / 1 DAY / 3 DAYS / 7 DAYS / ONLY IN THE GAME / SHOW OUTSIDE THE GAME / SAY HOW MANY, IN WHOLE SHARES. / LIST THEM');
    expect(ann.buttons()).not.toContain('LIST THEM');
    ann.type('HOW MANY', '5');
    ann.type('TEST COINS FOR EACH', '0.02');
    expect(await ann.does('7 DAYS')).toContain('5 SHARES FOR 0.1 TXCH, WHICH IS 0.02 TXCH EACH. / LIST THEM');
    expect(await ann.does('LIST THEM')).toMatch(/ SELL 5 SHARES OF ACME FOR 0\.1 TXCH\? WHOEVER PAYS FIRST HAS THEM, UNTIL .*, ALSO WHILE YOU ARE AWAY\. EVERYBODY CAN SEE WHICH WALLET IS YOURS THEN, AND ALL THAT IT DOES ON CHIA\. \/ YES, SELL THEM$/);
    expect(chain.offers.size).toBe(0);
    // Whatever is changed after the question asks for another one.
    ann.type('HOW MANY', '6');
    expect(ann.buttons()).toContain('LIST THEM');
    ann.type('HOW MANY', '5');
    expect(await ann.does('LIST THEM', 'YES, SELL THEM')).toBe('SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / OPEN / ACME · ACME · 7 DAYS LEFT / TAKE BACK / SHOW OUTSIDE THE GAME');

    await live();
    expect(sees(ben)).toBe('SHARES5 FOR SALEOF ONE COMPANY · YOU CAN BUY THEM FROM ANYWHERE');
    expect(await ben.does('SHARES')).toBe('◂ BACK / SHARES OF COMPANIES / ACME · ACME5 FOR SALEFROM 0.02 TXCH EACH · SAYS ANN / OUTSIDE THE GAME');
    expect(await ben.does('ACME · ACME')).toMatch(/^◂ BACK \/ ACME · ACME \/ SHORT NAME \/ ACME \/ SAYS \/ ANN · KEY \w+ \/ WHOSE SHARES THESE ARE IS IN THE BOOK OF THE COMPANY\. .* \/ LOOK UP ITS BOOK \/ 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHANN · 7 DAYS LEFT$/);
    // Nothing can be bought before they know whose shares these are.
    expect(await ben.does('5 SHARES')).toContain('LOOK THAT UP FIRST.');
    expect(ben.buttons()).not.toContain('BUY');
    expect(await ben.does('◂ BACK', 'LOOK UP ITS BOOK')).toContain('LOOKING FOR ITS BOOK. IT COMES ONCE SOMEBODY WHO HAS IT PLAYS AT THE SAME TIME AS YOU.');
    expect(ben.buttons()).not.toContain('LOOK UP ITS BOOK');
    for (const [one, other] of [[ann, ben], [ben, ann]]) one.one.link(other.one, co);
    await pass(1_000);
    expect(sees(ben)).toMatch(/ ANN · KEY \w+ \/ ITS BOOK IS HERE\. HOW ITS SHARES STAND IS BEING READ FROM CHIA\.\.\. \/ 5 SHARES FOR 0\.1 TXCH/);
    await allMeet([ann.one, ben.one], co);
    await live(3);
    expect(sees(ben)).toMatch(/FOUNDER \/ ANN · KEY \w+ \/ SHORT NAME \/ ACME \/ ON CHIA \/ SINCE .* \/ MODULES \/ NONE \/ MOST SHARES \/ ANN, 100 OF 100 \/ MANAGERS \/ ANN \/ 5 SHARES FOR 0\.1 TXCH/);
    expect(ben.buttons()).not.toContain('LOOK UP ITS BOOK');

    expect(await ben.does('5 SHARES')).toContain('YOU PAY AND HAVE THEM IN THE SAME MOMENT, FROM WHEREVER YOU ARE. EACH OF THE 100 SHARES IS A VOTE IN THE COMPANY.');
    ben.press('BUY');
    expect([sees(ben).includes('ASKING YOUR NODE...'), ben.buttons().includes('BUY')]).toEqual([true, false]);
    await pass(50);
    expect(sees(ben)).toContain('BUY 5 SHARES OF ACME FOR 0.1 TXCH? THE NETWORK TAKES 0.0006 TXCH ON TOP. / YES, BUY THEM');
    expect(chain.askedOf.filter(({ ask }) => ask.op === 'take')).toEqual([]);
    expect(await ben.does('YES, BUY THEM')).toMatch(/ YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET\. THAT TAKES SOME MINUTES\. \/ SEE MINE$/);
    expect(await ben.does('SEE MINE')).toBe('SHARES OF COMPANIES: / BOUGHT: 5 SHARES FOR 0.1 TXCH / ON ITS WAY / ACME · ACME · YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.');
    await blocks(1);
    await live(20);
    expect(sees(ann)).toContain('ON ITS WAY / ACME · ACME · SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.');
    await blocks(7);
    await live(20);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / SOLD / ACME · ACME · THE TEST COINS ARE IN YOUR WALLET. / OFF THIS LIST');
    expect(sees(ben)).toMatch(/YOURS \/ .* \/ OFF THIS LIST$/);
    expect(await ann.does('OFF THIS LIST')).toBe('YOU HAVE NOTHING LISTED. PRESS SELL TO LIST SOMETHING.');
    expect(await ben.does('GOODS')).toBe('NOTHING IS LISTED. BE THE FIRST: PRESS SELL.');
  });

  it('one sells some in parts, others take as many as they like, and the seller takes the rest back', async () => {
    const isOn = (who: Trader, words: string): boolean => [...who.page.shown()].some((one) => one.tagName === 'button' && one.textContent === words && one.classList.contains('on'));
    await ann.does('SELL', 'I SELL SHARES');
    await live(3);
    ann.type('HOW MANY', '20');
    ann.type('TEST COINS FOR EACH', '0.02');
    expect([isOn(ann, 'ALSO IN PARTS'), isOn(ann, 'ONLY ALL AT ONCE'), sees(ann).includes('AT LEAST')]).toEqual([false, true, false]);
    // The question is about what is filled in by then.
    await ann.does('LIST THEM');
    expect(await ann.does('ALSO IN PARTS')).toMatch(/ \/ ALSO IN PARTS \/ ONLY ALL AT ONCE \/ AT LEAST \/ .* \/ 20 SHARES FOR 0\.4 TXCH, WHICH IS 0\.02 TXCH EACH\. ALSO IN PARTS, FROM 1 SHARE ON\. \/ LIST THEM$/);
    expect(isOn(ann, 'ALSO IN PARTS')).toBe(true);
    ann.type('AT LEAST', '4');
    expect(await ann.does('LIST THEM')).toMatch(/ SELL 20 SHARES OF ACME FOR 0\.4 TXCH\? BUYERS CAN TAKE 4 OF THEM OR MORE, UNTIL .* HAVE NO VOTE UNTIL THEY ARE SOLD OR YOU TAKE THEM BACK\. WHEN THE TIME IS UP, YOU HAVE TO TAKE BACK WHAT IS LEFT\.( .*)? \/ YES, SELL THEM$/);
    expect(await ann.does('YES, SELL THEM')).toBe('SHARES OF COMPANIES: / 20 SHARES FOR 0.4 TXCH / OPEN / ACME · ACME · 3 DAYS LEFT / TAKE BACK / SHOW OUTSIDE THE GAME');

    await finds();
    expect(sees(ben)).toMatch(/ \/ 20 SHARES FOR 0\.4 TXCH0\.02 TXCH EACHANN · 3 DAYS LEFT · ALSO IN PARTS, FROM 4 SHARES ON$/);
    expect(await ben.does('20 SHARES')).toMatch(/^◂ BACK \/ 20 SHARES FOR 0\.4 TXCH \/ EACH \/ 0\.02 TXCH \/ PARTS \/ ALSO IN PARTS, FROM 4 SHARES ON \/ .* \/ HOW MANY \/ ALL \/ 4 SHARES FOR 0\.08 TXCH\. \/ BUY \/ BLOCK THEM$/);
    expect(filledIn(ben, 'HOW MANY')).toBe('4');
    // What somebody can't have, they can't press for.
    for (const odd of ['3', '17', 'x', '', '4.5']) {
      ben.type('HOW MANY', odd);
      expect([odd, sees(ben).includes(' / YOU CAN BUY 4 TO 16 OF THEM, OR ALL 20. / BUY'), ben.buttons().includes('BUY')]).toEqual([odd, true, false]);
    }
    expect(await ben.does('ALL')).toMatch(/ \/ 20 SHARES FOR 0\.4 TXCH\. \/ BUY \/ BLOCK THEM$/);
    expect(filledIn(ben, 'HOW MANY')).toBe('20');
    expect(await ben.does('BUY')).toMatch(/ \/ HOW MANY \/ ALL \/ BUY 20 SHARES OF ACME FOR 0\.4 TXCH\? THE NETWORK TAKES 0\.0006 TXCH ON TOP\. \/ YES, BUY THEM \/ BLOCK THEM$/);
    ben.type('HOW MANY', '5'); // (that is another question)
    expect(sees(ben)).toMatch(/ \/ 5 SHARES FOR 0\.1 TXCH\. \/ BUY \/ BLOCK THEM$/);
    await ben.does('BUY');
    expect(await ben.does('YES, BUY THEM')).toMatch(/ \/ YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET\. THAT TAKES SOME MINUTES\. \/ SEE MINE$/);

    // As soon as Chia has it, there are fifteen, and they can have some of those, too.
    await blocks(1);
    await live(65);
    // (The number is the least again: it was about those that are theirs now.)
    expect(sees(ben)).toMatch(/^◂ BACK \/ 15 SHARES FOR 0\.3 TXCH \/ .* \/ YOU BOUGHT 5 OF THESE\. YOU PAY AND HAVE THEM IN THE SAME MOMENT, .* \/ HOW MANY \/ ALL \/ 4 SHARES FOR 0\.08 TXCH\. \/ BUY \/ SEE MINE$/);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 20 SHARES FOR 0.4 TXCH / PARTLY SOLD / ACME · ACME · SOLD: 5 OF 20. THE REST HAS NO VOTE UNTIL IT IS SOLD, OR YOU TAKE IT BACK. 3 DAYS LEFT / TAKE BACK / SHOW OUTSIDE THE GAME');
    expect(await ben.does('ALL')).toMatch(/ \/ 15 SHARES FOR 0\.3 TXCH\. \/ BUY \/ SEE MINE$/);
    // Somebody else is faster while they think about it: fifteen less eleven is all that there is.
    ben.type('HOW MANY', '5');
    await ben.does('BUY');
    expect(ben.buttons()).toContain('YES, BUY THEM');
    const [{ text, give }] = [...chain.offers.values()];
    expect(chain.trade('Cid', { op: 'take', text, give: { ...give, amount: 11_000 }, want: { amount: 11 * COIN / 50 }, fee: COIN })).toMatchObject({ ok: true });
    chain.block();
    await live(65);
    expect(sees(ben)).toMatch(/^◂ BACK \/ 4 SHARES FOR 0\.08 TXCH \/ .* \/ PARTS \/ ONLY ALL AT ONCE \/ .* NONE OF THEM OPENS A DOOR, OR PAYS ANYTHING OUT\. \/ BUY \/ SEE MINE$/);
    expect(await ben.does('BUY')).toMatch(/ \/ BUY 4 SHARES OF ACME FOR 0\.08 TXCH\? THE NETWORK TAKES 0\.0007 TXCH ON TOP\. \/ YES, BUY THEM \/ SEE MINE$/);

    // Ann wants them back just then.
    expect(await ann.does('TAKE BACK')).toMatch(/ \/ TAKE BACK THE REST, 4 SHARES OF ACME\? THAT TAKES 0\.0003 TXCH FOR THE NETWORK\. UNTIL CHIA HAS IT, IN SOME MINUTES, SOMEBODY CAN STILL BUY THEM\. \/ YES, TAKE THEM BACK$/);
    expect(await ann.does('YES, TAKE THEM BACK')).toMatch(/ \/ ON ITS WAY \/ ACME · ACME · YOU TAKE THE REST BACK\. /);
    await blocks(1);
    await live(20);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 20 SHARES FOR 0.4 TXCH / ON ITS WAY / ACME · ACME · YOU TAKE THE REST BACK. THAT TAKES SOME MINUTES.');
    await blocks(6);
    await live(20);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 20 SHARES FOR 0.4 TXCH / TAKEN BACK / ACME · ACME · SOLD: 16 OF 20. THE REST IS IN YOUR WALLET, AND NOT FOR SALE ANY MORE. / OFF THIS LIST');
    expect(ann.one.as(({ market }) => market.tradeNews())).toEqual([5, 11].map((n) => `📜 Somebody bought ${n} of your 20 shares of Acme for ${n / 50} TXCH. The test coins are in your wallet.`));
    expect(sees(ben)).toMatch(/ \/ (THEY ARE IN YOUR WALLET\.|YOU PAID, AND THEY ARE ON THEIR WAY) .* \/ SEE MINE$/);
    expect(await ben.does('SEE MINE')).toMatch(/^SHARES OF COMPANIES: \/ BOUGHT: 5 SHARES FOR 0\.1 TXCH \/ /);
  });

  it('what is left of theirs waits for the seller after its time, until they take it back', async () => {
    await ann.does('SELL', 'I SELL SHARES');
    await live(3);
    ann.type('HOW MANY', '20');
    ann.type('TEST COINS FOR EACH', '0.02');
    await ann.does('ALSO IN PARTS', '1 DAY', 'LIST THEM', 'YES, SELL THEM');
    await finds();
    await ben.does('20 SHARES', 'BUY', 'YES, BUY THEM'); // (one, as nothing else is filled in)
    await blocks(8);
    await ben.does('◂ BACK', '19 SHARES');
    ben.type('HOW MANY', '2');
    // (These are on their way still, though the one is theirs for good.)
    expect(await ben.does('BUY', 'YES, BUY THEM')).toMatch(/ \/ YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET\. THAT TAKES SOME MINUTES\. \/ SEE MINE$/);
    await ben.does('SEE MINE');
    await blocks(8);
    await live(20);
    expect(sees(ben).match(/BOUGHT: \d+ SHARES? FOR [\d.]+ TXCH \/ YOURS/g)).toEqual(['BOUGHT: 2 SHARES FOR 0.04 TXCH / YOURS', 'BOUGHT: 1 SHARE FOR 0.02 TXCH / YOURS']);
    // One of the two goes off the list, and the other one stays.
    expect(await ben.does('OFF THIS LIST')).toMatch(/^SHARES OF COMPANIES: \/ BOUGHT: 1 SHARE FOR 0\.02 TXCH \/ YOURS \//);
    await skip(DAY + 11 * MINUTE);
    await live(25);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 20 SHARES FOR 0.4 TXCH / TIME IS UP / ACME · ACME · SOLD: 3 OF 20. TAKE THE REST BACK: UNTIL THEN IT HAS NO VOTE. / TAKE BACK');
    expect(await ben.does('GOODS')).toBe('NOTHING IS LISTED. BE THE FIRST: PRESS SELL.');
    expect(await ann.does('TAKE BACK')).toMatch(/ \/ TAKE BACK THE REST, 17 SHARES OF ACME\? THAT TAKES 0\.0003 TXCH FOR THE NETWORK\. \/ YES, TAKE THEM BACK$/);
    expect(await ann.does('YES, TAKE THEM BACK')).toMatch(/ \/ ON ITS WAY \/ ACME · ACME · YOU TAKE THE REST BACK\. THAT TAKES SOME MINUTES\.$/);
    await blocks(7);
    await live(20);
    expect(sees(ann)).toMatch(/ \/ TAKEN BACK \/ ACME · ACME · SOLD: 3 OF 20\. THE REST IS IN YOUR WALLET, AND NOT FOR SALE ANY MORE\. \/ OFF THIS LIST$/);
  });

  it('one is told that somebody was faster, and can buy what never got through again', async () => {
    await sells(5, '0.02');
    await finds();
    await ben.does('5 SHARES', 'BUY');
    // Cid was faster by the time Ben is sure.
    const [offer] = chain.offers.values();
    expect(chain.trade('Cid', { op: 'take', text: offer.text, give: offer.give, want: offer.want, fee: COIN })).toMatchObject({ ok: true });
    chain.block();
    expect(await ben.does('YES, BUY THEM')).toContain('SOMEBODY HAS TAKEN THIS OFFER. / BUY');
    await live(3);
    const OVER = / \/ UP FOR \/ [^/]* \/ SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP\. \/ BLOCK THEM$/;
    expect(sees(ben)).toMatch(OVER);

    await blocks(7);
    await sells(4, '0.03');
    await live(3);
    await ben.does('◂ BACK');
    await live(3);
    await ben.does('4 SHARES', 'BUY');
    chain.insteadOf.set('take', [null]);
    expect(await ben.does('YES, BUY THEM')).toMatch(/ YOUR NODE GAVE NO ANSWER\. IT MAY HAVE BOUGHT THEM ALL THE SAME: THIS PAGE SAYS SO IN SOME MINUTES\. \/ SEE MINE$/);
    await skip(40 * MINUTE);
    chain.block();
    await live(25);
    expect(sees(ben)).toMatch(/ \/ YOU PAY AND HAVE THEM IN THE SAME MOMENT, .* \/ BUY \/ BLOCK THEM$/);
    expect(await ben.does('BUY', 'YES, BUY THEM')).toContain('YOU PAID, AND THEY ARE ON THEIR WAY');
    await blocks(8);
    await live(20);
    expect(sees(ben)).toContain('THEY ARE IN YOUR WALLET.');
  });

  it('one isn\'t asked any more about what somebody else has by now', async () => {
    await sells(5, '0.02');
    await finds();
    expect(await ben.does('5 SHARES', 'BUY')).toMatch(/ \/ YES, BUY THEM \/ BLOCK THEM$/);
    const [offer] = chain.offers.values();
    chain.trade('Cid', { op: 'take', text: offer.text, give: offer.give, want: offer.want, fee: COIN });
    chain.block();
    await live(65);
    expect(sees(ben)).toMatch(/ \/ 3 DAYS LEFT \/ SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP\. \/ BLOCK THEM$/);
  });

  it('nothing is said to be over where only the link to the board is lost', async () => {
    await sells(5, '0.02');
    await finds();
    const lose = (): void => ben.one.as(() => (ben.one.game.market.closeBoard(), ben.one.game.market.setBoardTransport(null)));
    await ben.does('5 SHARES', 'BUY');
    lose();
    await pass(2_000);
    expect(sees(ben)).toMatch(/^NO LINK TO THE BOARD: .* \/ BUY 5 SHARES OF ACME FOR 0\.1 TXCH\? .* \/ YES, BUY THEM \/ BLOCK THEM$/);
    // (Further back there is just nothing to see.)
    expect(await ben.does('◂ BACK')).toMatch(/EVERY MINUTE\. \/ ◂ BACK \/ SHARES$/);
    expect(await ben.does('◂ BACK')).toMatch(/EVERY MINUTE\. \/ ◂ BACK \/ SHARES OF COMPANIES \/ OUTSIDE THE GAME$/);
  });

  it('one who looks at something else while the node is at it stays there', async () => {
    await ann.does('SELL', 'I SELL SHARES');
    await live(3);
    ann.type('HOW MANY', '5');
    ann.type('TEST COINS FOR EACH', '0.02');
    await ann.does('LIST THEM');
    ann.press('YES, SELL THEM');
    expect(await ann.does('GOODS')).toMatch(/^SHARES5 FOR SALE/);
    // …and begins with nothing filled in all the same.
    expect(await ann.does('SELL', 'I SELL SHARES')).toMatch(/ \/ SAY HOW MANY, IN WHOLE SHARES\. \/ LIST THEM$/);
  });

  it('one is told why nothing came of it, and stays where they are', async () => {
    chain.insteadOf.set('make', [{ ok: false, why: 'other', error: 'x' }]);
    expect(await sells(5, '0.02')).toMatch(/MORE OF YOUR SHARES WOULD LIE STILL FOR IT NOW THAN YOU WERE SHOWN\. LOOK AT IT AGAIN\. \/ LIST THEM$/);
    // What the node says of the number that stood there before is of no use any more.
    ann.press('LIST THEM');
    ann.type('HOW MANY', '7');
    await pass(50);
    expect(sees(ann)).toMatch(/7 SHARES FOR 0\.14 TXCH, WHICH IS 0\.02 TXCH EACH\. \/ LIST THEM$/);
    // …and nothing stays as it is for ever, whatever goes wrong.
    ann.one.as(({ offers }) => offers.setOffersLane(() => { throw new Error('odd'); }));
    expect(await ann.does('LIST THEM')).toMatch(/SOMETHING WENT WRONG\. TRY IT AGAIN\. \/ LIST THEM$/);
    expect([ann.buttons().includes('LIST THEM'), chain.offers.size]).toEqual([true, 0]);
  });

  it('the seller sees at another computer that they are theirs, and can\'t buy them', async () => {
    await sells(5, '0.02');
    const there = await Trader.make('Ann', ann);
    there.open();
    await allMeet([ann.one, there.one], co);
    await live(5);
    await there.does('SHARES', 'ACME · ACME');
    expect(sees(there)).toMatch(/ \/ 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHYOURS · 3 DAYS LEFT$/);
    expect(await there.does('5 SHARES')).toMatch(/ \/ SELLER \/ YOU \/ .* \/ THESE ARE YOURS\. YOU CAN TAKE THEM BACK UNDER MINE\. \/ SEE MINE$/);
    // That computer knows of them by its node, and by what she says on the board: it doesn't have the company's book.
    // (What Ben says of them counts for nothing.)
    const [{ k: _, at: __, word: ___, ...deal }] = ann.one.as(({ market }) => market.deals());
    ben.one.as(() => ben.one.game.market.tellBoard(sharesIn({ ...deal, company: 'Bens' }), { until: deal.until }));
    await live(3);
    await there.does('SEE MINE');
    await live(3);
    expect(sees(there)).toBe('SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / OPEN / ACME · ACME · 3 DAYS LEFT / TAKE BACK / SHOW OUTSIDE THE GAME');
    expect(await there.does('TAKE BACK', 'YES, TAKE THEM BACK')).toMatch(/ON ITS WAY/);
  });

  it('what the wallet of their node sells is theirs, whoever they were as they put it up', async () => {
    await sells(5, '0.02');
    // (Ann plays in another browser, and is a new player there.)
    const anna = await Trader.make('Anna');
    anna.one.on(chain, 'Ann');
    anna.open();
    anna.one.as(({ books }) => books.lookFor(co));
    await allMeet([ann.one, anna.one], co);
    await live(5);
    await anna.does('MINE');
    await live(3);
    expect(sees(anna)).toMatch(/^SHARES OF COMPANIES: \/ 5 SHARES FOR 0\.1 TXCH \/ OPEN \/ .* \/ TAKE BACK \/ SHOW OUTSIDE THE GAME$/);
    expect(await anna.does('GOODS', 'SHARES', 'ACME · ACME', '5 SHARES')).toMatch(/ \/ SELLER \/ ANN · KEY \w+ \/ .* \/ THESE ARE YOURS\. YOU CAN TAKE THEM BACK UNDER MINE\. \/ SEE MINE$/);
  });

  it('the seller hears on the page of their own what becomes of them', async () => {
    await sells(5, '0.02');
    await live(3);
    expect(await ann.does('GOODS', 'SHARES', 'ACME · ACME', '5 SHARES')).toMatch(/ \/ SELLER \/ YOU \/ .* \/ THESE ARE YOURS\. YOU CAN TAKE THEM BACK UNDER MINE\. \/ SEE MINE$/);
    const [offer] = chain.offers.values();
    chain.trade('Cid', { op: 'take', text: offer.text, give: offer.give, want: offer.want, fee: COIN });
    chain.block();
    await live(65);
    expect(sees(ann)).toMatch(/ \/ 3 DAYS LEFT \/ ON ITS WAY\. SOMEBODY HAS PAID\. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD\. \/ SEE MINE$/);
  });

  it('one has theirs shown outside the game as well, and sees whether anybody there hears of it', async () => {
    await ann.does('SELL', 'I SELL SHARES');
    await live(3);
    ann.type('HOW MANY', '5');
    ann.type('TEST COINS FOR EACH', '0.02');
    expect(sees(ann)).not.toContain('SPLASH');
    expect(await ann.does('SHOW OUTSIDE THE GAME')).toContain(' / SHOW OUTSIDE THE GAME / LOOKING FOR YOUR SPLASH PROGRAM... / 5 SHARES FOR 0.1 TXCH');
    await live(2);
    expect(sees(ann)).toContain(' / NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER. UNTIL ONE DOES, NOBODY OUTSIDE HEARS OF THEM. / 5 SHARES');
    // It is another question then.
    await ann.does('LIST THEM', 'ONLY IN THE GAME');
    expect(ann.buttons()).toContain('LIST THEM');
    expect(sees(ann)).not.toContain('SPLASH PROGRAM');
    await ann.does('SHOW OUTSIDE THE GAME');
    const brought = vi.spyOn(FakeElement.prototype, 'scrollIntoView');
    expect(await ann.does('LIST THEM')).toMatch(/YOUR SPLASH PROGRAM TELLS OTHERS OUTSIDE OF THE GAME, TOO: WHOEVER HEARS OF IT THERE CAN BUY WITH ANY WALLET\. \/ YES, SELL THEM$/);
    // (That can be long. Its button is where they see it, all the same.)
    expect(brought.mock.contexts.map((one) => (one as FakeElement).textContent)).toEqual(['YES, SELL THEM']);
    const open = 'SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / OPEN / ACME · ACME · 3 DAYS LEFT · ';
    expect(await ann.does('YES, SELL THEM')).toMatch(/NOBODY OUTSIDE HEARS OF IT NOW: NO SPLASH PROGRAM ANSWERS ON THIS COMPUTER\. \/ TAKE BACK \/ NO LONGER SHOW OUTSIDE$/);
    // They start one, and it finds others.
    const splash: Splash = { port: 4000, peers: 0 };
    chain.splashes.set('Ann', splash);
    await live(6);
    expect(sees(ann)).toBe(`${open}NOBODY OUTSIDE HEARS OF IT NOW: YOUR SPLASH PROGRAM IS LINKED WITH NOBODY YET. / TAKE BACK / NO LONGER SHOW OUTSIDE`);
    expect(chain.outside).toEqual([]);
    splash.peers = 2;
    await live(8);
    expect(sees(ann)).toBe(`${open}SHOWN OUTSIDE THE GAME. YOUR SPLASH PROGRAM GOT IT JUST NOW. / TAKE BACK / NO LONGER SHOW OUTSIDE`);
    expect(chain.outside).toHaveLength(1);
    await live(90);
    expect(sees(ann)).toContain('YOUR SPLASH PROGRAM GOT IT 2 MIN AGO.');
    // One question at a time.
    expect((await ann.does('TAKE BACK')).endsWith('SOMEBODY CAN STILL BUY THEM. / YES, TAKE THEM BACK')).toBe(true);
    await ann.does('GOODS', 'MINE', 'NO LONGER SHOW OUTSIDE');
    await live(1);
    expect(sees(ann)).toBe('SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / OPEN / ACME · ACME · 3 DAYS LEFT / TAKE BACK / SHOW OUTSIDE THE GAME');
    expect(await ann.does('SHOW OUTSIDE THE GAME')).toMatch(/3 DAYS LEFT \/ SHOW 5 SHARES OF ACME OUTSIDE OF THE GAME AS WELL\? .* ONLY TAKING THE SHARES BACK ENDS IT\. \/ YES, SHOW THEM$/);
    expect(await ann.does('YES, SHOW THEM')).toBe(`${open}SHOWN OUTSIDE THE GAME. IT GOES TO YOUR SPLASH PROGRAM IN A MOMENT. / TAKE BACK / NO LONGER SHOW OUTSIDE`);
    splash.no = "Invalid offer format: does not start with 'offer1'";
    await live(3);
    expect(sees(ann)).toBe(`${open}NOBODY OUTSIDE HEARS OF IT: YOUR SPLASH PROGRAM DID NOT TAKE IT: INVALID OFFER FORMAT: DOES NOT START WITH 'OFFER1'. / TAKE BACK / NO LONGER SHOW OUTSIDE`);
    // Nothing of that is said of any that nobody can buy now, …
    await ann.does('TAKE BACK', 'YES, TAKE THEM BACK');
    expect(sees(ann)).toMatch(/ON ITS WAY \/ ACME · ACME · YOU TAKE THEM BACK\. UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY THEM\.$/);
    // …or that they want back, where that came to nothing.
    chain.lose();
    await skip(DAY);
    await live(25);
    expect(sees(ann)).toMatch(/ \/ OPEN \/ ACME · ACME · TAKING THEM BACK CAME TO NOTHING\. TRY IT AGAIN\. \/ TAKE BACK$/);
  });

  it('one is no longer asked whether to show what somebody buys meanwhile', async () => {
    await sells(5, '0.02');
    await live(3);
    expect(await ann.does('MINE', 'SHOW OUTSIDE THE GAME')).toMatch(/ \/ YES, SHOW THEM$/);
    const [offer] = chain.offers.values();
    chain.trade('Cid', { op: 'take', text: offer.text, give: offer.give, want: offer.want, fee: COIN });
    chain.block();
    await live(125);
    expect(sees(ann)).toMatch(/ \/ ON ITS WAY \/ ACME · ACME · SOMEBODY HAS PAID\. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD\.$/);
  });

  it('one buys what somebody sells there, who has no name here', async () => {
    chain.splashes.set('Ben', { port: 4000, peers: 1 });
    await sells(5, '0.02');
    await finds();
    const { asset } = ann.one.company(co)!.chia!;
    chain.move(asset, 'Ann', 'Zoe', 10_000);
    await blocks(1);
    chain.sellOutside('Zoe', asset, 2_000, 3e10);
    chain.sellOutside('Zoe', asset, 8_000, 4e11, { least: 2_000, ends: Math.floor(Date.now() / 1000) + 24 * 60 * 60 });
    await live(25);
    expect(sees(ben)).toMatch(/ \/ 2 SHARES FOR 0\.03 TXCH0\.015 TXCH EACHOUTSIDE THE GAME · NO END \/ 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHANN · 3 DAYS LEFT \/ 8 SHARES FOR 0\.4 TXCH0\.05 TXCH EACHOUTSIDE THE GAME · 24 H LEFT · ALSO IN PARTS, FROM 2 SHARES ON$/);
    expect(await ben.does('2 SHARES')).toMatch(/ \/ SELLER \/ SOMEBODY OUTSIDE THE GAME \/ UP FOR \/ NO END \/ YOU PAY AND HAVE THEM IN THE SAME MOMENT, .* \/ BUY$/);
    expect(await ben.does('BUY')).toMatch(/BUY 2 SHARES OF ACME FOR 0\.03 TXCH\? THE NETWORK TAKES 0\.0006 TXCH ON TOP\. \/ YES, BUY THEM$/);
    await ben.does('YES, BUY THEM');
    await blocks(8);
    await live(25);
    expect(await ben.does('SEE MINE')).toMatch(/^SHARES OF COMPANIES: \/ BOUGHT: 2 SHARES FOR 0\.03 TXCH \/ YOURS \//);
    // All that is for sale is there without the board, too.
    await ann.does('MINE', 'TAKE BACK', 'YES, TAKE THEM BACK');
    await blocks(8);
    await live(25);
    expect(await ben.does('GOODS')).toBe('SHARES8 FOR SALEOF ONE COMPANY · YOU CAN BUY THEM FROM ANYWHERE');
  });

  it('what is for sale there alone is among the goods, once the node has looked at it', async () => {
    chain.splashes.set('Ann', { port: 4000, peers: 1 });
    const { asset } = ann.one.company(co)!.chia!;
    chain.move(asset, 'Ann', 'Zoe', 10_000);
    chain.block();
    chain.sellOutside('Zoe', asset, 2_000, 3e10);
    expect(sees(ann)).not.toContain('SHARES');
    await live(4);
    expect(sees(ann)).toContain('SHARES2 FOR SALEOF ONE COMPANY · YOU CAN BUY THEM FROM ANYWHERE');
  });

  it('one is told how to start the program, and what came in from it', async () => {
    await live(3);
    // (Also where nobody sells any shares yet.)
    await ben.does('SELL', 'I SELL SHARES');
    await ben.does('HOW SELLING OUTSIDE THE GAME WORKS');
    const facts = (): string => sees(ben).slice(sees(ben).indexOf('SPLASH / '), sees(ben).indexOf(' / 1. GET'));
    expect(sees(ben)).toMatch(/^◂ BACK \/ OUTSIDE THE GAME \/ PEOPLE WHO DO NOT PLAY CAN BUY SHARES AND SELL THEM AS WELL, .*https:\/\/github\.com\/dexie-space\/splash\/releases \/ COPY \/ 2\. FILL IN /);
    expect(facts()).toBe('SPLASH / LOOKING... / HEARD / NOTHING YET / YOURS THERE / NONE. YOU SAY WHICH UNDER SELL, OR MINE');
    const line = (): string => /splash --testnet [^ ].*?(?= \/ COPY)/.exec(sees(ben))![0];
    const usual = /^splash --testnet --listen-offer-submission 127\.0\.0\.1:4000 --listen-metrics 127\.0\.0\.1:4001 --offer-hook http:\/\/127\.0\.0\.1:8080\/api\/splash .* --known-peer \/ip4\/127\.0\.0\.1\/tcp\/9\/p2p\/12D3/;
    expect(line()).toMatch(usual);
    // (The node knows best where it takes in what Splash hears.)
    chain.hook = 'http://127.0.0.1:8090/api/splash';
    await live(3);
    expect(facts()).toMatch(/^SPLASH \/ NOTHING ANSWERS AT PORT 4000 \/ HEARD /);
    expect(line()).toContain(' --offer-hook http://127.0.0.1:8090/api/splash --listen-address ');
    const theirs = '/ip4/203.0.113.5/tcp/11511/p2p/12D3KooWQYhTNQdmr3ArTeUHRYzFg94BKyTkoWBDWez9kSCVe2Xo';
    ben.type('ADDRESS', `${theirs}; id`);
    expect([sees(ben).includes('THAT IS NO ADDRESS OF A SPLASH.'), line().includes('203.0.113.5')]).toEqual([true, false]);
    ben.type('ADDRESS', ` ${theirs} `);
    expect([sees(ben).includes('THAT IS NO ADDRESS OF A SPLASH.'), line().endsWith(` --known-peer ${theirs}`)]).toEqual([false, true]);
    ben.type('PORT', '4100');
    expect(line()).toContain(' --listen-offer-submission 127.0.0.1:4100 --listen-metrics 127.0.0.1:4101 ');
    expect(sees(ben)).toContain('IF ANOTHER PROGRAM HAS THIS PORT ALREADY, PICK ANOTHER ONE, AND START SPLASH AGAIN:');
    for (const odd of ['70000', '1e3', '', '4100.5']) {
      ben.type('PORT', odd);
      expect([odd, sees(ben).includes('A PORT IS A NUMBER FROM 1 TO 65534:'), line().includes('127.0.0.1:4100')]).toEqual([odd, true, true]);
    }
    ben.type('PORT', ' 4100 ');
    expect(sees(ben)).not.toContain('A PORT IS A NUMBER');
    // What they need somewhere else is copied for them, where a page may do that.
    const [copied, start]: [string[], string] = [[], line()];
    vi.stubGlobal('navigator', { clipboard: { writeText: (text: string) => Promise.resolve(void copied.push(text)) } });
    const copies = (): string[] => ben.buttons().filter((words) => words.startsWith('COP'));
    expect(copies()).toEqual(['COPY', 'COPY']);
    await ben.does('COPY', 'COPY');
    expect([copied, copies()]).toEqual([['https://github.com/dexie-space/splash/releases', start], ['COPIED', 'COPIED']]);
    await live(4);
    expect(copies()).toEqual(['COPY', 'COPY']);
    for (const none of [{ clipboard: { writeText: () => Promise.reject(new Error('not here')) } }, {}]) {
      vi.stubGlobal('navigator', none);
      await ben.does('COPY');
      expect(copies()).toEqual(['COPY IT BY HAND', 'COPY']);
      await live(4);
    }

    chain.splashes.set('Ben', { port: 4100 });
    await live(6);
    expect(facts()).toMatch(/^SPLASH \/ RUNS \/ LINKED WITH \/ IT DOES NOT SAY \/ HEARD \/ NOTHING YET /);
    chain.splashes.set('Ben', { port: 4100, peers: 1 });
    chain.tell('offer1x');
    await live(6);
    expect(facts()).toMatch(/^SPLASH \/ RUNS \/ LINKED WITH \/ 1 OTHER \/ HEARD \/ 1 OFFER OF ANY KIND, THE LAST ONE JUST NOW \/ /);
    // What is filled in is there again, and Escape goes back to where they were.
    expect(ben.one.as(() => ben.app.escape())).toBe(true);
    expect(sees(ben)).toMatch(/^I SELL \/ I LOOK FOR \/ I SELL SHARES \//);
    await sells(5, '0.02');
    await live(3);
    await ben.does('GOODS', 'SHARES', 'OUTSIDE THE GAME');
    expect([filledIn(ben, 'ADDRESS'), filledIn(ben, 'PORT')]).toEqual([theirs, '4100']);
    expect(await ben.does('◂ BACK')).toMatch(/^◂ BACK \/ SHARES OF COMPANIES \/ /);
    // Whoever shows some there sees how many: those that somebody can buy there now.
    await ann.does('SHOW OUTSIDE THE GAME', 'YES, SHOW THEM');
    await sells(3, '0.02');
    await sells(2, '0.02');
    await ann.does('SHOW OUTSIDE THE GAME', 'YES, SHOW THEM');
    const page = ['SELL', 'I SELL SHARES', 'HOW SELLING OUTSIDE THE GAME WORKS'];
    await ann.does(...page);
    expect(sees(ann)).toContain(' / YOURS THERE / 2 SALES / ');
    await ann.does('MINE', 'TAKE BACK', 'YES, TAKE THEM BACK', ...page);
    expect(sees(ann)).toContain(' / YOURS THERE / 1 SALE / ');
    chain.lose();
    await skip(DAY);
    await live(25);
    expect(sees(ann)).toContain(' / YOURS THERE / 1 SALE / ');
    ann.one.on(null);
    ann.press('◂ BACK');
    expect(await ann.does('HOW SELLING OUTSIDE THE GAME WORKS')).toMatch(/OF YOUR COMPUTER\. \/ SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT\.$/);
  });

  it('nobody is taken in by the name of a company', async () => {
    const eve = await Trader.make('Eve');
    eve.open();
    await sells(5, '0.02');
    await live();
    const [{ k: _, at: __, word: ___, ...deal }] = ann.one.as(({ market }) => market.deals());
    const says = (over: Partial<ShareTerms>): void => eve.one.as(() => eve.one.game.market.tellBoard(sharesIn({ ...deal, ...over }), { until: deal.until }));
    // Eve sells something else under the short name, and calls Ann's by another name.
    chain.insteadOf.set('look', Array(200).fill(null));
    says({ asset: 'ee'.repeat(32), text: `offer1${'z'.repeat(140)}` });
    says({ company: 'Acme Two' });
    await live(5);
    await ben.does('SHARES');
    await live(65);
    expect(ben.buttons().slice(-4, -1).sort()).toEqual([
      'ACME TWO · ACME5 FOR SALEFROM 0.02 TXCH EACH · SAYS EVE', 'ACME · ACME5 FOR SALEFROM 0.02 TXCH EACH · NOT THE FIRST ACME · SAYS EVE', 'ACME · ACME5 FOR SALEFROM 0.02 TXCH EACH · SAYS ANN',
    ]);
    expect(await ben.does('ACME · ACME5 FOR SALEFROM 0.02 TXCH EACH · NOT')).toMatch(/ \/ SHORT NAME \/ ACME, BUT NOT THE FIRST ACME \/ .* 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHEVE · 3 DAYS LEFT · YOUR NODE READS IT\.\.\.$/);
    // Ben goes by the wrong name: once he has the book, he is with the same shares under the right one.
    expect(await ben.does('◂ BACK', 'ACME TWO')).toMatch(/^◂ BACK \/ ACME TWO · ACME \/ .* 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHEVE · 3 DAYS LEFT$/);
    await ben.does('LOOK UP ITS BOOK');
    await allMeet([ann.one, ben.one], co);
    await live(3);
    expect(sees(ben)).toMatch(/^◂ BACK \/ ACME · ACME \/ FOUNDER \/ ANN · KEY .* 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHANN · 3 DAYS LEFT$/);
    expect((await ben.does('◂ BACK')).split(' / ').slice(2, -1)).toEqual([expect.stringMatching(/^ACME · ACME5 FOR SALEFROM 0\.02 TXCH EACH · MODULES: NONE$/)]);
  });

  it('they hear what stands against a company, and that nobody sells any of its shares any more', async () => {
    await sells(5, '0.02');
    const line = 'x'.repeat(43);
    chain.leave({ company: co, line, sig: ann.one.as(({ keypair }) => keypair.signIdentity(markBytes('testnet11', co, line))), from: homeOf('Ann') });
    chain.block();
    await skip(11 * MINUTE);
    await live(25);
    await finds();
    await live(20);
    expect(sees(ben)).toMatch(/ \/ SOMETHING WAS DECIDED IN IT ON .* THAT THIS GAME HAS NOT HEARD OF\. SOMEBODY WHO IS IN IT CAN TELL\. \/ 5 SHARES /);
    await ann.does('MINE', 'TAKE BACK', 'YES, TAKE THEM BACK');
    await live(3);
    expect(sees(ben)).toMatch(/ \/ NONE OF ITS SHARES ARE FOR SALE ANY MORE\.$/);
  });

  it('one is told if the board isn\'t there yet', async () => {
    const { market } = ann.one.game;
    ann.one.as(() => (market.closeBoard(), market.setBoardTransport(null)));
    expect(await sells(5, '0.02')).toMatch(/^NO LINK TO THE BOARD: .* \/ THEY GO UP AS SOON AS THE BOARD IS THERE\. \/ SHARES OF COMPANIES: \/ 5 SHARES FOR 0\.1 TXCH \/ OPEN \/ /);
  });

  it('one takes theirs back, and the board has them no longer', async () => {
    await sells(5, '0.02');
    await live();
    expect(await ann.does('TAKE BACK')).toMatch(/TAKE 5 SHARES OF ACME BACK\? THAT TAKES 0\.0003 TXCH FOR THE NETWORK\. UNTIL CHIA HAS IT, IN SOME MINUTES, SOMEBODY CAN STILL BUY THEM\. \/ YES, TAKE THEM BACK$/);
    expect(await ann.does('YES, TAKE THEM BACK')).toMatch(/ON ITS WAY \/ ACME · ACME · YOU TAKE THEM BACK\. UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY THEM\.$/);
    await live();
    expect(sees(ben)).toBe('NOTHING IS LISTED. BE THE FIRST: PRESS SELL.');
    await blocks(1);
    await live(20);
    expect(sees(ann)).toMatch(/ON ITS WAY \/ ACME · ACME · YOU TAKE THEM BACK\. THAT TAKES SOME MINUTES\.$/);
    await blocks(6);
    await live(20);
    expect(sees(ann)).toMatch(/TAKEN BACK \/ ACME · ACME · THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE\. \/ OFF THIS LIST$/);
  });

  it('one can\'t take back what nobody could buy any more, and hears a little later that nobody did', async () => {
    await sells(5, '0.02');
    await ann.does('TAKE BACK');
    await skip(3 * DAY);
    await live(3);
    expect(sees(ann)).toMatch(/ \/ ENDED \/ ACME · ACME · THEIR TIME IS UP\. IN SOME MINUTES YOUR NODE KNOWS WHETHER SOMEBODY PAID AT THE LAST MOMENT\.$/);
    await skip(11 * MINUTE);
    await live(25);
    expect(sees(ann)).toMatch(/ \/ ENDED \/ ACME · ACME · THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE\. \/ OFF THIS LIST$/);
  });

  it('one is asked anew whenever something changes, and begins with nothing filled in after that', async () => {
    const best = ann.one.found('Best');
    await toChia(chain, [ann.one], best, 'BEST');
    await ann.does('SELL', 'I SELL SHARES');
    await live(25);
    expect(sees(ann)).toContain('THE SHARES IN YOUR WALLET: / 100 BEST / 100 ACME');
    expect(ann.buttons()).not.toContain('LIST THEM');
    await ann.does('100 ACME');
    ann.type('HOW MANY', '5');
    ann.type('TEST COINS FOR EACH', '0.02');
    for (const other of ['1 DAY', '100 BEST']) {
      expect(await ann.does('LIST THEM')).toMatch(/ \/ YES, SELL THEM$/);
      expect(await ann.does(other)).toMatch(/ \/ 5 SHARES FOR 0\.1 TXCH, WHICH IS 0\.02 TXCH EACH\. \/ LIST THEM$/);
    }
    expect(await ann.does('LIST THEM')).toMatch(/ SELL 5 SHARES OF BEST FOR 0\.1 TXCH\?/);
    expect(await ann.does('YES, SELL THEM')).toMatch(/^SHARES OF COMPANIES: \/ .* \/ OPEN \/ BEST · BEST · 24 H LEFT \/ TAKE BACK \/ SHOW OUTSIDE THE GAME$/);
    // The next one begins with goods, and with nothing.
    expect(await ann.does('SELL')).toMatch(/^I SELL \/ I LOOK FOR \/ I SELL SHARES \/ YOU HAVE NOTHING TO SELL IN A CRATE/);
    expect(await ann.does('I SELL SHARES')).toMatch(/ \/ THE SHARES IN YOUR WALLET: \/ 100 BEST \/ 100 ACME$/);
    expect(await ann.does('100 BEST')).toMatch(/ \/ SAY HOW MANY, IN WHOLE SHARES\. \/ LIST THEM$/);
    // Somebody without any is told how one gets some.
    await ben.does('SELL', 'I SELL SHARES');
    await live(3);
    expect(sees(ben)).toMatch(/ \/ THERE ARE NO SHARES IN YOUR WALLET\. FOUND A COMPANY UNDER VENTURES ON YOUR PHONE, AND PUT ITS SHARES ON CHIA\.$/);
  });

  it('they are among what is for sale, and not among what somebody looks for', async () => {
    await sells(5, '0.02');
    await live();
    const filtered = async (): Promise<string> => {
      await ben.does(ben.buttons().find((one) => ['ALL DEALS', 'FOR SALE', 'WANTED'].some((side) => one.startsWith(side)))!);
      return ben.text();
    };
    expect([await filtered(), await filtered(), await filtered()]).toEqual([
      expect.stringMatching(/^EVERYWHERE ▸ \/ FOR SALE ▸ \/ SHARES5 FOR SALE/), 'EVERYWHERE ▸ / WANTED ▸ / NOTHING THAT FITS, OF 1 LISTED. TRY EVERYWHERE.', expect.stringMatching(/^SHARES5 FOR SALE/),
    ]);
  });

  it('SELL says at once what goods come to, whatever is pressed or filled in', async () => {
    await ann.does('SELL', 'I LOOK FOR');
    const says = (): string => sees(ann).split(' / ').slice(-2)[0];
    const pays = (words: string): void => ann.one.as(() => [...ann.page.shown()].filter((one) => one.tagName === 'button' && one.textContent === words).at(-1)!.happens('click'));
    const said = [() => {}, () => ann.press('O2'), () => pays('H2O'), () => ann.type('HOW MUCH', '5'), () => ann.type('PAY', '1.5')].map((step) => {
      step();
      return says();
    });
    expect(said).toEqual(['PICK WHAT YOU LOOK FOR.', 'PICK WHAT YOU GIVE FOR IT.', 'WHOLE NUMBERS ONLY, FROM 1 ON.', 'IT NEEDS A PLACE.', 'WHOLE NUMBERS ONLY, FROM 1 ON.']);
  });

  it('SELL is about a listing that somebody changes, though it was about shares before', async () => {
    const place = { room: 'station-dvrykoic', roomName: "Ann's Vault", station: 'v4_ann', stationName: "Ann's Spa" };
    const { listOnBoard } = ann.one.game.market;
    expect(ann.one.as(() => listOnBoard({ side: 'want', good: 'water', units: 5, price: { good: 'oxygen', pay: 1, for: 1 }, least: 5, region: 'moon', place }, 3))).toMatchObject({ ok: true });
    await ann.does('SELL', 'I SELL SHARES', 'MINE');
    await live(3);
    const change = ann.buttons().find((one) => one.startsWith('CHANGE'))!;
    expect(await ann.does(change)).not.toMatch(/WALLET/);
  });

  it('they see what the shares went for so far, and go back to where they were', async () => {
    await sells(5, '0.02');
    await finds();
    expect(ben.buttons()).toContain('PAST PRICES OF THESE SHARES');
    await ben.does('PAST PRICES');
    expect(sees(ben)).toBe('◂ BACK / ACME · ACME: PAST PRICES / LOOKING ON CHIA...');
    chain.instead.set('sales', [{ ok: false, why: 'chain', error: 'x' }]);
    await live(2);
    expect(sees(ben)).toBe('◂ BACK / ACME · ACME: PAST PRICES / THE CHIA NETWORK DOES NOT ANSWER JUST NOW. TRY AGAIN IN A MOMENT.');
    await live(22);
    expect(sees(ben)).toBe('◂ BACK / ACME · ACME: PAST PRICES / NONE OF THESE SHARES WERE SOLD FOR TEST COINS YET.');
    await ben.does('◂ BACK', '5 SHARES', 'BUY', 'YES, BUY THEM');
    await blocks(8);
    await ann.does('SELL', 'I SELL SHARES');
    await live(20);
    ann.type('HOW MANY', '7');
    await ann.does('PAST PRICES');
    await live(3);
    expect(sees(ann)).toMatch(/^◂ BACK \/ ACME · ACME: PAST PRICES \/ TEST COINS FOR ALL 100 SHARES \/ .*5 SHARES FOR 0\.1 TXCH, WHICH IS 2 · \d+ MIN AGO \/ THE ONLY SALE SO FAR\. \/ 5 SHARES FOR 0\.1 TXCH \/ \d+ MIN AGO \/ THAT IS WHAT WAS PAID ON CHIA\. ANYBODY CAN BUY THEIR OWN SHARES, SO LOOK AT MORE THAN ONE SALE\.$/);
    chain.instead.set('sales', [{ ok: true, height: 7, sales: [{ height: 5, at: 1_800_000_000, units: 5_000, price: COIN }], more: 'there are more' }]);
    await live(65);
    expect(sees(ann)).toMatch(/ \/ THERE MAY BE MORE THAN THESE\. THAT IS WHAT WAS PAID ON CHIA\. /);
    // (Never for more than all there are, however cheap they were.)
    chain.instead.set('sales', [{ ok: true, height: 7, sales: [{ height: 5, at: 1_800_000_000, units: 5_000, price: COIN / 200 }] }]);
    await live(65);
    expect(sees(ann)).toMatch(/: PAST PRICES \/ TEST COINS FOR ALL 100 SHARES \/ .* 5 SHARES FOR 0\.005 TXCH, WHICH IS 0\.1 · /);
    // What they had filled in is still there.
    expect(ann.one.as(() => ann.app.escape())).toBe(true);
    expect(filledIn(ann, 'HOW MANY')).toBe('7');
    ann.type('TEST COINS FOR EACH', '0.01');
    expect(sees(ann)).toContain('7 SHARES FOR 0.07 TXCH');
    // …and nothing leads back to the prices from elsewhere, or to where they were opened.
    await ann.does('PAST PRICES', 'MINE');
    expect(ann.one.as(() => ann.app.escape())).toBe(true);
    expect(sees(ann)).toMatch(/^NOTHING|^SHARES/);
    expect(ann.one.as(() => ann.app.escape())).toBe(false);
  });

  it('Escape goes back page by page, and says when there is none left', async () => {
    await sells(5, '0.02');
    await finds();
    await ben.does('5 SHARES');
    const esc = (who: Trader): [boolean, string] => [who.one.as(() => who.app.escape()), sees(who).slice(0, 40)];
    expect([esc(ben), esc(ben), esc(ben), esc(ben)]).toEqual([
      [true, expect.stringMatching(/^◂ BACK \/ ACME · ACME \/ FOUNDER/)], [true, expect.stringMatching(/^◂ BACK \/ SHARES OF COMPANIES/)], [true, expect.stringMatching(/^SHARES5 FOR SALE/)], [false, expect.stringMatching(/^SHARES5 FOR SALE/)],
    ]);
    await ann.does('SELL', 'I SELL SHARES');
    expect(esc(ann)[0]).toBe(true);
    expect(await ann.does('SELL')).toMatch(/I SELL SHARES \/ YOU HAVE NOTHING TO SELL IN A CRATE/); // (it begins with the goods again)
  });

  it('one without a wallet, or on no test network, is told so', async () => {
    await sells(5, '0.02');
    ben.one.on(chain, '');
    await ben.does('SELL', 'I SELL SHARES');
    ben.one.as(({ books }) => books.lookFor(co));
    await allMeet([ann.one, ben.one], co);
    await live(3);
    expect(sees(ben)).toMatch(/ YOUR NODE HAS NO WALLET ON CHIA\. THE BANK CAN MAKE YOU ONE\.$/);
    // …and still sees what is for sale, also after a look at MINE.
    await ben.does('MINE', 'GOODS');
    await live(25);
    expect(sees(ben)).toMatch(/^SHARES5 FOR SALE/);
    expect(chain.askedOf.some(({ wallet, ask }) => wallet === '' && ask.op === 'look' && ask.offers.length === 1)).toBe(true);
    ben.one.on(null);
    await live(3);
    expect(sees(ben)).toBe("SHARESSOME FOR SALEON CHIA'S TEST NETWORK");
    expect(await ben.does('SHARES')).toBe("◂ BACK / SHARES OF COMPANIES / SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT. SOMEBODY SELLS SOME THERE. / OUTSIDE THE GAME");
    expect(await ben.does('SELL', 'I SELL SHARES')).toContain("SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT.");
  });
});
