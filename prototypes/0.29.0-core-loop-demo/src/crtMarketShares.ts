/**
 * 📜 SHARES on the MARKET app (crtMarketApp.ts): the companies that shares are for sale of, then what is for sale of one,
 * the cheapest first, and one of these with a button to buy it. They are one line among the GOODS. The player puts up
 * theirs under SELL, and sees under MINE what became of all that they sold and bought (sharesHere.ts). The little chart
 * icon opens what the shares of a company went for so far.
 *
 * Shares are paid with test coins, and one can buy them from anywhere: both change hands on Chia in the same moment.
 * Which company they are of is in the company's own book. Until the player's game has that, they can have it looked up
 * here, and nothing can be bought.
 *
 * Pinned by crtMarketShares.test.ts.
 */

import { doubtWords } from './companyView';
import { SHARES, managerOf, type Company } from './companyBook';
import { companyBook, dayWords, lookedFor } from './companyBooks';
import type { Done, Move } from './companyMoves';
import { UNITS } from './companyOnChia';
import { button, el, factsOf, line, listOf, write, type Page } from './crtMarketParts';
import { chartIcon, salesPart } from './crtMarketPrices';
import { blockButton, whoWords, type Shown } from './crtMarketWho';
import { getIdentityPub } from './keypair';
import { boardState } from './marketBoard';
import { leftWords, placeName } from './marketList';
import type { Dot } from './marketSales';
import { eachOf, sellerKey, sellersOf, type ForSale, type Seller, type ShareTerms } from './marketShares';
import { spotIn } from './marketWay';
import { coinsOf, mojosIn, paysOn } from './pay';
import type { SaleSeen } from './shares';
import {
  SELL_DAYS, buy, deals, forgetDeal, isElsewhere, isFirst, lookForOwn, lookInto, lookUpBook, pastSales, sell, sharesNow, sharesStock, standing, takeBack, whyNone, whyNotBuy,
  type Deal, type Standing, type Stock,
} from './sharesHere';

// ── In words ─────────────────────────────────────────────────────────────────

const TXCH = { ticker: 'TXCH' } as const;
const coins = (mojos: number): string => coinsOf(mojos, paysOn() ?? TXCH);
/** Of what each comes to nobody has to see the last mojo. */
export const eachWords = (sale: Pick<ForSale, 'price' | 'shares'>): string => `${coins(Math.round(eachOf(sale) / 1e6) * 1e6)} EACH`;
const count = (shares: number): string => `${shares.toLocaleString('en-US')} SHARE${shares === 1 ? '' : 'S'}`;
export const saleWords = ({ shares, price }: Pick<ForSale, 'price' | 'shares'>): string => `${count(shares)} FOR ${coins(price)}`;
/** Shares that a page is about: what they are called, and what Chia knows them by. */
export type Shares = Pick<ShareTerms, 'company' | 'code' | 'asset'>;
export const titleWords = ({ company, code }: Pick<Shares, 'company' | 'code'>): string => `${company.toUpperCase()} · ${code}`;
const NOT_FIRST = (code: string): string => `NOT THE FIRST ${code}`;

/** Where a company is: the modules that it has, its own ones first, and the stations they are at as far as this game
 *  knows. */
export function officeWords({ owns, lent }: Pick<Company, 'owns' | 'lent'>): string {
  const all = [...new Map([...owns.filter(({ gone }) => !gone), ...lent.filter(({ on }) => on)].map(({ room, name }) => [room, name])).entries()].map(([room, name]) => {
    const at = spotIn(room);
    const station = at?.place.station ? placeName(at.place) : '';
    return `${name}${station && station !== name ? ` (${station})` : ''}`;
  });
  if (!all.length) return 'NONE';
  const more = all.length - 3;
  return `${all.slice(0, 3).join(', ')}${more > 0 ? ` AND ${more} MORE` : ''}`.toUpperCase();
}

/** What there is to say of a company at first sight. */
export function sellerWords(seller: Seller): string {
  const [cheapest] = seller.all;
  return [
    `FROM ${eachWords(cheapest)}`, isFirst(seller) === false ? NOT_FIRST(seller.code) : '',
    seller.known ? `MODULES: ${officeWords(seller.known)}` : `SAYS ${cheapest.name.toUpperCase()}`,
  ].filter(Boolean).join(' · ');
}

/** The line for all of them among the goods, or null where there are none. */
export function sharesLine(): { much: string; sub: string } | null {
  const all = sharesNow();
  if (!all.length) return isElsewhere() ? { much: 'SOME FOR SALE', sub: "ON CHIA'S TEST NETWORK" } : null;
  lookInto(all);
  const companies = sellersOf(all).length;
  return { much: `${all.reduce((sum, { shares }) => sum + shares, 0).toLocaleString('en-US')} FOR SALE`, sub: `OF ${companies === 1 ? 'ONE COMPANY' : `${companies} COMPANIES`} · YOU CAN BUY THEM FROM ANYWHERE` };
}

const STATES: Record<Deal['k'], Record<Standing, string>> = {
  sells: { open: 'OPEN', way: 'ON ITS WAY', done: 'SOLD', back: 'TAKEN BACK', ended: 'ENDED', lost: '' },
  buys: { open: '', way: 'ON ITS WAY', done: 'YOURS', back: '', ended: '', lost: 'NOT YOURS' },
};
/** Can somebody buy these of the player's just now? (Their node says for some minutes after the end that they are still
 *  open: somebody may have paid at the last moment.) */
const canGo = (deal: Deal, now: number): boolean => deal.k === 'sells' && standing(deal, now) === 'open' && deal.until > now;
/** Does it look as if somebody else had been faster than the player, or the seller? */
const isLate = ({ k, word, moving, got }: Deal): boolean => k === 'buys' && (word === 'landing' || (word === 'back' && moving === true)) && !got;
/** How it stands with something that the player sells, or bought. */
export function stateWords(deal: Deal, now = Date.now()): string {
  const how = standing(deal, now);
  if (isLate(deal)) return 'TOO LATE?';
  return STATES[deal.k][how === 'open' && !canGo(deal, now) ? 'ended' : how];
}
export function dealSays(deal: Deal, now = Date.now()): string {
  const how = standing(deal, now);
  const { word, back, shares, unheard } = deal;
  const noAnswer = (it: string): string => `YOUR NODE GAVE NO ANSWER. IT MAY HAVE ${it} ALL THE SAME: THIS PAGE SAYS SO IN SOME MINUTES.`;
  if (deal.k === 'sells') {
    if (how === 'way') {
      return word === 'landing' ? 'SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.' : unheard ? noAnswer('TAKEN THEM BACK')
        : `YOU TAKE THEM BACK. ${word === 'back' ? 'THAT TAKES SOME MINUTES.' : 'UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY THEM.'}`;
    }
    if (how === 'open') return !canGo(deal, now) ? 'THEIR TIME IS UP. IN SOME MINUTES YOUR NODE KNOWS WHETHER SOMEBODY PAID AT THE LAST MOMENT.' : back ? 'TAKING THEM BACK CAME TO NOTHING. TRY IT AGAIN.' : leftWords(deal.until, now);
    return how === 'done' ? 'THE TEST COINS ARE IN YOUR WALLET.' : 'THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE.';
  }
  if (isLate(deal)) return `${word === 'back' ? 'THE SELLER SEEMS TO HAVE TAKEN THEM BACK' : 'SOMEBODY ELSE SEEMS TO HAVE BEEN FIRST'}. THEN YOU PAID NOTHING. IN SOME MINUTES THAT IS CERTAIN.`;
  if (how === 'way') return unheard ? noAnswer('BOUGHT THEM') : 'YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.';
  if (how === 'done') return `${shares === 1 ? 'IT IS' : 'THEY ARE'} IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT ${shares === 1 ? 'IT IS' : 'THEY ARE'} YOURS.`;
  return `${word === 'paid' ? 'SOMEBODY ELSE WAS FIRST.' : word === 'back' ? 'THE SELLER TOOK THEM BACK.' : word === 'ended' ? 'THEIR TIME WAS UP.' : 'IT DID NOT GET THROUGH.'} YOU PAID NOTHING.`;
}

// ── What is asked before it is done ──────────────────────────────────────────

/** A button for something that the player's node is asked about first, and then the player: what it says, and the button
 *  that is a yes by then. */
function asker(words: string, yes: string, begin: () => Promise<Move>, { refresh, done }: { refresh: () => void; done?: (what: Done) => void }): Shown & { say: HTMLDivElement; forget(): void } {
  let [doing, sure, says]: [string, (() => Promise<Done>) | null, string] = ['', null, ''];
  let visit = 0;
  const run = async (step: () => Promise<Move>, what: string): Promise<void> => {
    const mine = (visit += 1);
    [doing, sure, says] = [what, null, ''];
    refresh();
    const move = await step().catch((): Move => ({ say: 'Something went wrong. Try it again.' }));
    if (visit !== mine) return;
    doing = '';
    if ('ask' in move) [sure, says] = [move.go, move.ask];
    else {
      says = move.say;
      if (move.isDone) done?.(move);
    }
    refresh();
  };
  const box = button(words, () => void (sure ? run(sure, 'ONE MOMENT...') : run(begin, 'ASKING YOUR NODE...')));
  const say = el('div', 'crtk-say');
  return {
    box, say,
    forget() {
      visit += 1;
      [doing, sure, says] = ['', null, ''];
    },
    show() {
      write(box, sure ? yes : words);
      box.disabled = doing !== '';
      write(say, (doing || says).toUpperCase());
      say.hidden = !say.textContent;
    },
  };
}

// ── The pages ────────────────────────────────────────────────────────────────

/** (Without a link to the board nobody can tell. The app says that above.) */
const isLinked = (): boolean => boardState() === 'live';
/** Why there is nothing here. `sold`: what that says of shares that were here. */
const noneWords = (sold = 'NOBODY SELLS SHARES NOW.'): string =>
  (!paysOn() ? `SHARES ARE ON CHIA'S TEST NETWORK, AND YOUR NODE IS NOT.${isElsewhere() ? ' SOMEBODY SELLS SOME THERE.' : ''}` : isLinked() ? sold : '');

/** The companies. */
export function sellersPage({ open, back }: { open: (key: string) => void; back: () => void }): Page {
  const list = listOf(sellerKey, (seller: Seller) => {
    const [name, much, sub] = [el('b'), el('span'), el('span', 'sub')];
    const box = button('', () => open(sellerKey(seller)), 'crtk-item');
    box.append(name, much, sub);
    return {
      box,
      show(one) {
        write(name, titleWords(one));
        write(much, `${one.shares.toLocaleString('en-US')} FOR SALE`);
        write(sub, sellerWords(one));
      },
    };
  });
  const none = el('div', 'crtk-line');
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), el('span', 'crtk-head', 'SHARES OF COMPANIES')), list.box, none);
  return {
    box,
    show() {
      const all = sellersOf(sharesNow());
      list.show(all);
      write(none, all.length ? '' : noneWords());
      lookInto(all.flatMap((seller) => seller.all));
    },
  };
}

/** Whose they are, as its book has it. */
export function companyFacts(company: Company, now = Date.now()): [string, string][] {
  const { founder, names, chia, managers, shares } = company;
  const called = (who: string): string => (names.get(who) ?? 'Clone').toUpperCase();
  const whose = managers.filter(({ who }) => managerOf(company, who, now)).map(({ who }) => called(who));
  // (The first of them has the most: that is what decides whether a few shares have a say.)
  const [most] = shares;
  return [
    ['FOUNDER', whoWords(founder, names.get(founder) ?? 'Clone')],
    ['SHORT NAME', chia!.isFirst ? chia!.code : `${chia!.code}, BUT ${NOT_FIRST(chia!.code)}`],
    ['ON CHIA', `SINCE ${dayWords(chia!.at).toUpperCase()}`],
    ['MODULES', officeWords(company)],
    ['MOST SHARES', most ? `${called(most[0])}, ${most[1]} OF ${SHARES}` : 'NOBODY SAYS WHO HAS THEM'],
    ['MANAGERS', whose.length ? whose.slice(0, 5).join(', ') : 'NONE'],
  ];
}

/** The little chart icon: what these went for so far. */
function pastButton(of: () => Shares | undefined, open: (of: Shares) => void, words = ''): HTMLButtonElement {
  const b = button(words, () => {
    const shares = of();
    if (shares) open(shares);
  }, words ? 'crtd-btn crtk-past' : 'crtk-past');
  b.prepend(chartIcon());
  b.title = 'PAST PRICES';
  if (!words) b.setAttribute('aria-label', 'PAST PRICES OF THESE SHARES');
  return b;
}

/** What is for sale of one of them. `past`: see what its shares went for. */
export function sellerPage(key: string, { open, back, refresh, past }: { open: (text: string) => void; back: () => void; refresh: () => void; past: (of: Shares) => void }): Page {
  let of = sellersOf(sharesNow()).find((seller) => sellerKey(seller) === key);
  /** (Its name may become better known while it is open: so it goes by its shares.) */
  const look = (): Seller | undefined => {
    const all = sellersOf(sharesNow());
    const one = all.find((seller) => sellerKey(seller) === key) ?? all.find(({ co, asset, known }) => known && co === of?.co && asset === of.asset);
    of = one ?? of;
    return one;
  };
  const [head, facts, against, said, none] = [el('div', 'crtk-head'), factsOf(), el('div', 'crtk-say'), el('div', 'crtk-line'), el('div', 'crtk-line')];
  const find = button('LOOK UP ITS BOOK', () => {
    if (of) lookUpBook(of);
    refresh();
  });
  const list = listOf(({ text }: ForSale) => text, ({ text }) => {
    const [deal, each, sub] = [el('b'), el('span'), el('span', 'sub')];
    const box = button('', () => open(text), 'crtk-item');
    box.append(deal, each, sub);
    return {
      box,
      show(one) {
        write(deal, saleWords(one));
        write(each, eachWords(one));
        write(sub, [one.who === getIdentityPub() ? 'YOURS' : one.name.toUpperCase(), leftWords(one.until, Date.now()), one.isRead ? '' : 'YOUR NODE READS IT...'].filter(Boolean).join(' · '));
      },
    };
  });
  const prices = pastButton(() => of, past);
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), head, prices), facts.box, against, said, line(find), list.box, none);
  return {
    box,
    show() {
      const seller = look();
      const company = of?.known ?? null;
      write(head, of ? titleWords(of) : 'SHARES');
      facts.box.hidden = !of;
      if (of) facts.show(company ? companyFacts(company) : [['SHORT NAME', `${of.code}${isFirst(of) === false ? `, BUT ${NOT_FIRST(of.code)}` : ''}`], ['SAYS', of.all[0] ? whoWords(of.all[0].who, of.all[0].name) : '']]);
      write(against, company ? company.doubts.map((doubt) => doubtWords(company, doubt)).join(' ').toUpperCase() : '');
      against.hidden = !against.textContent;
      const isHere = !!of && companyBook(of.co) !== null;
      const isLooking = !!of && lookedFor().includes(of.co);
      write(said, !of || company ? '' : isHere ? 'ITS BOOK IS HERE. HOW ITS SHARES STAND IS BEING READ FROM CHIA...' : isLooking ? 'LOOKING FOR ITS BOOK. IT COMES ONCE SOMEBODY WHO HAS IT PLAYS AT THE SAME TIME AS YOU.' : 'WHOSE SHARES THESE ARE IS IN THE BOOK OF THE COMPANY. LOOK THAT UP BEFORE YOU BUY ANY.');
      said.hidden = !said.textContent;
      find.hidden = !of || isHere;
      find.disabled = isLooking;
      prices.hidden = !of || !paysOn();
      list.show(seller?.all ?? []);
      write(none, seller ? '' : noneWords('NONE OF ITS SHARES ARE FOR SALE ANY MORE.'));
      lookInto(seller?.all ?? []);
    },
  };
}

/** Some of them, by what the seller signed: all there is to say, and BUY. */
export function salePage(text: string, { back, refresh, mine }: { back: () => void; refresh: () => void; mine: () => void }): Page {
  let of = sharesNow().find((sale) => sale.text === text);
  const [head, facts, how] = [el('div', 'crtk-head'), factsOf(), el('div', 'crtk-say')];
  const buying = asker('BUY', 'YES, BUY THEM', async () => (of ? buy(of) : { say: 'They are not for sale any more.' }), { refresh });
  const block = blockButton(() => of?.who, back, refresh);
  const toMine = button('SEE MINE', mine);
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), head), facts.box, how, buying.say, line(buying.box, toMine, block.box));
  return {
    box,
    show() {
      const sale = sharesNow().find((one) => one.text === text) ?? (isLinked() ? undefined : of);
      of = sale ?? of;
      const deal = deals().find((one) => one.text === text);
      const stands = deal && standing(deal);
      const isMine = (deal && stands !== 'lost') || of?.who === getIdentityPub();
      if (!sale || (deal && stands === 'way')) buying.forget(); // (the line above says it)
      write(head, of ? saleWords(of) : 'NOT FOR SALE ANY MORE');
      facts.box.hidden = !of;
      if (of) {
        const { company, code, who, name, until } = of;
        facts.show([['EACH', eachWords(of).replace(/ EACH$/, '')], ['COMPANY', titleWords({ company, code })], ['SELLER', who === getIdentityPub() ? 'YOU' : whoWords(who, name)], ['UP FOR', leftWords(until, Date.now())]]);
      }
      write(how, howToBuy(of, sale !== undefined, deal));
      buying.box.hidden = isMine || !sale || whyNotBuy(sale.co, sale.asset) !== null;
      toMine.hidden = !isMine;
      block.box.hidden = isMine || !of;
      buying.show();
      block.show();
      lookInto(of ? [of] : []);
    },
  };
}
export function howToBuy(sale: ForSale | undefined, isUp: boolean, deal: Deal | undefined, now = Date.now()): string {
  const how = deal && standing(deal, now);
  if (deal?.k === 'buys' && (how !== 'lost' || !isUp)) return `${how === 'lost' ? 'YOU DID NOT GET THEM. ' : ''}${dealSays(deal, now)}`;
  if (deal?.k === 'sells' && !canGo(deal, now)) return `${stateWords(deal, now)}. ${dealSays(deal, now)}`;
  if (deal?.k === 'sells' || sale?.who === getIdentityPub()) return 'THESE ARE YOURS. YOU CAN TAKE THEM BACK UNDER MINE.';
  if (!sale || !isUp) return 'SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP.';
  return whyNotBuy(sale.co, sale.asset)?.toUpperCase()
    ?? `YOU PAY AND HAVE THEM IN THE SAME MOMENT, FROM WHEREVER YOU ARE. EACH OF THE ${SHARES} SHARES IS A VOTE IN THE COMPANY. NONE OF THEM OPENS A DOOR, OR PAYS ANYTHING OUT.`;
}

// ── What they went for ───────────────────────────────────────────────────────

const MOJOS = 1e12;
/** The sales as the chart shows them: in test coins, for each share. (Two in the same block can be alike.) */
export function sharesDots(sales: readonly SaleSeen[]): Dot[] {
  const alike = new Map<string, number>();
  return sales.map(({ height, at, units, price }) => {
    const what = `${height}:${units}:${price}`;
    const nth = alike.get(what) ?? 0;
    alike.set(what, nth + 1);
    const [shares, cost] = [units / UNITS, price / MOJOS];
    return { key: `${what}:${nth}`, at, units: shares, cost, each: cost / shares };
  });
}

/** What some shares went for so far, as Chia has it. */
export function sharesPastPage(of: Shares, { back, refresh }: { back: () => void; refresh: () => void }): Page {
  const sales = salesPart(refresh, [1, 10, SHARES]);
  const none = el('div', 'crtk-line');
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), el('div', 'crtk-head', `${titleWords(of)}: PAST PRICES`)), ...sales.boxes, none);
  return {
    box,
    show() {
      const past = pastSales(of.asset);
      const isDrawn = sales.show(sharesDots(past?.sales ?? []), {
        deal: ({ units, cost }) => `${count(units)} FOR ${coins(cost * MOJOS)}`,
        unit: (per) => `TEST COINS FOR ${per === 1 ? 'A SHARE' : per === SHARES ? `ALL ${SHARES} SHARES` : `EACH ${count(per)}`}`,
      }, Date.now());
      if (!past) write(none, whyNone('past').toUpperCase() || 'LOOKING ON CHIA...');
      else if (isDrawn) write(none, `${past.isMore ? 'THERE MAY BE MORE THAN THESE. ' : ''}THAT IS WHAT WAS PAID ON CHIA. ANYBODY CAN BUY THEIR OWN SHARES, SO LOOK AT MORE THAN ONE SALE.`);
      else write(none, 'NONE OF THESE SHARES WERE SOLD FOR TEST COINS YET.');
    },
  };
}

// ── SELL ─────────────────────────────────────────────────────────────────────

/** How many of them one can sell, on a button. */
export const stockWords = ({ company, units, free }: Stock): string => {
  const [has, can] = [units, free].map((n) => Math.floor(n / UNITS));
  return `${can.toLocaleString('en-US')}${can < has ? ` OF ${has.toLocaleString('en-US')}` : ''} ${company.chia!.code}`;
};

/** What one fills in to sell some. It stays while they look at something else. */
export interface SharesDraft {
  co: string;
  shares: string;
  each: string;
  days: number;
}
export const newSharesDraft = (): SharesDraft => ({ co: '', shares: '', each: '', days: 3 });

/** What is wrong with it, or what it comes to. */
export function draftWords({ co, shares, each }: SharesDraft, stock: readonly Stock[]): { say: string; isFine: boolean } {
  const of = stock.find(({ company }) => company.id === co);
  if (!of) return { say: 'PICK THE COMPANY.', isFine: false };
  const n = /^\s*\d{1,3}\s*$/.test(shares) ? Number(shares) : 0;
  if (n < 1) return { say: 'SAY HOW MANY, IN WHOLE SHARES.', isFine: false };
  if (n > of.free / UNITS) return { say: `YOU CAN SELL ${count(Math.floor(of.free / UNITS))} AT MOST NOW.`, isFine: false };
  const mojos = mojosIn(each);
  if (!mojos) return { say: 'SAY WHAT YOU ASK FOR EACH, LIKE 0.02.', isFine: false };
  return { say: `${saleWords({ shares: n, price: n * mojos })}, WHICH IS ${coins(mojos)} EACH.`, isFine: true };
}

/** The part of SELL that is about shares. `draft`: what is filled in; `done`: they are up. */
export function sellSharesPart(draft: SharesDraft, { refresh, done, past }: { refresh: () => void; done: () => void; past: (of: Shares) => void }): Page {
  const [looks, fields] = [el('div', 'crtk-line'), el('div', 'crtk')];
  const selling = asker('LIST THEM', 'YES, SELL THEM', () => sell(draft.co, Number(draft.shares), mojosIn(draft.each) ?? 0, draft.days), { refresh, done });
  const pick = listOf(({ company }: Stock) => company.id, (made: Stock) => {
    const b = button('', () => {
      draft.co = made.company.id;
      selling.forget();
      refresh();
    });
    return {
      box: b,
      show(one) {
        write(b, stockWords(one));
        b.title = one.company.name;
        b.classList.toggle('on', one.company.id === draft.co);
      },
    };
  });
  pick.box.className = 'crtk-row';
  let of: Stock | undefined;
  const prices = pastButton(() => of && { company: of.company.name, code: of.company.chia!.code, asset: of.company.chia!.asset }, past, 'PAST PRICES');
  const field = (name: string, key: 'shares' | 'each', mode: 'numeric' | 'decimal') => {
    const [input, label] = [el('input'), button(name, () => { input.focus(); input.select(); })];
    input.inputMode = mode;
    input.maxLength = 20;
    input.autocomplete = 'off';
    input.value = draft[key];
    input.setAttribute('aria-label', name);
    input.addEventListener('input', () => {
      draft[key] = input.value;
      selling.forget();
      refresh();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      label.focus({ preventScroll: true });
    });
    return line(label, input, key === 'each' ? prices : null);
  };
  const days = SELL_DAYS.map((n) => ({ n, b: button(`${n} DAY${n === 1 ? '' : 'S'}`, () => { draft.days = n; selling.forget(); refresh(); }) }));
  const [name, say] = [el('div', 'crtk-line'), el('div', 'crtk-say')];
  fields.append(name, field('HOW MANY', 'shares', 'numeric'), field('TEST COINS FOR EACH', 'each', 'decimal'), line(...days.map(({ b }) => b)), say, selling.say, line(selling.box));
  const box = el('div', 'crtk');
  box.append(looks, pick.box, fields);
  return {
    box,
    show() {
      const stock = paysOn() ? sharesStock() : [];
      write(looks, !paysOn() ? noneWords() : !stock ? whyNone('stock').toUpperCase() || 'LOOKING INTO YOUR WALLET...' : stock.length ? 'THE SHARES IN YOUR WALLET:' : 'THERE ARE NO SHARES IN YOUR WALLET. FOUND A COMPANY UNDER VENTURES ON YOUR PHONE, AND PUT ITS SHARES ON CHIA.');
      pick.show(stock ?? []);
      if (stock?.length === 1 && !draft.co) draft.co = stock[0].company.id;
      of = stock?.find(({ company }) => company.id === draft.co);
      fields.hidden = !of;
      write(name, of ? `OF ${of.company.name.toUpperCase()}:` : '');
      for (const { n, b } of days) b.classList.toggle('on', n === draft.days);
      const { say: words, isFine } = draftWords(draft, stock ?? []);
      selling.show();
      write(say, words);
      say.hidden = !selling.say.hidden;
      selling.box.disabled ||= !isFine;
    },
  };
}

// ── MINE ─────────────────────────────────────────────────────────────────────

/** What they sold and bought: a line for each. `show` says how many there are. */
export function dealsPart({ refresh }: { refresh: () => void }): { box: HTMLElement; show(): number } {
  const list = listOf(({ text }: Deal) => text, (made) => {
    let deal = made;
    const [what, how, sub] = [el('b'), el('span'), el('span', 'sub')];
    const taking = asker('TAKE BACK', 'YES, TAKE THEM BACK', () => takeBack(deal), { refresh });
    const off = button('OFF THIS LIST', () => {
      forgetDeal(deal.text);
      refresh();
    });
    const row = el('div', 'crtk-item');
    row.append(what, how, sub, taking.say, line(taking.box, off));
    return {
      box: row,
      show(one) {
        deal = one;
        const now = Date.now();
        write(what, `${one.k === 'buys' ? 'BOUGHT: ' : ''}${saleWords(one)}`);
        write(how, stateWords(one, now));
        write(sub, `${titleWords(one)} · ${dealSays(one, now)}`);
        if (!canGo(one, now)) taking.forget(); // (the line above says what comes of it)
        taking.show();
        taking.box.hidden = !canGo(one, now);
        off.hidden = one.over === undefined;
      },
    };
  });
  const head = el('div', 'crtk-line', 'SHARES OF COMPANIES:');
  const box = el('div', 'crtk');
  box.append(head, list.box);
  return {
    box,
    show() {
      lookForOwn();
      const all = deals();
      list.show(all);
      box.hidden = all.length === 0;
      return all.length;
    },
  };
}
