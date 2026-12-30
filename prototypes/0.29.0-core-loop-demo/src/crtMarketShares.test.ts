// crtMarketShares.ts: what the MARKET app says of shares of companies, and what a player can press there. Each player has
// a game, a node and a wallet of their own, on a pretended chain. (How it looks is tried in a browser.)

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Company } from './companyBook';
import { Member, allMeet, readCode, toChia } from './companyTestKit';
import type { CrtMarketApp } from './crtMarketApp';
import {
  companyFacts, dealSays, draftWords, eachWords, howToBuy, newSharesDraft, officeWords, saleWords, sharesDots, stateWords, stockWords, titleWords,
} from './crtMarketShares';
import { beginGames, chanceIs, endGames, pass, skip } from './marketTestKit';
import { FakeElement, Reader, beginPages } from './pageTestKit';
import type { Deal, Stock } from './sharesHere';
import { SharesChain } from './sharesTestKit';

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
    expect(titleWords({ company: 'Fox Freight', code: 'FOXF' })).toBe('FOX FREIGHT · FOXF');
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
    expect(sold({ back: true })).toEqual(['OPEN', 'TAKING THEM BACK CAME TO NOTHING. TRY IT AGAIN.']);
    expect(sold({ word: 'paid' })).toEqual(['SOLD', 'THE TEST COINS ARE IN YOUR WALLET.']);
    expect([sold({ word: 'back' }), sold({ word: 'ended' })].map(([state]) => state)).toEqual(['TAKEN BACK', 'ENDED']);
    expect(said({})).toEqual(['ON ITS WAY', 'YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.']);
    expect(said({ unheard: true })[1]).toMatch(/^YOUR NODE GAVE NO ANSWER\. IT MAY HAVE BOUGHT THEM /);
    expect(said({ word: 'paid', got: true })).toEqual(['YOURS', 'THEY ARE IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT THEY ARE YOURS.']);
    expect(said({ word: 'paid', got: true, shares: 1 })[1]).toBe('IT IS IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT IT IS YOURS.');
    expect([said({ word: 'paid' }), said({ word: 'back' }), said({ word: 'ended' }), said({}, NOW + 40 * MINUTE)]).toEqual([
      'SOMEBODY ELSE WAS FIRST.', 'THE SELLER TOOK THEM BACK.', 'THEIR TIME WAS UP.', 'IT DID NOT GET THROUGH.',
    ].map((why) => ['NOT YOURS', `${why} YOU PAID NOTHING.`]));
  });

  it('is what stands in the way, or that one can have them', () => {
    expect(howToBuy(undefined, false, undefined)).toBe('SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP.');
    expect(howToBuy(undefined, false, deal({ word: 'paid' }))).toBe('YOU DID NOT GET THEM. SOMEBODY ELSE WAS FIRST. YOU PAID NOTHING.');
    expect(howToBuy(undefined, false, deal({ word: 'paid', got: true }))).toMatch(/^THEY ARE IN YOUR WALLET\./);
    expect(howToBuy(undefined, true, deal({ k: 'sells' }))).toBe('THESE ARE YOURS. YOU CAN TAKE THEM BACK UNDER MINE.');
  });
});

describe('what a player fills in to sell some', () => {
  const stock = (units = 60_000, free = units): Stock => ({ company: { id: 'C', name: 'Acme', chia: { code: 'ACME' } } as unknown as Company, units, free });
  const said = (over: object, of = stock()): string => draftWords({ ...newSharesDraft(), co: 'C', shares: '5', each: '0.02', ...over }, [of]).say;

  it('is said in words, or what is still wrong with it', () => {
    expect(draftWords({ co: 'C', shares: ' 5 ', each: ' .02 ', days: 3 }, [stock()])).toEqual({ say: '5 SHARES FOR 0.1 TXCH, WHICH IS 0.02 TXCH EACH.', isFine: true });
    expect([said({ co: '' }), said({ co: 'D' })]).toEqual(Array(2).fill('PICK THE COMPANY.'));
    for (const shares of ['', '0', '-1', '1.5', 'x', '1000', '1e2']) expect([shares, said({ shares })]).toEqual([shares, 'SAY HOW MANY, IN WHOLE SHARES.']);
    expect([said({ shares: '60' }), said({ shares: '61' }), said({ shares: '6' }, stock(60_000, 5_500))]).toEqual(['60 SHARES FOR 1.2 TXCH, WHICH IS 0.02 TXCH EACH.', 'YOU CAN SELL 60 SHARES AT MOST NOW.', 'YOU CAN SELL 5 SHARES AT MOST NOW.']);
    for (const each of ['', '0', '0.0', '-1', 'x', '1,5', '1e3', '0.0000000000001', '.']) expect([each, said({ each })]).toEqual([each, 'SAY WHAT YOU ASK FOR EACH, LIKE 0.02.']);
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
  static async make(name: string): Promise<Trader> {
    let crt!: typeof import('./crtMarketApp');
    const one = (await Member.make(name, undefined, async () => { crt = await import('./crtMarketApp'); })).on(chain);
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
  /** (Without the row of pages, and the filters.) */
  text(): string {
    return super.text().replace(/^GOODS \/ JOBS \/ SELL \/ MINE \/ /, '').replace('EVERYWHERE ▸ / ALL DEALS ▸ / ', '');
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
    expect(sees(ann)).toContain('THE SHARES IN YOUR WALLET: / 100 ACME / OF ACME: / HOW MANY / TEST COINS FOR EACH / PAST PRICES / 1 DAY / 3 DAYS / 7 DAYS / SAY HOW MANY, IN WHOLE SHARES. / LIST THEM');
    expect(ann.buttons()).not.toContain('LIST THEM');
    ann.type('HOW MANY', '5');
    ann.type('TEST COINS FOR EACH', '0.02');
    expect(await ann.does('7 DAYS')).toContain('5 SHARES FOR 0.1 TXCH, WHICH IS 0.02 TXCH EACH. / LIST THEM');
    expect(await ann.does('LIST THEM')).toMatch(/ SELL 5 SHARES OF ACME FOR 0\.1 TXCH\? WHOEVER PAYS FIRST HAS THEM, UNTIL .*, ALSO WHILE YOU ARE AWAY\. \/ YES, SELL THEM$/);
    expect(chain.offers.size).toBe(0);
    // Whatever is changed after the question asks for another one.
    ann.type('HOW MANY', '6');
    expect(ann.buttons()).toContain('LIST THEM');
    ann.type('HOW MANY', '5');
    expect(await ann.does('LIST THEM', 'YES, SELL THEM')).toBe('LISTED. / SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / OPEN / ACME · ACME · 7 DAYS LEFT / TAKE BACK');

    await live();
    expect(sees(ben)).toBe('SHARES5 FOR SALEOF ONE COMPANY · YOU CAN BUY THEM FROM ANYWHERE');
    expect(await ben.does('SHARES')).toBe('◂ BACK / SHARES OF COMPANIES / ACME · ACME5 FOR SALEFROM 0.02 TXCH EACH · SAYS ANN');
    expect(await ben.does('ACME · ACME')).toMatch(/^◂ BACK \/ ACME · ACME \/ SHORT NAME \/ ACME \/ SAYS \/ ANN · KEY \w+ \/ WHOSE SHARES THESE ARE IS IN THE BOOK OF THE COMPANY\. .* \/ LOOK UP ITS BOOK \/ 5 SHARES FOR 0\.1 TXCH0\.02 TXCH EACHANN · 7 DAYS LEFT$/);
    // Nothing can be bought before they know whose shares these are.
    expect(await ben.does('5 SHARES')).toContain('LOOK THAT UP FIRST.');
    expect(ben.buttons()).not.toContain('BUY');
    expect(await ben.does('◂ BACK', 'LOOK UP ITS BOOK')).toContain('LOOKING FOR ITS BOOK. IT COMES ONCE SOMEBODY WHO HAS IT PLAYS AT THE SAME TIME AS YOU.');
    await allMeet([ann.one, ben.one], co);
    await live(3);
    expect(sees(ben)).toMatch(/FOUNDER \/ ANN · KEY \w+ \/ SHORT NAME \/ ACME \/ ON CHIA \/ SINCE .* \/ MODULES \/ NONE \/ MOST SHARES \/ ANN, 100 OF 100 \/ MANAGERS \/ ANN \/ 5 SHARES FOR 0\.1 TXCH/);
    expect(ben.buttons()).not.toContain('LOOK UP ITS BOOK');

    expect(await ben.does('5 SHARES')).toContain('YOU PAY AND HAVE THEM IN THE SAME MOMENT, FROM WHEREVER YOU ARE. EACH OF THE 100 SHARES IS A VOTE IN THE COMPANY.');
    expect(await ben.does('BUY')).toContain('BUY 5 SHARES OF ACME FOR 0.1 TXCH? THE NETWORK TAKES 0.0006 TXCH ON TOP. / YES, BUY THEM');
    expect(chain.askedOf.filter(({ ask }) => ask.op === 'take')).toEqual([]);
    expect(await ben.does('YES, BUY THEM')).toMatch(/ YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET\. THAT TAKES SOME MINUTES\. \/ SEE MINE$/);
    expect(await ben.does('SEE MINE')).toBe('SHARES OF COMPANIES: / BOUGHT: 5 SHARES FOR 0.1 TXCH / ON ITS WAY / ACME · ACME · YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.');
    await blocks(1);
    await live(20);
    expect(sees(ann)).toContain('ON ITS WAY / ACME · ACME · SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.');
    await blocks(7);
    await live(20);
    expect(sees(ann)).toBe('LISTED. / SHARES OF COMPANIES: / 5 SHARES FOR 0.1 TXCH / SOLD / ACME · ACME · THE TEST COINS ARE IN YOUR WALLET. / OFF THIS LIST');
    expect(sees(ben)).toMatch(/YOURS \/ .* \/ OFF THIS LIST$/);
    expect(await ann.does('OFF THIS LIST')).toMatch(/ YOU HAVE NOTHING LISTED\. PRESS SELL TO LIST SOMETHING\.$/);
    expect(await ben.does('GOODS')).toBe('NOTHING IS LISTED. BE THE FIRST: PRESS SELL.');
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
    expect(sees(ben)).toContain('SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP.');
    expect(ben.buttons()).not.toContain('BUY');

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
    expect(ben.buttons()).toContain('BUY');
    expect(await ben.does('BUY', 'YES, BUY THEM')).toContain('YOU PAID, AND THEY ARE ON THEIR WAY');
    await blocks(8);
    await live(20);
    expect(sees(ben)).toContain('THEY ARE IN YOUR WALLET.');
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
    expect(sees(ann)).toMatch(/TAKEN BACK \/ ACME · ACME · THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE\. \/ OFF THIS LIST$/);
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
    // What they had filled in is still there.
    expect(ann.one.as(() => ann.app.escape())).toBe(true);
    ann.type('TEST COINS FOR EACH', '0.01');
    expect(sees(ann)).toContain('7 SHARES FOR 0.07 TXCH');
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
    expect(await ben.does('SHARES')).toBe("◂ BACK / SHARES OF COMPANIES / SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT. SOMEBODY SELLS SOME THERE.");
    expect(await ben.does('SELL', 'I SELL SHARES')).toContain("SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT.");
  });
});
