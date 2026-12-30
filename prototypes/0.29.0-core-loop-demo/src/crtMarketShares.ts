/**
 * 📜 SHARES on the MARKET app (crtMarketApp.ts): the companies that shares are for sale of, then what is for sale of one,
 * the cheapest first, and one of these with a button to buy it. They are one line among the GOODS. The player puts up
 * theirs under SELL, and sees under MINE what became of all that they sold and bought (sharesHere.ts). The little chart
 * icon opens what the shares of a company went for so far.
 *
 * Shares are paid with test coins, and one can buy them from anywhere: both change hands on Chia in the same moment. A
 * seller can let buyers take a part of what they sell. Then a buyer says how many, and MINE says how many are left.
 * Which company they are of is in the company's own book. Until the player's game has that, they can have it looked up
 * here, and nothing can be bought.
 *
 * Whoever sells some can have them shown OUTSIDE THE GAME as well (crtMarketOutside.ts), and what is for sale there is
 * among the others here.
 *
 * Pinned by crtMarketShares.test.ts.
 */

import { doubtWords } from './companyView';
import { SHARES, managerOf, type Company } from './companyBook';
import { companyBook, dayWords, lookedFor } from './companyBooks';
import type { Done, Move } from './companyMoves';
import { UNITS } from './companyOnChia';
import { splashWords, toldWords } from './crtMarketOutside';
import { button, choiceOf, el, factsOf, line, listOf, numberField, write, type Page } from './crtMarketParts';
import { chartIcon, salesPart } from './crtMarketPrices';
import { blockButton, whoWords, type Shown } from './crtMarketWho';
import { getIdentityPub } from './keypair';
import { boardState } from './marketBoard';
import { leftWords, placeName } from './marketList';
import type { Dot } from './marketSales';
import { canBuy, costOf, eachOf, sellerKey, sellersOf, type ForSale, type Seller, type ShareTerms } from './marketShares';
import { spotIn } from './marketWay';
import { coinsOf, mojosIn, paysOn } from './pay';
import type { SaleSeen } from './shares';
import {
  SELL_DAYS, buy, canGo, choiceWords, dealKey, deals, forgetDeal, hideOutside, isElsewhere, isFirst, lookForOwn, lookInto, lookUpBook, pastSales, sell, sharesNow, sharesStock, showOutside,
  standing, takeBack, whyNone, whyNotBuy,
  type Deal, type Standing, type Stock,
} from './sharesHere';
import { shownOutside, splashNow } from './sharesOutside';

// ── In words ─────────────────────────────────────────────────────────────────

const TXCH = { ticker: 'TXCH' } as const;
const coins = (mojos: number): string => coinsOf(mojos, paysOn() ?? TXCH);
/** Of what each comes to nobody has to see the last mojo. */
export const eachWords = (sale: Pick<ForSale, 'price' | 'shares'>): string => `${coins(Math.round(eachOf(sale) / 1e6) * 1e6)} EACH`;
const count = (shares: number): string => `${shares.toLocaleString('en-US')} SHARE${shares === 1 ? '' : 'S'}`;
export const saleWords = ({ shares, price }: Pick<ForSale, 'price' | 'shares'>): string => `${count(shares)} FOR ${coins(price)}`;
/** …of what is left of them. */
const leftWordsOf = (sale: ForSale): string => saleWords({ shares: sale.left, price: costOf(sale.left, sale) });
/** Can somebody take a part of these, and leave the others for somebody else? */
const isInParts = ({ left, least }: Pick<ForSale, 'left' | 'least'>): boolean => least !== undefined && 2 * least <= left;
/** (As with goods: marketList.ts partsWords.) */
export const partsWords = (sale: Pick<ForSale, 'left' | 'least'>): string => (isInParts(sale) ? `ALSO IN PARTS, FROM ${count(sale.least!)} ON` : 'ONLY ALL AT ONCE');
/** Shares that a page is about: what they are called, and what Chia knows them by. */
export type Shares = Pick<ShareTerms, 'company' | 'code' | 'asset'>;
export const titleWords = ({ company, code }: Pick<Shares, 'company' | 'code'>): string => [company.toUpperCase(), code].filter(Boolean).join(' · ');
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
  lookInto(all); // (their node may have to look at something first, before there is anything to see)
  if (!all.length) return isElsewhere() ? { much: 'SOME FOR SALE', sub: "ON CHIA'S TEST NETWORK" } : null;
  const companies = sellersOf(all).length;
  return { much: `${all.reduce((sum, { left }) => sum + left, 0).toLocaleString('en-US')} FOR SALE`, sub: `OF ${companies === 1 ? 'ONE COMPANY' : `${companies} COMPANIES`} · YOU CAN BUY THEM FROM ANYWHERE` };
}

const STATES: Record<Deal['k'], Record<Standing, string>> = {
  sells: { open: 'OPEN', way: 'ON ITS WAY', done: 'SOLD', back: 'TAKEN BACK', ended: 'ENDED', rest: 'TIME IS UP', lost: '' },
  buys: { open: '', way: 'ON ITS WAY', done: 'YOURS', back: '', ended: '', rest: '', lost: 'NOT YOURS' },
};
const canTakeBack = (deal: Deal, now: number): boolean => canGo(deal, now) || standing(deal, now) === 'rest';
/** Does it look as if somebody else had been faster than the player, or the seller? */
const isLate = ({ k, word, moving, got }: Deal): boolean => k === 'buys' && (word === 'landing' || (word === 'back' && moving === true)) && !got;
/** Did somebody buy some of these? */
const isPartly = ({ shares, left = shares }: Deal): boolean => left < shares;
/** How it stands with something that the player sells, or bought. */
export function stateWords(deal: Deal, now = Date.now()): string {
  const how = standing(deal, now);
  if (how === 'open' && canGo(deal, now) && isPartly(deal)) return 'PARTLY SOLD';
  if (isLate(deal)) return 'TOO LATE?';
  return STATES[deal.k][how === 'open' && !canGo(deal, now) ? 'ended' : how];
}
export function dealSays(deal: Deal, now = Date.now()): string {
  const how = standing(deal, now);
  const { word, back, shares, left = shares, unheard } = deal;
  const noAnswer = (it: string): string => `YOUR NODE GAVE NO ANSWER. IT MAY HAVE ${it} ALL THE SAME: THIS PAGE SAYS SO IN SOME MINUTES.`;
  if (deal.k === 'sells') {
    const them = isPartly(deal) ? 'THE REST' : 'THEM';
    const sold = isPartly(deal) ? `SOLD: ${(shares - left).toLocaleString('en-US')} OF ${shares}. ` : '';
    const again = back ? `TAKING ${them} BACK CAME TO NOTHING. TRY IT AGAIN.` : '';
    if (how === 'way') {
      return word === 'landing' ? 'SOMEBODY HAS PAID. IT TAKES A FEW MINUTES UNTIL CHIA HAS IT FOR GOOD.' : unheard ? noAnswer(`TAKEN ${them} BACK`)
        : `YOU TAKE ${them} BACK. ${word === 'ended' || word === 'back' ? 'THAT TAKES SOME MINUTES.' : `UNTIL CHIA HAS THAT, SOMEBODY CAN STILL BUY ${sold ? 'SOME OF THEM' : 'THEM'}.`}`;
    }
    if (how === 'rest') return `${sold}${again || 'TAKE THE REST BACK: UNTIL THEN IT HAS NO VOTE.'}`;
    if (how === 'open' && !canGo(deal, now)) return 'THEIR TIME IS UP. IN SOME MINUTES YOUR NODE KNOWS WHETHER SOMEBODY PAID AT THE LAST MOMENT.';
    if (how === 'open') return `${sold}${again || `${sold ? 'THE REST HAS NO VOTE UNTIL IT IS SOLD, OR YOU TAKE IT BACK. ' : ''}${leftWords(deal.until, now)}`}`;
    return how === 'done' ? 'THE TEST COINS ARE IN YOUR WALLET.' : sold ? `${sold}THE REST IS IN YOUR WALLET, AND NOT FOR SALE ANY MORE.` : 'THEY ARE IN YOUR WALLET, AND NOT FOR SALE ANY MORE.';
  }
  if (isLate(deal)) return `${word === 'back' ? 'THE SELLER SEEMS TO HAVE TAKEN THEM BACK' : 'SOMEBODY ELSE SEEMS TO HAVE BEEN FIRST'}. THEN YOU PAID NOTHING. IN SOME MINUTES THAT IS CERTAIN.`;
  if (how === 'way') return unheard ? noAnswer('BOUGHT THEM') : 'YOU PAID, AND THEY ARE ON THEIR WAY TO YOUR WALLET. THAT TAKES SOME MINUTES.';
  if (how === 'done') return `${shares === 1 ? 'IT IS' : 'THEY ARE'} IN YOUR WALLET. FOR A VOTE, SAY UNDER VENTURES ON YOUR PHONE THAT ${shares === 1 ? 'IT IS' : 'THEY ARE'} YOURS.`;
  return `${word === 'paid' ? 'SOMEBODY ELSE WAS FIRST.' : word === 'back' ? 'THE SELLER TOOK THEM BACK.' : word === 'ended' ? 'THEIR TIME WAS UP.' : 'IT DID NOT GET THROUGH.'} YOU PAID NOTHING.`;
}

// ── What is asked before it is done ──────────────────────────────────────────

/** A button for something that the player's node is asked about first, and then the player: what it says, and the button
 *  that is a yes by then. */
function asker(words: string, yes: string, begin: () => Promise<Move>, { refresh, done }: { refresh: () => void; done?: (what: Done) => void }): Shown & { say: HTMLDivElement; isAsking(): boolean; forget(): void } {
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
    if (sure) box.scrollIntoView({ block: 'nearest' }); // (on a small screen the question pushes it off the end)
  };
  const box = button(words, () => void (sure ? run(sure, 'ONE MOMENT...') : run(begin, 'ASKING YOUR NODE...')));
  const say = el('div', 'crtk-say');
  return {
    box, say, isAsking: () => sure !== null || doing !== '',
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

/** The companies. `outside`: see how it is with those outside of the game. */
export function sellersPage({ open, back, outside }: { open: (key: string) => void; back: () => void; outside: () => void }): Page {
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
  box.append(line(button('◂ BACK', back), el('span', 'crtk-head', 'SHARES OF COMPANIES')), list.box, none, line(button('OUTSIDE THE GAME', outside)));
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

/** Who sells these. */
const sellerOf = ({ who, name, isOutside }: ForSale): string => (isOutside ? 'SOMEBODY OUTSIDE THE GAME' : who === getIdentityPub() ? 'YOU' : whoWords(who, name));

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
        write(deal, leftWordsOf(one));
        write(each, eachWords(one));
        write(sub, [
          one.isOutside ? 'OUTSIDE THE GAME' : one.who === getIdentityPub() ? 'YOURS' : one.name.toUpperCase(), leftWords(one.until, Date.now()), isInParts(one) ? partsWords(one) : '', one.isRead ? '' : 'YOUR NODE READS IT...',
        ].filter(Boolean).join(' · '));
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

/** Some of them, by what the seller signed: all there is to say, and BUY, for as many as the player says. */
export function salePage(text: string, { back, refresh, mine }: { back: () => void; refresh: () => void; mine: () => void }): Page {
  let of = sharesNow().find((sale) => sale.text === text);
  /** How many of them, as it is filled in: the fewest that go, until the player says. */
  let some: string | null = null;
  const wanted = (sale: ForSale): string => (isInParts(sale) ? some ?? String(sale.least) : String(sale.left));
  /** …when it was shown last: the player was asked about so many. */
  let shown = '';
  const [head, facts, how] = [el('div', 'crtk-head'), factsOf(), el('div', 'crtk-say')];
  const buying = asker('BUY', 'YES, BUY THEM', async () => (of ? buy(of, Number(wanted(of))) : { say: 'They are not for sale any more.' }), {
    refresh, done: () => { some = null; }, // (that many are theirs now)
  });
  const pick = (many: string): void => {
    some = many;
    refresh();
  };
  const many = numberField('HOW MANY', () => (of ? wanted(of) : ''), pick);
  const every = button('ALL', () => { if (of) pick(String(of.left)); });
  const [comes, choice] = [el('div', 'crtk-say'), line(many.label, many.input, every)];
  const block = blockButton(() => of?.who, back, refresh);
  const toMine = button('SEE MINE', mine);
  const box = el('div', 'crtk');
  box.append(line(button('◂ BACK', back), head), facts.box, how, choice, comes, buying.say, line(buying.box, toMine, block.box));
  return {
    box,
    show() {
      const sale = sharesNow().find((one) => one.text === text) ?? (isLinked() ? undefined : of);
      of = sale ?? of;
      // (The last one first: out of a lot they may have bought before.)
      const ours = deals().filter((one) => one.text === text);
      const [deal] = ours;
      const isTheirs = of?.who === getIdentityPub();
      const now = Date.now();
      const canGet = !isTheirs && sale !== undefined && whyNotBuy(sale.co, sale.asset) === null && !holdsUp(sale, deal, now);
      const picked = sale ? wanted(sale) : '';
      const isFine = canGet && canBuy(Number(picked), sale);
      if (!isFine || picked !== shown) buying.forget(); // (the lines above say why, or it is another question now)
      shown = picked;
      write(head, of ? leftWordsOf(of) : 'NOT FOR SALE ANY MORE');
      facts.box.hidden = !of;
      if (of) {
        const { company, code, until } = of;
        facts.show([
          ['EACH', eachWords(of).replace(/ EACH$/, '')], ['PARTS', partsWords(of)], ['COMPANY', titleWords({ company, code })],
          ['SELLER', sellerOf(of)], ['UP FOR', leftWords(until, now)],
        ]);
      }
      write(how, howToBuy(of, sale !== undefined, deal, now, ours.reduce((sum, { shares, got }) => sum + (got ? shares : 0), 0)));
      choice.hidden = comes.hidden = !canGet || !isInParts(sale);
      if (!choice.hidden) {
        const n = Number(picked);
        many.show();
        write(comes, isFine ? `${saleWords({ shares: n, price: costOf(n, sale!) })}.` : choiceWords(sale!).toUpperCase());
      }
      buying.box.hidden = !canGet;
      toMine.hidden = !isTheirs && (!deal || standing(deal, now) === 'lost');
      block.box.hidden = !toMine.hidden || !of || of.isOutside === true;
      buying.show();
      buying.box.disabled ||= !isFine;
      comes.hidden ||= !buying.say.hidden;
      block.show();
      lookInto(of ? [of] : []);
    },
  };
}
/** Is there nothing to buy for the player just now, as they sell these themselves, or have bought them? (Out of a lot they
 *  can buy again, once Chia has the first of it.) */
function holdsUp(sale: ForSale, deal: Deal | undefined, now: number): boolean {
  const how = deal && standing(deal, now);
  return how !== undefined && how !== 'lost' && !(sale.least !== undefined && (how === 'done' || deal!.word === 'landing'));
}
/** `has`: so many of them are the player's already. */
export function howToBuy(sale: ForSale | undefined, isUp: boolean, deal: Deal | undefined, now = Date.now(), has = 0): string {
  const how = deal && standing(deal, now);
  if (deal?.k === 'buys' && (!sale || !isUp || holdsUp(sale, deal, now))) return `${how === 'lost' ? 'YOU DID NOT GET THEM. ' : ''}${dealSays(deal, now)}`;
  if (deal?.k === 'sells' && !canGo(deal, now)) return `${stateWords(deal, now)}. ${dealSays(deal, now)}`;
  if (deal?.k === 'sells' || sale?.who === getIdentityPub()) return 'THESE ARE YOURS. YOU CAN TAKE THEM BACK UNDER MINE.';
  if (!sale || !isUp) return 'SOMEBODY BOUGHT THEM, THE SELLER TOOK THEM BACK, OR THEIR TIME IS UP.';
  return whyNotBuy(sale.co, sale.asset)?.toUpperCase()
    ?? `${has ? `YOU BOUGHT ${has} OF THESE. ` : ''}YOU PAY AND HAVE THEM IN THE SAME MOMENT, FROM WHEREVER YOU ARE. EACH OF THE ${SHARES} SHARES IS A VOTE IN THE COMPANY. NONE OF THEM OPENS A DOOR, OR PAYS ANYTHING OUT.`;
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
  /** Can a buyer take a part of them, and how many at least? */
  inParts: boolean;
  least: string;
  days: number;
  /** Are they shown outside of the game as well? */
  outside: boolean;
}
export const newSharesDraft = (): SharesDraft => ({ co: '', shares: '', each: '', inParts: false, least: '', days: 3, outside: false });
const wholeOf = (text: string): number => (/^\s*\d{1,3}\s*$/.test(text) ? Number(text) : 0);
/** (A buyer takes one at least, unless the seller says more.) */
const leastOf = ({ inParts, least }: SharesDraft): number | undefined => (!inParts ? undefined : least.trim() === '' ? 1 : wholeOf(least));

/** What is wrong with it, or what it comes to. */
export function draftWords(draft: SharesDraft, stock: readonly Stock[]): { say: string; isFine: boolean } {
  const { co, shares, each } = draft;
  const of = stock.find(({ company }) => company.id === co);
  const wrong = (say: string) => ({ say, isFine: false });
  if (!of) return wrong('PICK THE COMPANY.');
  const n = wholeOf(shares);
  if (n < 1) return wrong('SAY HOW MANY, IN WHOLE SHARES.');
  if (n > of.free / UNITS) return wrong(`YOU CAN SELL ${count(Math.floor(of.free / UNITS))} AT MOST NOW.`);
  const mojos = mojosIn(each);
  if (!mojos) return wrong('SAY WHAT YOU ASK FOR EACH, LIKE 0.02.');
  const least = leastOf(draft);
  if (least === 0) return wrong('SAY HOW MANY A BUYER HAS TO TAKE AT LEAST, IN WHOLE SHARES.');
  if (least !== undefined && 2 * least > n) return wrong(n === 1 ? 'A SINGLE SHARE GOES ONLY AT ONCE.' : `THEY GO IN PARTS ONLY IF A BUYER CAN TAKE ${Math.floor(n / 2)} OR FEWER.`);
  return { say: `${saleWords({ shares: n, price: n * mojos })}, WHICH IS ${coins(mojos)} EACH.${least === undefined ? '' : ` ${partsWords({ left: n, least })}.`}`, isFine: true };
}

/** The part of SELL that is about shares. `draft`: what is filled in; `done`: they are up; `outside`: see how it is with
 *  those outside of the game. */
export function sellSharesPart(draft: SharesDraft, { refresh, done, past, outside }: { refresh: () => void; done: () => void; past: (of: Shares) => void; outside: () => void }): Page {
  const [looks, fields] = [el('div', 'crtk-line'), el('div', 'crtk')];
  const selling = asker('LIST THEM', 'YES, SELL THEM', () => sell(draft.co, Number(draft.shares), mojosIn(draft.each) ?? 0, draft.days, leastOf(draft), draft.outside), { refresh, done });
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
  const fill = (by: Partial<SharesDraft>): void => {
    Object.assign(draft, by);
    selling.forget();
    refresh();
  };
  const [many, each, least] = [
    numberField('HOW MANY', () => draft.shares, (shares) => fill({ shares })),
    numberField('TEST COINS FOR EACH', () => draft.each, (each) => fill({ each }), { mode: 'decimal', most: 20 }),
    numberField('AT LEAST', () => draft.least, (least) => fill({ least })),
  ];
  const parts = choiceOf([true, false], (inParts) => (inParts ? 'ALSO IN PARTS' : 'ONLY ALL AT ONCE'), () => draft.inParts, (inParts) => fill({ inParts }));
  const days = choiceOf(SELL_DAYS, (n) => `${n} DAY${n === 1 ? '' : 'S'}`, () => draft.days, (days) => fill({ days }));
  const where = choiceOf([false, true], (is) => (is ? 'SHOW OUTSIDE THE GAME' : 'ONLY IN THE GAME'), () => draft.outside, (is) => fill({ outside: is }));
  const [name, say, atLeast, splash] = [el('div', 'crtk-line'), el('div', 'crtk-say'), line(least.label, least.input), el('div', 'crtk-line')];
  fields.append(name, line(many.label, many.input), line(each.label, each.input, prices), parts.box, atLeast, days.box, where.box, splash, say, selling.say, line(selling.box));
  const box = el('div', 'crtk');
  box.append(looks, pick.box, fields, line(button('HOW SELLING OUTSIDE THE GAME WORKS', outside)));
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
      for (const one of [many, each, least, parts, days, where]) one.show();
      atLeast.hidden = !draft.inParts;
      splash.hidden = !draft.outside;
      if (of && draft.outside) write(splash, splashWords(splashNow()));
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
  const list = listOf(dealKey, (made) => {
    let deal = made;
    const [what, how, sub] = [el('b'), el('span'), el('span', 'sub')];
    const taking = asker('TAKE BACK', 'YES, TAKE THEM BACK', () => takeBack(deal), { refresh });
    const off = button('OFF THIS LIST', () => {
      forgetDeal(dealKey(deal));
      refresh();
    });
    const showing = asker('SHOW OUTSIDE THE GAME', 'YES, SHOW THEM', () => showOutside(deal), { refresh });
    const hide = button('NO LONGER SHOW OUTSIDE', () => {
      hideOutside(deal);
      refresh();
    });
    const row = el('div', 'crtk-item');
    row.append(what, how, sub, taking.say, showing.say, line(taking.box, showing.box, hide, off));
    return {
      box: row,
      show(one) {
        deal = one;
        const now = Date.now();
        write(what, `${one.k === 'buys' ? 'BOUGHT: ' : ''}${saleWords(one)}`);
        write(how, stateWords(one, now));
        // (Taking them back can have come to nothing. Then they are no longer shown to anybody, until that works.)
        const canShow = canGo(one, now) && !one.back;
        const isShown = canShow && one.outside === true;
        if (isShown) splashNow(now); // (so that it is no old word)
        write(sub, `${titleWords(one)} · ${dealSays(one, now)}${isShown ? ` · ${toldWords(shownOutside(one.text), now)}` : ''}`);
        if (!canTakeBack(one, now)) taking.forget(); // (the line above says what comes of it)
        if (!canShow || isShown) showing.forget();
        for (const button of [taking, showing]) button.show();
        // (One question at a time.)
        taking.box.hidden = !canTakeBack(one, now) || showing.isAsking();
        showing.box.hidden = !canShow || isShown || taking.isAsking();
        hide.hidden = !isShown || taking.isAsking();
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
