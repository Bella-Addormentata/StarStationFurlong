/**
 * 🏷️ MARKET on the computer desk (Dorkmo 2026-12-28: "Can you make a plan to implement the market
 * trading system on the crt computer?", "Should we list the location of the material next to its
 * offer? perhaps we should include a filter option for trading material only located at certain
 * locations?", "should we use ticker abbreviations like O2, CO2, H, H2O etc?").
 *
 * Four pages. GOODS has a line for each good, and behind it what is listed of that, each with its
 * place and how one gets there; two filters say from where, and whether for sale or wanted. 🏠 One more line is for
 * the modules that companies sell (crtMarketHomes.ts), 📜 and one for shares of companies (crtMarketShares.ts). 📋 JOBS has
 * what is to be brought from one station to another (crtMarketJobs.ts). SELL lists what the player has in
 * their crates and cans in this room, or what they look for. MINE has what they listed, to change it or
 * take it back. The little chart icon opens what a good went for so far (crtMarketPrices.ts; Dorkmo: "maybe
 * we could add a little chart icon to open the market price history graph of the good").
 *
 * What is on the board, and how it gets there, is marketBoard.ts's; what the pages make of it is
 * marketList.ts's. The trade itself is made at the crate: nothing here moves any goods.
 *
 * Pinned by crtMarketApp.test.ts.
 */

import { AMBER, type CrtScreenSurface } from './crtDeskScreen';
import { getIdentityPub } from './keypair';
import {
  GOODS, MOST_OPEN, asListing, goodOf, isOpen, listingKey, priceOf, termsProblem,
  type GoodKind, type Listing, type Terms,
} from './market';
import {
  boardError, boardState, boardUnread, boardView, endListing, hasListed, listOnBoard, myEntries, onBoardChange, relist, tellSale, wantBoard, type ListResult,
} from './marketBoard';
import {
  REACHES, REACH_WORDS, SIDES, SIDE_WORDS, WAY_WORDS, amount, codeOf, dealWords, goodLines, isGone, leftWords, listingsOf, markWords, partsWords, passes, payFor,
  placeName, placeWords, priceWords, titleOf, type Row,
} from './marketList';
import { homePage, homeRows, homesInOrder, homesPage } from './crtMarketHomes';
import { jobPage, jobsPage } from './crtMarketJobs';
import { button, el, factsOf, line, listOf, stepper, write, type Page } from './crtMarketParts';
import { PRICES_CSS, chartIcon, pricesPage } from './crtMarketPrices';
import { dealsPart, newSharesDraft, salePage, sellSharesPart, sellerPage, sellersPage, sharesLine, sharesPastPage, type Shares } from './crtMarketShares';
import { blockButton, placeButton, whoWords } from './crtMarketWho';
import { markOf, noteLooked, stockHere, tendMarks } from './marketMarks';
import { newSaleNo } from './marketSales';
import { askFor, asksFor, myAskFor, sentFor } from './marketAsks';
import { isSoldHere } from './dealHere';
import { amountsOf, isFluid, mostAtOnce, tooMuch } from './stall';
import { forgetFilterForTest, readFilter, setFilter } from './marketFilter';
import { spotHere, tripWords, wayReader } from './marketWay';
import { PIXEL_ADVANCE, drawPixelText, fitPixelText, pixelTextWidth } from './pixelFont';

export interface CrtMarketDeps {
  /** The picture changed: paint the tube again. */
  onPicture(): void;
}

export interface CrtMarketApp {
  /** Esc: back to the list from what is open (true); otherwise false. */
  escape(): boolean;
  unmount(): void;
}

// ── What there is to show ────────────────────────────────────────────────────

/** All that is listed, each with where it is: worked out anew where something changed, and every few
 *  seconds, as the player and the ferries move. */
let looked: { of: readonly Listing[]; at: number; rows: Row[] } = { of: [], at: -Infinity, rows: [] };
const LOOK_MS = 5_000;

const NOTHING: readonly Listing[] = [];

export function marketRows(now = performance.now()): Row[] {
  const of = boardView()?.listings ?? NOTHING;
  if (of !== looked.of || now - looked.at >= LOOK_MS) {
    const whereIs = wayReader();
    looked = { of, at: now, rows: of.map((listing) => ({ listing, at: whereIs(listing) })) };
  }
  return looked.rows;
}

/** …of that, what the player's filters let through. */
const filtered = (): Row[] => marketRows().filter((row) => passes(row, readFilter()));

/** What the board says of itself while it has nothing to show, or not all of it yet. */
function boardWords(): string {
  const state = boardState();
  if (state === 'offline') return `NO LINK TO THE BOARD: ${boardError()}. IT IS TRIED AGAIN EVERY MINUTE.`;
  if (state !== 'live') return 'LOOKING FOR THE BOARD...';
  return boardUnread() > 0 ? 'READING THE BOARD...' : '';
}

// ── The tube, and the small monitors ─────────────────────────────────────────

type Rect = { x: number; y: number; w: number; h: number };

/** The newest listings that the filters let through, as many as fit in `rect`. */
export function paintMarketRows(ctx: CrtScreenSurface, rect: Rect, rows: readonly Row[], empty: string): void {
  const [x, w, ROW] = [rect.x + 5, rect.w - 10, 24];
  const cols = Math.floor(w / PIXEL_ADVANCE);
  if (rows.length === 0) {
    drawPixelText(ctx, fitPixelText(empty, cols), x, rect.y + 6, AMBER.white);
    return;
  }
  rows.slice(0, Math.floor((rect.h - 6) / ROW)).forEach(({ listing, at }, i) => {
    const y = rect.y + 4 + i * ROW;
    drawPixelText(ctx, fitPixelText(dealWords(listing), cols), x, y, AMBER.white);
    const way = WAY_WORDS[at.way];
    const end = w - pixelTextWidth(way);
    drawPixelText(ctx, fitPixelText(placeWords(at), Math.floor((end - 6) / PIXEL_ADVANCE)), x, y + 10, AMBER.mid);
    drawPixelText(ctx, way, x + end, y + 10, AMBER.hot);
  });
}

/** MARKET on the desk's tube, and on a small monitor, which is why the board is wanted here. */
export function paintMarketOnTube(ctx: CrtScreenSurface, rect: Rect): void {
  wantBoard();
  paintMarketRows(ctx, rect, filtered(), boardWords() || 'NOTHING LISTED');
}

/** Once a second (main.ts tendBuilds): the board is open while the player has something listed, and
 *  their game looks for the goods that are said to be here. */
export function tendMarket(now = Date.now()): void {
  if (now - askedAt >= ASK_EVERY_MS || now < askedAt) {
    askedAt = now;
    if (hasListed(now)) wantBoard(now);
  }
  tendMarks(boardView()?.listings ?? [], now);
}
const ASK_EVERY_MS = 15_000;
let askedAt = -Infinity;

// ── The window ───────────────────────────────────────────────────────────────

const STYLE_ID = 'crt-market-styles';
const CSS = `
/* (In the room the glass is small: some 33 letters across.) */
.crtd-content.market { padding: 10px 12px; }
.crtk { display: flex; flex-direction: column; gap: 9px; outline: none; }
.crtk [hidden] { display: none !important; }
.crtk-row { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 9px; }
.crtk .crtd-btn { padding: 4px 9px; }
.crtk .crtd-btn:disabled { color: ${AMBER.dim}; border-color: ${AMBER.dim}; background: none; cursor: default; }
.crtk .crtd-btn.on { background: ${AMBER.hot}; color: ${AMBER.black}; text-shadow: none; }
.crtk .crtd-btn.on:focus-visible { outline: 2px dashed ${AMBER.white}; outline-offset: 2px; }
.crtk-head { color: ${AMBER.white}; line-height: 1.2; }
.crtk-line { line-height: 1.35; }
.crtk-list { display: flex; flex-direction: column; }
.crtk-item { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; padding: 7px 6px; font: inherit; text-align: left;
  color: ${AMBER.hot}; background: none; border: 0; border-top: 2px solid ${AMBER.dim}; text-shadow: inherit; }
button.crtk-item { cursor: pointer; }
button.crtk-item:hover, button.crtk-item:focus-visible { background: ${AMBER.dim}; outline: none; }
.crtk-item b { color: ${AMBER.white}; font-weight: normal; }
.crtk-item .sub { flex: 1 0 100%; color: ${AMBER.mid}; line-height: 1.3; }
.crtk-item.gone b { color: ${AMBER.mid}; }
.crtk-item .crtk-say { flex: 1 0 100%; }
.crtk-facts { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; line-height: 1.3; }
.crtk-facts span:nth-child(odd) { color: ${AMBER.mid}; }
.crtk input { font: inherit; width: 6em; padding: 4px 7px; color: ${AMBER.white}; background: rgba(0,0,0,0.35); border: 2px solid ${AMBER.mid}; text-shadow: inherit; }
.crtk input:focus { border-color: ${AMBER.white}; outline: none; }
.crtk-say { color: ${AMBER.white}; line-height: 1.35; }
${PRICES_CSS}`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}

const PAGES = ['goods', 'jobs', 'sell', 'mine'] as const;
type PageId = (typeof PAGES)[number];
const PAGE_WORDS: Record<PageId, string> = { goods: 'GOODS', jobs: 'JOBS', sell: 'SELL', mine: 'MINE' };

/** So many listings of one good are shown at first, and with each MORE. */
const SHOWN = 50;

/** What the player fills in on SELL. */
interface Draft {
  side: Terms['side'];
  good: GoodKind | null;
  units: string;
  against: GoodKind | null;
  pay: string;
  each: string;
  inParts: boolean;
  least: string;
  days: number;
  /** The listing that this changes, if it isn't a new one, and the place it has. */
  changes: Pick<Listing, 'id' | 'rev' | 'place' | 'region' | 'good' | 'units' | 'sent' | 'asks'> | null;
}

const newDraft = (): Draft => ({ side: 'sell', good: null, units: '', against: null, pay: '1', each: '1', inParts: true, least: '', days: 3, changes: null });
const DAYS = [1, 3, 7];

const wholeOf = (text: string): number => (/^\d{1,9}$/.test(text.trim()) ? Number(text) : NaN);

/** The terms in a draft, or what is still wrong with them. */
export function termsOf(draft: Draft, spot: Pick<Terms, 'place' | 'region'> | null, has: (kind: GoodKind) => number): Terms | string {
  const { side, good, against, inParts, changes } = draft;
  if (!good) return side === 'sell' ? 'PICK WHAT YOU SELL.' : 'PICK WHAT YOU LOOK FOR.';
  if (!against) return side === 'sell' ? 'PICK WHAT YOU ASK FOR IT.' : 'PICK WHAT YOU GIVE FOR IT.';
  const [units, pay, each] = [draft.units, draft.pay, draft.each].map(wholeOf);
  if (![units, pay, each].every((n) => n >= 1)) return 'WHOLE NUMBERS ONLY, FROM 1 ON.';
  if (!spot) return 'IT NEEDS A PLACE.';
  const price = priceOf(against, pay, each);
  // The least that somebody can take is one lot, unless the seller says more.
  const least = !inParts ? units : draft.least.trim() === '' ? price.for : wholeOf(draft.least);
  if (!(least >= 1)) return 'WHOLE NUMBERS ONLY, FROM 1 ON.';
  if (side === 'sell' && units > has(good)) return `YOU CAN LIST ${amount(has(good), good)} AT MOST.`;
  const terms: Terms = { side, good, units, price, least, region: spot.region, place: spot.place, ...(changes?.sent && { sent: changes.sent }), ...(changes?.asks && { asks: changes.asks }) };
  const problem = termsProblem(terms);
  const heavy = problem === null && side === 'sell' ? tooMuch(terms) : null;
  return problem ?? (heavy ? `NOBODY CARRIES MORE THAN ${amount(mostAtOnce(heavy), heavy)} AT A TIME. LET IT GO IN SMALLER PARTS.` : terms);
}

/** 📮 So much of it one can ask for: what goes into one crate, 🛢️ or gas can, and what one can pay for with as much. */
function mostToSend(listing: Listing): number[] {
  const { good, units, price } = listing;
  const lots = Math.min(Math.floor(Math.min(units, mostAtOnce(good)) / price.for), Math.floor(mostAtOnce(price.good) / price.pay));
  return amountsOf(listing, lots * price.for);
}

export function mountCrtMarket(host: HTMLElement, deps: CrtMarketDeps): CrtMarketApp {
  ensureStyles();
  const wrap = el('div', 'crtk');
  wrap.tabIndex = -1;
  const tabs = new Map(PAGES.map((id) => [id, button(PAGE_WORDS[id], () => go(id))]));
  const state = el('div', 'crtk-line');
  const body = el('div', 'crtk');
  wrap.append(line(...tabs.values()), state, body);
  host.append(wrap);
  host.classList.add('market');

  let at: PageId = 'goods';
  /** On GOODS: the good whose listings are up, and which of them. */
  let good: GoodKind | null = null;
  let open: string | null = null;
  /** 📋 On JOBS: the one that is up, by its key. */
  let job: string | null = null;
  /** 🏠 On GOODS: the modules that are for sale, or the one that is up, by its key. */
  let homes: { open: string | null } | null = null;
  /** 📜 On GOODS: the companies whose shares are for sale, or one of them, by its key, or some shares of that, by what
   *  their seller signed. */
  let shares: { of: string | null; open: string | null } | null = null;
  /** 📜 The shares whose past prices are up, and the page that they were opened from. */
  let sharesPast: { from: () => Page } | null = null;
  /** The good whose past prices are up, in what, and the page that they were opened from. */
  let prices: { good: GoodKind; against: GoodKind | null; from: () => Page } | null = null;
  let draft = newDraft();
  /** 📜 On SELL: is it about shares, and what is filled in for that? */
  let [ofShares, sharesDraft] = [false, newSharesDraft()];
  /** What to say on MINE after something was done. */
  let said = '';
  let page: Page;

  /** Another page, with the keys on its first button, unless they are elsewhere on the desk. */
  const turn = (make: () => Page): void => {
    const had = body.contains(document.activeElement);
    page = make();
    body.replaceChildren(page.box);
    host.scrollTop = 0;
    refresh();
    if (had) (body.querySelector<HTMLElement>('button:not([disabled])') ?? wrap).focus({ preventScroll: true });
  };
  const go = (id: PageId): void => {
    [at, good, open, prices, job, homes, shares, sharesPast] = [id, null, null, null, null, null, null, null];
    if (id !== 'mine') said = '';
    turn({ goods: goodsPage, jobs: allJobs, sell: sellPage, mine: minePage }[id]);
  };
  /** 📋 What there is to bring. */
  const allJobs = (): Page => jobsPage({
    refresh, empty: boardWords, open: (key) => {
      job = key;
      turn(() => jobPage(key, { back, refresh }));
    },
  });

  /** 🏠 The modules that companies sell. */
  const allHomes = (): Page => homesPage({
    back, refresh, open: (key) => {
      homes = { open: key };
      turn(() => homePage(key, { back, refresh }));
    },
  });

  /** 📜 The companies whose shares are for sale, then what is for sale of one, then some of that. */
  const allSellers = (): Page => sellersPage({
    back, open: (key) => {
      shares = { of: key, open: null };
      turn(oneSeller);
    },
  });
  const oneSeller = (): Page => sellerPage(shares!.of!, {
    back, refresh, past: (of) => pastOf(of, oneSeller), open: (text) => {
      shares = { of: shares!.of, open: text };
      turn(() => salePage(text, { back, refresh, mine: () => go('mine') }));
    },
  });
  /** 📈 What shares of a company went for so far. */
  const pastOf = (of: Shares, from: () => Page): void => {
    sharesPast = { from };
    turn(() => sharesPastPage(of, { back, refresh }));
  };

  /** The little chart icon: what this good went for so far, in that one, or in whichever it went for the most
   *  often. */
  const pastPrices = (kind: () => GoodKind, against: () => GoodKind | null, from: () => Page, words = ''): HTMLButtonElement => {
    const b = button(words, () => {
      prices = { good: kind(), against: against(), from };
      turn(() => pricesPage(prices!, back, refresh));
    }, words ? 'crtd-btn crtk-past' : 'crtk-past');
    b.prepend(chartIcon());
    b.title = 'PAST PRICES';
    if (!words) b.setAttribute('aria-label', `PAST PRICES OF ${codeOf(kind())}`);
    return b;
  };

  const filters = () => {
    const [place, sides] = [
      stepper(REACHES, REACH_WORDS, () => readFilter().reach, (reach) => { setFilter({ reach }); refresh(); }),
      stepper(SIDES, SIDE_WORDS, () => readFilter().sides, (one) => { setFilter({ sides: one }); refresh(); }),
    ];
    return { box: line(place.box, sides.box), show: () => { place.show(); sides.show(); } };
  };
  /** Why a list is empty. */
  const emptyWords = (): string => {
    const listed = marketRows().length + homeRows().length + (sharesLine() ? 1 : 0);
    if (listed === 0) return boardWords() ? '' : 'NOTHING IS LISTED. BE THE FIRST: PRESS SELL.';
    return readFilter().reach === 'mine' && readFilter().places.length === 0
      ? 'YOU HAVE NO PLACES YET. OPEN A LISTING AND ADD ITS STATION.'
      : `NOTHING THAT FITS, OF ${listed} LISTED. TRY EVERYWHERE.`;
  };

  // ── GOODS ──

  function goodsPage(): Page {
    const by = filters();
    const list = listOf((of: ReturnType<typeof goodLines>[number]) => of.good.kind, ({ good: { kind } }) => {
      const [name, much, sub] = [el('b'), el('span'), el('span', 'sub')];
      const offers = button('', () => {
        good = kind;
        turn(offersPage);
      }, 'crtk-item');
      offers.append(name, much, sub);
      const box = el('div', 'crtk-good');
      box.append(offers, pastPrices(() => kind, () => null, goodsPage));
      return {
        box,
        show(of) {
          const [sale, wanted] = [of.forSale, of.wanted].map((units) => units.toLocaleString('en-US'));
          write(name, titleOf(of.good));
          write(much, [of.forSale && `${sale} FOR SALE`, of.wanted && `${wanted} WANTED`].filter(Boolean).join(' · '));
          write(sub, `${of.count > 1 ? 'NEAREST: ' : ''}${WAY_WORDS[of.nearest]} · AGAINST ${of.against.slice(0, 3).join(', ')}`);
        },
      };
    });
    const [much, sub] = [el('span'), el('span', 'sub')];
    const modules = button('', () => {
      homes = { open: null };
      turn(allHomes);
    }, 'crtk-item');
    modules.append(el('b', '', 'MODULES'), much, sub);
    const [some, of] = [el('span'), el('span', 'sub')];
    const companies = button('', () => {
      shares = { of: null, open: null };
      turn(allSellers);
    }, 'crtk-item');
    companies.append(el('b', '', 'SHARES'), some, of);
    const none = el('div', 'crtk-line');
    const box = el('div', 'crtk');
    box.append(by.box, list.box, modules, companies, none);
    return {
      box,
      show() {
        by.show();
        const all = goodLines(filtered());
        list.show(all);
        const sold = readFilter().sides === 'want' ? [] : homesInOrder(homeRows(), readFilter());
        modules.hidden = sold.length === 0;
        if (sold.length) {
          write(much, `${sold.length} FOR SALE`);
          write(sub, `${sold.length > 1 ? 'NEAREST: ' : ''}${WAY_WORDS[sold[0].at.way]} · BY COMPANIES, TO WHOEVER BIDS MOST`);
        }
        const ofCompanies = readFilter().sides === 'want' ? null : sharesLine();
        companies.hidden = !ofCompanies;
        if (ofCompanies) {
          write(some, ofCompanies.much);
          write(of, ofCompanies.sub);
        }
        write(none, all.length + sold.length === 0 && !ofCompanies ? emptyWords() : '');
      },
    };
  }

  /** What is listed of one good. */
  function offersPage(): Page {
    const kind = good!;
    const by = filters();
    let shown = SHOWN;
    const list = listOf(({ listing }: Row) => listingKey(listing), ({ listing }) => {
      const [deal, way, sub] = [el('b'), el('span'), el('span', 'sub')];
      const box = button('', () => {
        open = listingKey(listing);
        turn(offerPage);
      }, 'crtk-item');
      box.append(deal, way, sub);
      return {
        box,
        show(row) {
          const [now, mark] = [Date.now(), markOf(row.listing)];
          write(deal, dealWords(row.listing));
          write(way, WAY_WORDS[row.at.way]);
          write(sub, [
            `${row.listing.sent ? 'SENT TO ' : ''}${placeWords(row.at)}`, row.listing.seller === getIdentityPub() ? 'YOURS' : row.listing.name.toUpperCase(), leftWords(row.listing.until, now),
            markWords(mark, row.listing, now),
          ].filter(Boolean).join(' · '));
          box.classList.toggle('gone', isGone(mark, row.listing));
        },
      };
    });
    const more = button('MORE ▾', () => {
      shown += SHOWN;
      refresh();
    });
    const none = el('div', 'crtk-line');
    const box = el('div', 'crtk');
    box.append(line(button('◂ BACK', back), el('div', 'crtk-head', titleOf(goodOf(kind)!)), pastPrices(() => kind, () => null, offersPage)), by.box, list.box, more, none);
    return {
      box,
      show() {
        by.show();
        const all = listingsOf(filtered(), kind);
        list.show(all.slice(0, shown));
        more.hidden = all.length <= shown;
        write(none, all.length === 0 ? emptyWords() : '');
      },
    };
  }

  /** One listing, with all there is to say of it. */
  function offerPage(): Page {
    const key = open!;
    const box = el('div', 'crtk');
    const deal = el('div', 'crtk-head');
    const facts = factsOf();
    const how = el('div', 'crtk-say');
    const place = placeButton(() => rowNow()?.at, refresh);
    const block = blockButton(() => rowNow()?.listing.seller, back, refresh);
    const mine = button('CHANGE IT IN MINE', () => go('mine'));
    const [bring, brings] = [el('div', 'crtk-say'), line()];
    /** Why the board didn't take what they asked for, and for which amounts there are buttons. */
    let [problem, amounts] = ['', ''];
    const where = ({ place: to }: Listing): string => placeName(to).toUpperCase();
    /** 📮 BRING IT TO ME: to ask the seller for so much of it, where the player is. */
    const showBring = ({ listing, at: { way } }: Row): void => {
      const isFar = listing.side === 'sell' && !listing.sent && way !== 'here' && way !== 'planet' && listing.seller !== getIdentityPub() && spotHere() !== null;
      const [asked, most] = [isFar ? myAskFor(listing) : undefined, isFar ? mostToSend(listing) : []];
      const isSent = !!asked && !!sentFor(asked, boardView()?.listings ?? []);
      write(bring, problem || (asked ? isSent ? `THEY HAVE SENT WHAT YOU ASKED FOR. IT IS ON ITS WAY TO ${where(asked)}, OR THERE ALREADY.` : `YOU ASK THEM TO SEND ${amount(asked.units, asked.good)} TO ${where(asked)}. THEY HEAR OF IT WHILE THEY PLAY. TAKE THAT BACK IN MINE.`
        : most.length > 0 ? 'OR ASK THEM TO SEND IT HERE. YOU PAY FOR IT ONCE IT HAS COME, AND THEY MAY SAY NO:' : ''));
      const offer = asked ? [] : most;
      if (offer.join() !== amounts) {
        amounts = offer.join();
        brings.replaceChildren(...offer.map((units) => button(`BRING ME ${amount(units, listing.good)}`, () => {
          const result = askFor(listing, units);
          problem = result.ok ? '' : result.error;
          refresh();
        })));
      }
      bring.hidden = !bring.textContent;
      brings.hidden = offer.length === 0;
    };
    box.append(line(button('◂ BACK', back), deal), facts.box, how, bring, brings, line(place.box, block.box, mine));
    const rowNow = (): Row | undefined => marketRows().find(({ listing }) => listingKey(listing) === key);
    const first = rowNow();
    if (first) noteLooked(first.listing);
    return {
      box,
      show() {
        const row = rowNow();
        for (const one of [facts.box, bring, brings, place.box, block.box, mine]) one.hidden = !row;
        write(deal, row ? dealWords(row.listing) : 'NOT ON THE BOARD ANY MORE');
        write(how, row ? howWords(row) : 'IT WAS SOLD, TAKEN BACK, OR IS OVER.');
        if (!row) return;
        const { listing, at: where } = row;
        const [now, isMine] = [Date.now(), listing.seller === getIdentityPub()];
        facts.show([
          ['PRICE', priceWords(listing)], ['PARTS', partsWords(listing)],
          [listing.side === 'sell' ? 'SELLER' : 'BUYER', isMine ? 'YOU' : whoWords(listing.seller, listing.name)],
          ['PLACE', placeWords({ ...where, way: 'planet' })], ['UP FOR', leftWords(listing.until, now)],
          ...(listing.side === 'sell' ? [['SEEN', markWords(markOf(listing), listing, now) || 'NOT BY YOU YET'] as [string, string]] : []),
        ]);
        place.show();
        block.show();
        block.box.hidden = isMine;
        mine.hidden = !isMine;
        showBring(row);
      },
    };
  }

  /** How one gets there, and what to do then. */
  function howWords({ listing, at: { way } }: Row): string {
    const at = isFluid(listing.good) ? 'GAS CAN' : 'CRATE';
    // (SELL lists nothing like that, but others may.)
    const heavy = listing.side === 'sell' && tooMuch(listing) !== null ? 'BUT NOBODY CARRIES THAT MUCH AT A TIME, SO NOBODY CAN BUY IT.' : '';
    const isAsked = listing.asks === getIdentityPub();
    const trade = heavy || (listing.side === 'sell' ? `YOU BUY IT THERE, AT THE ${at}.` : isAsked ? `THEY ASK YOU TO SEND IT. YOU DO THAT AT THE ${at} IT IS IN.` : `BRING THEM ${codeOf(listing.good)} THERE.`);
    const isComing = listing.sent !== undefined && !isSoldHere(listing);
    const comes = isComing ? 'THE SELLER SENT IT THERE, AND IT MAY STILL BE ON ITS WAY. ' : '';
    if (way === 'here') return listing.side === 'sell' ? `${isComing ? 'THE SELLER SENT IT TO THIS ROOM, AND IT MAY STILL BE ON ITS WAY.' : 'IT IS IN THIS ROOM.'} ${heavy || `YOU BUY IT AT THE ${at}.`}` : `THEY WANT IT HERE, IN THIS ROOM.`;
    if (way === 'station') return `${isComing ? 'THE SELLER SENT IT TO THIS STATION, AND IT MAY STILL BE ON ITS WAY.' : 'IT IS ON THIS STATION. YOU CAN WALK THERE.'} ${trade}`;
    return way === 'planet' ? tripWords(listing, way) : `${comes}${tripWords(listing, way)} ${trade}`;
  }

  // ── SELL ──

  /** The listing that is being changed, if the goods are in another room: nobody can count there from
   *  here, so it stays the same good, and no more of it. 📮 (The same goes for one crate that was sent.) */
  const elsewhere = (): Draft['changes'] => (draft.changes && (draft.changes.sent || draft.changes.place.room !== spotHere()?.place.room) ? draft.changes : null);

  /** What the player has here of a good that none of their listings is about yet. */
  function unlisted(kind: GoodKind): number {
    const [now, room, other] = [Date.now(), spotHere()?.place.room, elsewhere()];
    if (other) return other.good === kind ? other.units : 0;
    const listed = myEntries().flatMap((entry) => asListing(entry) ?? [])
      .filter((one) => one.side === 'sell' && one.good === kind && one.until > now && one.place.room === room && isSoldHere(one) && one.id !== draft.changes?.id);
    return Math.max(0, (stockHere().find((one) => one.kind === kind)?.units ?? 0) - listed.reduce((sum, { units }) => sum + units, 0));
  }

  function sellPage(): Page {
    const box = el('div', 'crtk');
    const say = el('div', 'crtk-say');
    /** One of some words, by buttons side by side. */
    const choice = <T,>(all: readonly T[], words: (one: T) => string, now: () => T | null, pick: (one: T) => void) => {
      const all_ = all.map((one) => ({ one, b: button(words(one), () => { pick(one); refresh(); }) }));
      return { box: line(...all_.map(({ b }) => b)), show: () => all_.forEach(({ one, b }) => { b.classList.toggle('on', now() === one); write(b, words(one)); }) };
    };
    type Field = 'units' | 'pay' | 'each' | 'least';
    /** A number, and a button before it that the arrow keys find: it puts the cursor in there. */
    const number = (name: string, field: Field) => {
      const [input, label] = [el('input'), button(name, () => { input.focus(); input.select(); })];
      input.inputMode = 'numeric';
      input.maxLength = 9;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', name);
      input.addEventListener('input', () => {
        draft[field] = input.value;
        refresh();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        label.focus({ preventScroll: true });
      });
      return { label, input, show: () => { if (input.value !== draft[field]) input.value = draft[field]; } };
    };
    const side = choice(['sell', 'want', 'shares'] as const, (one) => ({ sell: 'I SELL', want: 'I LOOK FOR', shares: 'I SELL SHARES' })[one], () => (ofShares ? 'shares' : draft.side), (one) => {
      ofShares = one === 'shares';
      if (one !== 'shares' && one !== draft.side) draft = { ...newDraft(), side: one };
      turn(sellPage);
    });
    if (ofShares && !draft.changes) {
      const part = sellSharesPart(sharesDraft, {
        refresh, past: (of) => pastOf(of, sellPage), done: () => {
          [ofShares, sharesDraft] = [false, newSharesDraft()];
          if (at !== 'sell') return; // (They look at something else by now.)
          said = boardState() === 'live' ? '' : 'THEY GO UP AS SOON AS THE BOARD IS THERE.';
          go('mine'); // (which says that they are for sale, for as long as that is so)
        },
      });
      box.append(side.box, part.box);
      return { box, show: () => (side.show(), part.show()) };
    }
    const kindsNow = (): GoodKind[] => {
      const stock = stockHere();
      return GOODS.map(({ kind }) => kind).filter((kind) => (draft.changes ? kind === draft.changes.good : draft.side === 'want' || kind === draft.good || stock.some((one) => one.kind === kind)));
    };
    const kinds = kindsNow();
    const what = choice(kinds, (kind) => (draft.side === 'sell' ? amount(unlisted(kind), kind) : codeOf(kind)), () => draft.good, (kind) => {
      draft.good = kind;
      if (draft.side === 'sell') draft.units = String(unlisted(kind));
      if (draft.against === kind) draft.against = null;
    });
    const against = choice(GOODS.map(({ kind }) => kind), codeOf, () => draft.against, (kind) => { draft.against = kind; });
    const [units, pay, each, least] = [number('HOW MUCH', 'units'), number(draft.side === 'sell' ? 'ASK' : 'PAY', 'pay'), number('FOR EACH', 'each'), number('AT LEAST', 'least')];
    const past = pastPrices(() => draft.good!, () => draft.against, sellPage, 'PAST PRICES');
    const parts = choice([true, false], (one) => (one ? 'ALSO IN PARTS' : 'ONLY ALL AT ONCE'), () => draft.inParts, (one) => { draft.inParts = one; });
    const days = choice(DAYS, (n) => `${n} DAY${n === 1 ? '' : 'S'}`, () => draft.days, (n) => { draft.days = n; });
    const put = button('LIST IT', () => {
      const terms = now();
      if (typeof terms === 'string') return;
      const { changes } = draft;
      done(changes ? relist(changes, terms, draft.days) : listOnBoard(terms, draft.days), changes ? 'CHANGED.' : 'LISTED.');
    });
    const done = (result: ListResult, words: string): void => {
      if (!result.ok) return void write(say, (problem = result.error));
      said = boardState() === 'live' ? words : `${words} IT GOES UP AS SOON AS THE BOARD IS THERE.`;
      draft = newDraft();
      go('mine');
    };
    /** Why the board didn't take it, until something else is filled in. */
    let [problem, lastText] = ['', ''];
    const now = (): Terms | string => termsOf(draft, draft.changes ?? spotHere(), unlisted);
    const isSale = draft.side === 'sell';
    box.append(
      draft.changes ? line(el('div', 'crtk-head', 'CHANGE A LISTING'), button('LEAVE IT AS IT IS', () => { draft = newDraft(); go('mine'); })) : side.box,
      el('div', 'crtk-line', kinds.length > 0 ? (isSale ? (elsewhere() ? `WHAT YOU HAVE IN ${draft.changes!.place.roomName.toUpperCase()}:` : 'WHAT YOU HAVE IN YOUR CRATES AND CANS IN THIS ROOM:') : 'WHAT YOU LOOK FOR:') : 'YOU HAVE NOTHING TO SELL IN A CRATE OR GAS CAN IN THIS ROOM. PUT DOWN A CRATE, FILL IT, AND SELL IT FROM HERE. (CRATES THAT ARE FOR A FRIEND OR GO SOMEWHERE DO NOT COUNT.)'),
    );
    if (kinds.length > 0) {
      box.append(
        what.box, line(units.label, units.input), el('div', 'crtk-line', isSale ? 'WHAT YOU ASK FOR IT:' : 'WHAT YOU GIVE FOR IT:'), against.box,
        line(pay.label, pay.input, each.label, each.input, past), parts.box, line(least.label, least.input), days.box, say, line(put),
      );
    }
    return {
      box,
      show() {
        // Something was put into a crate here, or taken out: other goods to pick from.
        if (kindsNow().join() !== kinds.join() && !(document.activeElement instanceof HTMLInputElement)) return turn(sellPage);
        const terms = now();
        for (const one of [side, what, against, units, pay, each, least, parts, days]) one.show();
        for (const one of [least.label, least.input]) one.hidden = !draft.inParts;
        past.hidden = !draft.good || !draft.against;
        const text = typeof terms === 'string' ? terms : `${dealWords(terms)} · ${priceWords(terms)} · ${partsWords(terms)}`;
        if (problem && text !== lastText) problem = '';
        lastText = text;
        write(say, problem || text);
        put.disabled = typeof terms === 'string';
        write(put, draft.changes ? 'CHANGE IT' : 'LIST IT');
      },
    };
  }

  // ── MINE ──

  function minePage(): Page {
    const box = el('div', 'crtk');
    const [say, none] = [el('div', 'crtk-say'), el('div', 'crtk-line', 'YOU HAVE NOTHING LISTED. PRESS SELL TO LIST SOMETHING.')];
    /** 📮 What others ask the player to send. */
    let asks: ReturnType<typeof asksFor> = [];
    const list = listOf((one: Listing) => one.id, (made) => {
      const [deal, how, sub, asked] = [el('b'), el('span'), el('span', 'sub'), el('b')];
      let one = made;
      const end = (as: 'sold' | 'back', words: string): void => {
        const result = endListing(one.id, as);
        // (What went at a crate is told by the game itself, sale by sale: dealHere.ts.)
        if (result.ok && as === 'sold' && one.side === 'want') tellSale(one.id, newSaleNo(), { good: one.good, units: one.units, against: one.price.good, cost: payFor(one), at: Date.now() });
        said = result.ok ? words : result.error;
        refresh();
      };
      const again = button('', () => {
        const isOver = one.until <= Date.now();
        draft = {
          side: one.side, good: one.good, units: String(one.units), against: one.price.good, pay: String(one.price.pay), each: String(one.price.for),
          inParts: one.least < one.units, least: String(one.least), days: 3, changes: { id: one.id, rev: one.rev, place: one.place, region: one.region, good: one.good, units: one.units, sent: one.sent, asks: one.asks },
        };
        if (isOver) said = '';
        [at, good, open] = ['sell', null, null];
        turn(sellPage);
      });
      const [sold, takeBack] = [button('', () => end('sold', 'MARKED AS SOLD.')), button('TAKE BACK', () => end('back', 'TAKEN BACK.'))];
      const row = el('div', 'crtk-item');
      row.append(deal, how, sub, asked, line(again, sold, takeBack));
      return {
        box: row,
        show(listing) {
          one = listing;
          const [now, mark] = [Date.now(), listing.side === 'sell' ? markOf(listing) : null];
          write(deal, dealWords(listing));
          const isSent = listing.sent !== undefined || (listing.asks !== undefined && !!sentFor(listing, boardView()?.listings ?? []));
          write(how, listing.until <= now ? 'ENDED' : isGone(mark, listing) ? 'GONE' : isSent ? 'SENT' : listing.asks ? 'ASKED' : 'OPEN');
          const askers = asks.filter(({ of }) => of.id === listing.id).slice(0, 3);
          write(asked, askers.map(({ ask }) => `${ask.name.toUpperCase()} ASKS YOU TO SEND ${amount(ask.units, ask.good)} TO ${placeName(ask.place).toUpperCase()}.`).join(' ') + (askers.length > 0 ? ' YOU DO THAT AT WHAT IT IS IN.' : ''));
          asked.hidden = askers.length === 0;
          write(sub, [placeWords({ way: 'ferry', room: listing.place.roomName, station: listing.place.stationName, planet: '', placeId: '' }), leftWords(listing.until, now), markWords(mark, listing, now)].filter(Boolean).join(' · '));
          write(again, listing.until <= now ? 'LIST AGAIN' : 'CHANGE');
          write(sold, listing.side === 'sell' ? 'SOLD' : 'GOT IT');
          sold.hidden = takeBack.hidden = listing.until <= now;
        },
      };
    });
    const ofCompanies = dealsPart({ refresh });
    box.append(say, none, list.box, ofCompanies.box);
    return {
      box,
      show() {
        const all = myEntries().filter(isOpen).flatMap((entry) => asListing(entry) ?? []).sort((one, other) => other.until - one.until);
        const openNow = all.filter(({ until }) => until > Date.now()).length;
        write(say, said || (all.length ? `${openNow} OF ${MOST_OPEN} LISTINGS UP.` : ''));
        none.hidden = ofCompanies.show() + all.length > 0;
        asks = asksFor(all.filter(({ side, sent, until }) => side === 'sell' && !sent && until > Date.now()));
        list.show(all);
      },
    };
  }

  /** One page back: from past prices to where they were opened, from a listing to its good, from there to
   *  all goods. */
  function back(): void {
    if (prices) {
      const { from } = prices;
      prices = null;
      turn(from);
    } else if (sharesPast) {
      const { from } = sharesPast;
      sharesPast = null;
      turn(from);
    } else if (shares?.open) {
      shares = { of: shares.of, open: null };
      turn(oneSeller);
    } else if (shares?.of) {
      shares = { of: null, open: null };
      turn(allSellers);
    } else if (homes?.open) {
      homes = { open: null };
      turn(allHomes);
    } else if (job) {
      job = null;
      turn(allJobs);
    } else if (open) {
      open = null;
      turn(offersPage);
    } else go('goods');
  }

  let painted = '';
  function refresh(): void {
    wantBoard();
    for (const [id, tab] of tabs) tab.classList.toggle('on', id === at);
    const words = boardWords();
    write(state, words);
    state.hidden = !words;
    const had = body.contains(document.activeElement);
    page.show();
    // What had the keys may be gone from the page: they stay in the window, where the arrows walk on.
    if (had && (!body.contains(document.activeElement) || document.activeElement?.closest('[hidden], :disabled'))) wrap.focus({ preventScroll: true });
    const picture = JSON.stringify([words, filtered().slice(0, 12)]);
    if (picture !== painted) deps.onPicture();
    painted = picture;
  }

  go('goods');
  let due = 0;
  /** The board can change many times in a row: look at it once a frame. */
  const off = onBoardChange(() => {
    due ||= requestAnimationFrame(() => {
      due = 0;
      refresh();
    });
  });
  const timer = setInterval(refresh, 1000);

  return {
    escape() {
      if (at === 'goods' && good === null && !prices && !homes && !shares) return false;
      if (at !== 'goods' && !prices && !job && !sharesPast) {
        draft = newDraft();
        [ofShares, sharesDraft] = [false, newSharesDraft()];
        go('goods');
      } else back();
      return true;
    },
    unmount() {
      off();
      clearInterval(timer);
      if (due) cancelAnimationFrame(due);
      wrap.remove();
      host.classList.remove('market');
    },
  };
}

export function forgetMarketAppForTest(): void {
  forgetFilterForTest();
  looked = { of: [], at: -Infinity, rows: [] };
  askedAt = -Infinity;
}
