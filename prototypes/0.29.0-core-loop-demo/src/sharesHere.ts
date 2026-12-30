/**
 * 📜 The player's part in the shares of companies that are for sale (marketShares.ts): they put some of theirs up on the
 * market's board, buy some of others', and hear what became of it.
 *
 * What they sell is signed by the wallet of their node. From then on it can be bought while they are away, until its time
 * is up or they take it back. That costs the network's fee, as only Chia can end what is signed. What they buy is paid by
 * their node, once it has read what the seller signed, and only where the company's own book says that those are its
 * shares.
 *
 * They can let buyers take a part of what they sell: a lot (chiaOffers.ts). Then what is left after the first of them has
 * bought some is out of their wallet, without a vote, until it is sold or they take it back, also after its time.
 *
 * They can have any of it shown outside of the game as well, and what others sell there is for sale here, too, where this
 * game knows whose shares it is (sharesOutside.ts).
 *
 * What becomes of each is asked of Chia by their node: of the player's own every other minute, and more often while
 * something is on its way or they look at it; of what is on the screen once a minute.
 *
 * Pinned by sharesHere.test.ts, with several games.
 */

import { MOST_LOOKED, askOffers, noOfferWords, type OfferSeen, type OfferWord, type Part } from './chiaOffers';
import { isClosed, type Company } from './companyBook';
import { companyBook, dayWords, lookFor, myCompanies, newsToTell as newsOfBooks, walletHas, watched } from './companyBooks';
import { sentOff } from './companyChain';
import type { Done, Move } from './companyMoves';
import { ON_ITS_WAY, UNITS } from './companyOnChia';
import { doubtWords } from './companyView';
import { MAINNET, type ChiaNetwork } from './chiaNetwork';
import { MOST_OPEN } from './market';
import { boardView, endListing, myEntries, sharesOfBlocked, tellBoard, wantBoard } from './marketBoard';
import { ALONE, STOPS_A_SALE, asShares, canBuy, givesUp, isSame, sharesIn, sharesOn, type ForSale, type ShareSale, type ShareTerms } from './marketShares';
import { upper } from './ore';
import { LEAST_PRICE, coinsOf, paysOn } from './pay';
import { storageOf } from './playersHere';
import { askShares, noWords, sharesWords, type SaleSeen, type SharesReply } from './shares';
import { forgetOutsideForTest, nextOutside, outsideNow } from './sharesOutside';

const CANT_TELL = "This game can't tell just now how its shares stand on Chia.";
const NOT_READ = 'Your node answers in a way that this game doesn\'t know. One of the two is out of date.';
const NO_NET = "Shares are on Chia's test network only, and your node is not on that.";
/** No more than that, as people read it. */
const feeOf = (mojos: number, net: ChiaNetwork): string => coinsOf(Math.ceil(mojos / 1e7) * 1e7, net);

// ── What the player sold and bought ──────────────────────────────────────────

export interface Deal extends ShareTerms {
  k: 'sells' | 'buys';
  /** When they put these up, or bought them. */
  at: number;
  /** The last that the node had to say of it, and when. */
  word: OfferWord;
  asOf?: number;
  moving?: boolean;
  got?: boolean;
  /** Of a lot that they sell: so many are left, … */
  left?: number;
  /** …in that coin, where they lie on Chia by themselves; … */
  apart?: string;
  /** …and of so many buyers they were told. */
  told?: number;
  /** Of what they bought out of a lot: how Chia knows it, and how many parts were sold before. (Where their node gave no
   *  answer, how many this game knew of.) */
  coin?: string;
  after?: number;
  /** They want these back. */
  back?: true;
  /** They are shown outside of the game as well. */
  outside?: true;
  /** Their node was asked to buy these, or to take them back, and gave no answer. */
  unheard?: true;
  /** It is over, and since when. */
  over?: number;
}

const STORE_KEY = 'ssf-market-shares'; // [deal, …], the last one first
const KEPT_FOR = 7 * 24 * 60 * 60_000;
const MOST_KEPT = 100;
const storage = storageOf();
let all: Deal[] | null = null;

export function deals(): readonly Deal[] {
  if (all) return all;
  try {
    const kept: unknown = JSON.parse(storage.getItem(STORE_KEY) ?? '[]');
    all = Array.isArray(kept) ? kept.filter((one) => typeof one?.text === 'string' && typeof one.co === 'string' && (one.k === 'sells' || one.k === 'buys')) : [];
  } catch {
    all = [];
  }
  return all;
}
/** (What is still going on stays, however much there is of it.) */
function keep(next: readonly Deal[]): void {
  const now = Date.now();
  all = next.filter(({ over }, i) => over === undefined || (i < MOST_KEPT && now - over < KEPT_FOR));
  try {
    storage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* full, or off: for this session only */
  }
}
/** Each text is there once: somebody who took theirs back can't have bought it. But out of a lot they can buy more than
 *  once. */
export const dealKey = ({ text, least, at }: Deal): string => (least !== undefined ? `${text} ${at}` : text);
const put = (deal: Deal): void => keep([deal, ...deals().filter((one) => dealKey(one) !== dealKey(deal))]);
/** What they have of this trade. (Whoever lost their computer has another text for what is left of a lot.) */
const dealOf = ({ text, ends, ...one }: Pick<OfferSeen, 'text' | 'give' | 'want' | 'least' | 'ends'>, isLot: boolean): Deal | undefined =>
  deals().find((deal) => deal.text === text || (isLot && isSame(deal, one) && Math.floor(deal.until / 1000) * 1000 === ends));
const change = (key: string, by: Partial<Deal>): void => keep(deals().map((one) => (dealKey(one) === key ? { ...one, ...by } : one)));

export const forgetDeal = (key: string): void => keep(deals().filter((one) => dealKey(one) !== key || one.over === undefined));

/** How it stands with one of them, for the player:
 *  - `open`: it can be bought;
 *  - `way`: something is on its way to Chia, or not there for long enough yet: until then Chia can still undo it, and what
 *    comes in its place may be somebody else's;
 *  - `done`: they are sold, or theirs;
 *  - `back`, `ended`: they have them still;
 *  - `rest`: the time of a lot is up, and what is left of it waits for them to take it back;
 *  - `lost`: they didn't get what they wanted to buy, and paid nothing. (Nobody can say that before the node does.) */
export type Standing = 'open' | 'way' | 'done' | 'back' | 'ended' | 'rest' | 'lost';
export function standing({ k, word, asOf, moving, got, at, until, apart }: Deal, now = Date.now()): Standing {
  if (word === 'ended' && apart) return moving ? 'way' : 'rest';
  if (word === 'back' && moving) return 'way';
  // (Chia may know nothing that is in it: for a while, where the node hears of it from one that is behind, and for good where
  // a test network began anew. So that is over a day after its end.)
  if (word === 'unknown' && now < until + DAY) return k === 'sells' ? 'open' : 'way';
  if (k === 'sells') return word === 'paid' ? 'done' : word === 'back' ? 'back' : word === 'ended' || word === 'unknown' ? 'ended' : word === 'landing' || moving ? 'way' : 'open';
  if (word === 'paid') return got ? 'done' : 'lost';
  if (word === 'back' || word === 'ended' || word === 'unknown') return 'lost';
  return word === 'landing' || moving || Math.abs((asOf ?? at) - at) < ON_ITS_WAY ? 'way' : 'lost';
}
const isOver = (how: Standing): boolean => how !== 'open' && how !== 'way' && how !== 'rest';
/** Can somebody buy these of the player's just now? (Their node says for some minutes after the end that they are still
 *  open: somebody may have paid at the last moment.) */
export const canGo = (deal: Deal, now: number): boolean => deal.k === 'sells' && standing(deal, now) === 'open' && deal.until > now;

// ── What there is to buy ─────────────────────────────────────────────────────

/** What the node said of these texts, and when; null for what is no such text, or what it never told of. */
const saw = new Map<string, { at: number; is: OfferSeen | null }>();
const MOST_SEEN = 2_000;
function sawThat(text: string, is: OfferSeen | null, at = Date.now()): void {
  if (saw.size >= MOST_SEEN) saw.clear();
  saw.set(text, { at, is });
}

/** What isn't on the screen, by what the node said of it last, but may be there again: it could tell nothing of it, or
 *  somebody is about to have it, which Chia can still undo. And what came from outside of the game, until the node has
 *  looked at that. */
let hidden: { texts: string[]; at: number } = { texts: [], at: -Infinity };
/** All that is for sale now, but for what is by players who are BLOCKed. */
export function sharesNow(now = Date.now()): ForSale[] {
  const net = paysOn();
  const texts: string[] = [];
  hidden = { texts, at: now };
  const sawOf = (text: string, isOutside: boolean): OfferSeen | null | undefined => {
    const is = saw.get(text)?.is;
    if (is === null || (is === undefined && isOutside) || is?.word === 'landing' || is?.word === 'unknown' || (is?.word === 'back' && is.moving)) texts.push(text);
    return is;
  };
  if (!net) return [];
  const [heard, blocked] = [outsideNow(now), new Set<string>()];
  if (heard.length) for (const entry of sharesOfBlocked(now)) blocked.add(asShares(entry)?.text ?? '');
  return sharesOn(boardView(now), { net: net.id, bookOf: companyBook, sawOf, outside: heard.filter(({ text }) => !blocked.has(text)), companies: heard.length ? companies() : [] }, now);
}
/** Is there anything on the board that this game can't show, as its node is not on that network? */
export const isElsewhere = (): boolean => !paysOn() && (boardView()?.shares.length ?? 0) > 0;

/** Whose shares on Chia had this short name first, as far as the node was asked; null for nobody's. */
const firsts = new Map<string, { at: number; asset: string | null }>();
/** Is that company the first of its short name? Undefined as long as nobody knows. */
export function isFirst({ known, code, asset }: Pick<ForSale, 'known' | 'code' | 'asset'>): boolean | undefined {
  if (known?.chia) return known.chia.isFirst;
  const first = firsts.get(code);
  return first && first.asset === asset;
}

/** Have the game look for the book of whose it is: it comes once somebody who has it plays at the same time. */
export const lookUpBook = ({ co }: Pick<ShareTerms, 'co'>): void => lookFor(co);

/** Why nobody should buy any of it, or can; null if they can. */
export function whyNotBuy(co: string, asset: string, now = Date.now()): string | null {
  const company = companyBook(co, now);
  if (!company) return 'Whose shares these are is in the book of the company. Look that up first.';
  if (company.unread || !company.chia) return CANT_TELL;
  if (company.chia.asset !== asset) return 'By the book of the company these are none of its shares.';
  const before = company.doubts.find(({ k }) => k === 'before');
  if (before) return doubtWords(company, before);
  return isClosed(company, now) ? 'This company is closed. Its shares are good for nothing any more.' : null;
}
/** How many of those that are left somebody can buy. */
export function choiceWords({ left, least = left }: Pick<ForSale, 'left' | 'least'>): string {
  const most = Math.floor(left - least); // (another program can have bought parts of a share)
  if (most < least) return `You can buy ${left === 1 ? 'the one that is left' : `all ${left} of them, and no fewer`}.`;
  return most + 1 === left ? `You can buy 1 to ${left} of them.` : `You can buy ${least === most ? least : `${least} to ${most}`} of them, or all ${left}.`;
}
/** (What is kept of a trade needs an end: a thing that had none is waited for as long as one of the game's stands at most.) */
const termsOf = ({ co, company, code, asset, net, shares, price, least, text, until }: ShareTerms): ShareTerms =>
  ({ co, company, code, asset, net, shares, price, ...(least !== undefined && { least }), text, until: until === Infinity ? Date.now() + 7 * DAY : until });
/** Buy these, for what is asked: so many of a lot. */
export async function buy(sale: ForSale, shares = sale.left): Promise<Move> {
  const net = paysOn();
  if (!net) return { say: NO_NET };
  const { co, asset, text, company: name, least } = sale;
  const no = whyNotBuy(co, asset);
  if (no) return { say: no };
  if (!canBuy(shares, sale)) return { say: choiceWords(sale) };
  const amount = Math.round(shares * UNITS);
  const read = await askOffers({ op: 'check', text, part: amount });
  if (!read.ok) {
    if (read.why === 'gone' || read.why === 'fewer') saw.delete(text); // (so that it is asked for at once)
    return { say: noOfferWords(read, net, 'buy') };
  }
  const { offer } = read;
  if (offer?.fee === undefined || (least !== undefined && !offer.own && (offer.left === undefined || offer.cost === undefined))) return { say: NOT_READ };
  const before = saw.get(text)?.is;
  sawThat(text, { ...before, ...offer, word: 'open', moving: false, got: false });
  if (!isSame(sale, offer)) return { say: 'What the seller has signed is not what it says here.' };
  if (offer.own) {
    // (They sold it at another computer. If that is lost, this is where they find it again.)
    if (!dealOf({ ...offer, text }, least !== undefined)) put({ ...termsOf(sale), k: 'sells', at: Date.now(), word: 'open', ...(least !== undefined && { left: sale.left, told: 0 }) });
    return { say: 'These are your own. You can take them back under MINE.' };
  }
  const { give, want, fee, cost: price = want.amount } = offer;
  const company = companyBook(co)!;
  const against = company.doubts.map((doubt) => ` But: ${doubtWords(company, doubt)}`).join('');
  return {
    ask: `Buy ${sharesWords(shares)} of ${name} for ${coinsOf(price, net)}? The network takes ${feeOf(fee, net)} on top.${against}`,
    async go(): Promise<Done> {
      const still = whyNotBuy(co, asset);
      if (still) return { say: still };
      const sent = await askOffers({ op: 'take', text, give: { ...give, amount }, want: { ...want, amount: price }, fee });
      if (!sent.ok && sent.why !== 'silent') {
        saw.delete(text);
        return { say: noOfferWords(sent, net, 'buy') };
      }
      const { coin, after = before?.parts?.length ?? 0 } = sent.sent ?? {};
      put({
        ...termsOf(sale), k: 'buys', at: Date.now(), word: 'open', shares, price, ...(least !== undefined && { after }),
        ...(coin !== undefined && { coin }), ...(!sent.ok && { unheard: true as const }),
      });
      if (!sent.ok) askedAt = -Infinity; // (the node may know better by now)
      moves(co);
      return sent.ok ? { say: 'They are on their way to your wallet. That takes some minutes.', isDone: true }
        : { say: 'Your node gave no answer. It may have bought them all the same: this page says so in some minutes.', isDone: true };
    },
  };
}

// ── What the player sells ────────────────────────────────────────────────────

/** What is in the player's wallet of a company's shares. */
export interface Stock {
  company: Company;
  units: number;
  /** …of which so many lie in nothing that is for sale already, or on its way. */
  free: number;
}
let stock: { at: number; after: number; of: Map<string, { units: number; free: number }> } | null = null;
let stockWanted = -Infinity;
/** So many times what is in there has changed, or what of it lies still, by what this game did or heard. (What was counted
 *  `after` fewer of them is old.) */
let changes = 0;
/** Something of this company's goes out of the wallet, or comes in. */
function moves(co: string): void {
  changes += 1;
  sentOff(co);
}
/** The companies whose shares they could have. */
const companies = (): (Company & { chia: object })[] => [...myCompanies(), ...watched()].filter((one): one is Company & { chia: object } => one.chia !== undefined);
/** Of which companies they have shares, for as long as somebody asks: null until the node has looked. (An old count stays
 *  until there is another one, where somebody is looking at it, but nobody begins with it.) */
export function sharesStock(now = Date.now()): Stock[] | null {
  if (stock?.after !== changes && Math.abs(now - stockWanted) >= SHOWN_MS) stock = null;
  stockWanted = now;
  if (!stock) return null;
  return companies().flatMap((company) => {
    const has = stock!.of.get(company.chia!.asset);
    return has && has.units >= UNITS ? [{ company, ...has }] : [];
  });
}

/** What some of a company's shares went for, as Chia has it. */
export interface Past {
  /** The latest first. */
  sales: readonly SaleSeen[];
  /** There may be more than those. */
  isMore: boolean;
}
let past: (Past & { asset: string; at: number }) | null = null;
let pastWanted = { asset: '', at: -Infinity };
/** For as long as somebody asks: null until the node has looked. */
export function pastSales(asset: string, now = Date.now()): Past | null {
  pastWanted = { asset, at: now };
  return past?.asset === asset ? past : null;
}

export const standingNow = (): Deal[] => deals().filter(({ k, over }) => k === 'sells' && over === undefined);

/** How long some can stand for sale, in days. */
export const SELL_DAYS = [1, 3, 7] as const;
const DAY = 24 * 60 * 60_000;

/** Put so many shares of theirs up for sale, each for so many mojos, as a lot of which a buyer takes `least` at least, or
 *  only together, and `outside` of the game as well. (What the wallet signs names its coins, and who sells them stands
 *  beside that on the board: so they are told who can see it.) */
export async function sell(co: string, shares: number, each: number, days: number, least?: number, outside = false): Promise<Move> {
  const [company, net] = [companyBook(co), paysOn()];
  if (!net) return { say: NO_NET };
  if (!company?.chia) return { say: CANT_TELL };
  const { name, chia: { asset, code } } = company;
  const no = whyNotBuy(co, asset); // (What nobody could buy isn't put up.)
  if (no) return { say: no };
  if (!Number.isInteger(shares) || shares < 1) return { say: 'Say how many, in whole shares.' };
  const inParts = least !== undefined;
  if (inParts && !(Number.isInteger(least) && least >= 1 && 2 * least <= shares)) return { say: 'They go in parts only if a buyer can take half of them, or fewer.' };
  const price = shares * each;
  if (!(price >= LEAST_PRICE)) return { say: `Ask for ${coinsOf(LEAST_PRICE, net)} in all at least.` };
  if (inParts && least * each < LEAST_PRICE) return { say: `Ask for ${coinsOf(LEAST_PRICE, net)} at least for ${sharesWords(least)}, or have a buyer take more of them.` };
  if (price > Number.MAX_SAFE_INTEGER) return { say: 'Nobody has that much.' };
  if (standingNow().length >= MOST_OPEN) return { say: `You have shares up for sale ${MOST_OPEN} times. Take some back first.` };
  const ends = Date.now() + days * DAY;
  const trade = { give: { asset, amount: shares * UNITS }, want: { amount: price }, ends, ...(inParts && { least: least * UNITS }) };
  const can = await askOffers({ op: 'weigh', ...trade });
  if (!can.ok) return { say: noOfferWords(can, net, 'offer') };
  const { holds } = can;
  if (holds === undefined) return { say: NOT_READ };
  // (What is left of a lot is no longer in the wallet.)
  const has = (stock?.of.get(asset)?.units ?? 0) / UNITS - standingNow().filter((one) => one.asset === asset && !one.apart).reduce((sum, one) => sum + one.shares, 0);
  const lies = holds > shares * UNITS ? ` ${sharesWords(holds / UNITS)} of yours lie still for that, as they are in one piece.` : '';
  const loses = givesUp(has, shares).map((needs) => (needs === ALONE ? ` With fewer than ${ALONE} you no longer appoint its managers alone.` : ` With fewer than ${STOPS_A_SALE} its modules can be sold without you.`)).join('');
  const whose = !inParts ? 'Whoever pays first has them'
    : `Buyers can take ${least === 1 ? 'any number of them' : `${least} of them or more`}`;
  const rest = inParts ? ' Once somebody has bought some, the others lie on Chia by themselves, and have no vote until they are sold or you take them back. When the time is up, you have to take back what is left.' : '';
  return {
    ask: `Sell ${sharesWords(shares)} of ${name} for ${coinsOf(price, net)}? ${whose}, until ${dayWords(ends)}, also while you are away. Everybody can see which wallet is yours then, and all that it does on Chia.${outside ? ` ${outsideWords(inParts)}` : ''}${rest}${lies}${loses}`,
    async go(): Promise<Done> {
      const made = await askOffers({ op: 'make', ...trade, holds });
      changes += 1;
      if (made.why === 'silent') {
        ownWanted = true;
        return { say: 'Your node gave no answer. Look under MINE if they are for sale before you try it again.' };
      }
      if (!made.ok) return { say: noOfferWords(made, net, 'offer') };
      const text = made.offer?.text;
      if (!text) return { say: NOT_READ };
      put({ k: 'sells', at: Date.now(), word: 'open', co, company: name, code, asset, net: net.id, shares, price, ...(inParts && { least, left: shares, told: 0 }), ...(outside && { outside: true as const }), text, until: ends });
      tidyBoard();
      return { say: 'They are for sale.', isDone: true };
    },
  };
}

/** (Not every wallet knows the kind of offer that goes in parts.) */
const outsideWords = (inParts: boolean): string =>
  `Your Splash program tells others outside of the game, too: whoever hears of it there can buy with ${inParts ? 'a wallet that takes offers in parts' : 'any wallet'}.`;
/** Show these outside of the game as well, for as long as they are for sale. */
export async function showOutside(deal: Deal): Promise<Move> {
  const { shares, left = shares, company, least } = deal;
  return {
    ask: `Show ${sharesWords(left)} of ${company} outside of the game as well? ${outsideWords(least !== undefined)} Once told, only taking the shares back ends it.`,
    async go(): Promise<Done> {
      change(dealKey(deal), { outside: true });
      return { say: '', isDone: true };
    },
  };
}
/** …or no longer. (Whoever heard of them can still buy them.) */
export const hideOutside = (deal: Deal): void => change(dealKey(deal), { outside: undefined });

/** No longer sell these. */
export async function takeBack(deal: Deal): Promise<Move> {
  const { text, co, company, shares } = deal;
  const net = paysOn();
  if (!net) return { say: NO_NET };
  const read = await askOffers({ op: 'check', text });
  if (!read.ok) {
    askedAt = -Infinity; // (what became of it is asked for at once)
    return { say: noOfferWords(read, net, 'back') };
  }
  const { offer } = read;
  if (offer?.fee === undefined || !offer.own) return { say: NOT_READ };
  const { fee, left: rest } = offer;
  const left = rest === undefined ? shares : rest / UNITS;
  const still = standing(deal) === 'rest' ? '' : ' Until Chia has it, in some minutes, somebody can still buy them.';
  return {
    ask: `${left < shares ? `Take back the rest, ${sharesWords(left)} of ${company}` : `Take ${sharesWords(shares)} of ${company} back`}? That takes ${feeOf(fee, net)} for the network.${still}`,
    async go(): Promise<Done> {
      const sent = await askOffers({ op: 'back', text, fee });
      if (!sent.ok && sent.why !== 'silent') {
        askedAt = -Infinity;
        return { say: noOfferWords(sent, net, 'back') };
      }
      change(dealKey(deal), { back: true, moving: true, ...(!sent.ok && { unheard: true as const }) });
      if (!sent.ok) askedAt = -Infinity;
      moves(co);
      tidyBoard();
      return sent.ok ? { say: 'They are on their way back.', isDone: true } : { say: 'Your node gave no answer. It may have taken them back all the same: this page says so in some minutes.', isDone: true };
    },
  };
}

// ── Once a second ────────────────────────────────────────────────────────────

const [SOON_MS, OWN_MS, SCREEN_MS, STOCK_MS] = [20_000, 2 * 60_000, 60_000, 20_000];
/** Who had a short name first hardly ever changes. And what is in the wallet matters little while nobody looks at it: only the
 *  companies of which there are shares in there are to stay on the player's list (companyBooks.ts). */
const SELDOM_MS = 60 * 60_000;
/** What the page shows counts for so long. */
const SHOWN_MS = 3_000;
const MOST_CODES = 500;

/** When the player's own were asked for last, … */
let askedAt = -Infinity;
/** …when they looked at these, … */
let ownShownAt = -Infinity;
/** …and is all to be asked for that the node has of theirs? Some may not be on this list. */
let ownWanted = false;
/** When the wallet was counted last while nobody looked. */
let countedAt = -Infinity;
let shown: { texts: readonly string[]; codes: readonly string[]; at: number } = { texts: [], codes: [], at: -Infinity };
let isAsking = false;
let restsUntil = -Infinity;
const news: string[] = [];

/** These are on the screen now, and what these short names stand for. */
export function lookInto(sales: readonly Pick<ForSale, 'text' | 'code' | 'known'>[], now = Date.now()): void {
  shown = { texts: sales.map(({ text }) => text), codes: [...new Set(sales.flatMap(({ code, known }) => (known ? [] : [code])))], at: now };
}
/** The player looks at what is theirs, for as long as this is called. */
export function lookForOwn(now = Date.now()): void {
  ownWanted ||= Math.abs(now - ownShownAt) >= SHOWN_MS;
  ownShownAt = now;
}

const isDue = (at: number | undefined, every: number, now: number): boolean => at === undefined || Math.abs(now - at) >= every;

/** The next thing to ask the node for, if any. Says whether it had an answer. */
function next(now: number): (() => Promise<boolean>) | null {
  const going = deals().filter(({ over }) => over === undefined);
  const isSoon = Math.abs(now - ownShownAt) < SHOWN_MS || going.some((one) => standing(one, now) === 'way' || one.back);
  if (going.length && isDue(askedAt, isSoon ? SOON_MS : OWN_MS, now)) return () => look([...new Set(going.map(({ text }) => text))], now);
  if (ownWanted) return findOwn;
  const isShown = Math.abs(now - shown.at) < SHOWN_MS;
  const [texts, maybe] = [isShown ? shown.texts : [], Math.abs(now - hidden.at) < SHOWN_MS ? hidden.texts : []];
  const late = [...new Set([...texts, ...maybe])].filter((text) => isDue(saw.get(text)?.at, SCREEN_MS, now));
  if (late.length) return () => look(late, now);
  const outside = nextOutside(now, going.filter((one) => one.outside && !one.back && canGo(one, now)).map(({ text }) => text), () => companies().map(({ chia }) => chia!.asset));
  if (outside) return outside;
  if (Math.abs(now - stockWanted) < SHOWN_MS && (stock?.after !== changes || isDue(stock.at, STOCK_MS, now))) return () => count(now);
  const { asset } = pastWanted;
  if (Math.abs(now - pastWanted.at) < SHOWN_MS && (past?.asset !== asset || isDue(past.at, SCREEN_MS, now))) return () => readPast(asset, now);
  const code = isShown ? shown.codes.find((one) => isDue(firsts.get(one)?.at, SELDOM_MS, now)) : undefined;
  if (code !== undefined) return () => whoIsFirst(code, now);
  if (!isDue(countedAt, SELDOM_MS, now)) return null;
  countedAt = now;
  // (Nothing else has to wait where the node can't tell.)
  return watched().some(({ chia }) => chia) ? async () => (await count(now), true) : null;
}

/** Looked at once a second (main.ts tendVentures). */
export async function tendShares(now = Date.now()): Promise<void> {
  if (!paysOn()) return;
  if (isDue(tidiedAt, TIDY_MS, now)) tidyBoard(now);
  if (isAsking || now < restsUntil) return;
  const ask = next(now);
  if (!ask) return;
  isAsking = true;
  restsUntil = -Infinity;
  try {
    if (!(await ask())) restsUntil = now + SOON_MS;
  } finally {
    isAsking = false;
  }
}

async function look(texts: readonly string[], now: number): Promise<boolean> {
  // (Those that were asked for the longest ago.)
  const some = [...texts].sort((one, other) => (saw.get(one)?.at ?? 0) - (saw.get(other)?.at ?? 0)).slice(0, MOST_LOOKED);
  const { ok, seen } = await askOffers({ op: 'look', offers: some });
  if (!ok || seen?.length !== some.length) return false;
  // (Where the node can't tell now, it is what it was, and nothing is new.)
  some.forEach((text, i) => sawThat(text, seen[i] ?? saw.get(text)?.is ?? null, now));
  if (deals().every(({ text, over }) => over !== undefined || !isDue(saw.get(text)?.at, SOON_MS, now))) askedAt = now;
  heard(some.filter((_, i) => seen[i]), now);
  return true;
}

/** What the node says of the player's own. */
function heard(texts: readonly string[], now: number): void {
  const theirs = new Set(deals().flatMap(({ coin }) => coin ?? []));
  keep(deals().map((deal) => {
    const is = texts.includes(deal.text) && deal.over === undefined ? saw.get(deal.text)?.is : undefined;
    if (!is) return deal;
    const { parts, left } = is;
    const { unheard, ...known } = deal;
    const says = !parts ? { word: is.word, moving: is.moving, got: is.got } : deal.k === 'buys' ? boughtOf(deal, is, theirs)
      : { word: is.word, moving: is.moving, left: left! / UNITS, apart: is.apart, told: tellOfBuyers(deal, parts) };
    // (Now the node knows of it, one way or the other.)
    const after: Deal = { ...known, ...says, asOf: now, ...(unheard && says.word === 'open' && !says.moving && { unheard }) };
    const how = standing(after, now);
    if ((how === 'way' && standing(deal, now) === 'open') || after.left !== deal.left) moves(deal.co);
    if (after.apart && after.word === 'ended' && deal.word !== 'ended') {
      news.push(`📜 The time is up, and nobody bought ${after.left} of your ${sharesWords(deal.shares)} of ${deal.company}. Take the rest back under MINE on the MARKET: until then it has no vote.`);
    }
    if (!isOver(how)) return after;
    moves(deal.co);
    if (deal.k === 'buys' && how === 'done') walletHas(deal.co, true);
    tellOf(after, how);
    return { ...after, over: now };
  }));
}

/** What became of some that they bought out of a lot, in the words for what is bought whole. `theirs`: what all their deals
 *  brought them, as far as that is known. */
function boughtOf({ coin: ours, shares, after = 0 }: Deal, { word, moving, parts = [] }: OfferSeen, theirs: Set<string>): Pick<Deal, 'word' | 'moving' | 'got'> & { coin?: string } {
  // (Where the node gave no answer nobody knows which it is: then it is one of just as many, and of no other deal.)
  const it = parts.find(({ coin, amount }, i) => coin !== undefined && (ours === undefined ? i >= after && amount === Math.round(shares * UNITS) && !theirs.has(coin) : coin === ours));
  if (it) {
    theirs.add(it.coin!);
    return { word: it.landing ? 'landing' : 'paid', moving: false, got: true, coin: it.coin };
  }
  // Somebody else has what was the next part then. (For some minutes that can still be undone, and theirs be there after all.)
  const other = ours !== undefined && parts[after];
  return other ? { word: other.landing ? 'landing' : 'paid', moving: false, got: false } : { word, moving, got: false };
}

/** Tells of whoever bought from a lot of theirs, once that is for good. Says how many they know of then. */
function tellOfBuyers({ company, shares, told = 0 }: Deal, parts: readonly Part[]): number {
  const [net, paid] = [paysOn(), parts.filter(({ landing }) => !landing)];
  // (Another program can buy parts of a share, and as shares 4.1 + 4.1 + 4.1 would not come to 12.3.)
  const all = (of: readonly Part[]): [shares: number, cost: number] => [of.reduce((sum, { amount }) => sum + amount, 0) / UNITS, of.reduce((sum, { cost }) => sum + cost, 0)];
  const fresh = paid.slice(told);
  if (fresh.length) {
    const [some, cost] = all(fresh);
    const what = `${some === shares ? 'your' : `${some} of your`} ${sharesWords(shares)} of ${company}`;
    const forSo = net ? ` for ${coinsOf(cost, net)}` : '';
    const last = all(paid)[0] < shares ? '' : some < shares ? ' Those were the last of them.' : '';
    news.push(`📜 ${fresh.length === 1 ? `Somebody bought ${what}${forSo}` : `${upper(what)} were bought in ${fresh.length} parts${forSo}`}.${last} The test coins are in your wallet.`);
  }
  return Math.max(told, paid.length);
}

function tellOf({ k, company, shares, price, word, told }: Deal, how: Standing): void {
  const net = paysOn();
  const what = `${sharesWords(shares)} of ${company}`;
  if (k === 'sells') {
    if (told) return; // (of each buyer, as they came)
    if (how === 'done') news.push(`📜 Somebody bought your ${what}${net ? ` for ${coinsOf(price, net)}` : ''}. The test coins are in your wallet.`);
    else if (how === 'ended') news.push(`📜 Nobody bought your ${what} in time. You can sell them again.`);
  } else if (how === 'done') news.push(`📜 The ${what} that you bought ${shares === 1 ? 'is' : 'are'} in your wallet. Show in VENTURES that ${shares === 1 ? 'it is' : 'they are'} yours, and you have a vote.`);
  else news.push(`📜 You did not get the ${what}${word === 'paid' ? ', as somebody else was first' : word === 'back' ? ', as the seller took them back' : ''}. You paid nothing.`);
}
/** What is new for the player with their trades, each thing once, … */
export const tradeNews = (): string[] => news.splice(0);
/** …and with their companies as well. */
export const newsToTell = (): { text: string }[] => [...newsOfBooks(), ...tradeNews().map((text) => ({ text }))];

/** Whose shares nobody here can tell. */
const UNKNOWN = { co: '', company: 'a company that this game does not know', code: '' };
/** All that the node has of the player's own: some may have been made by a game that is not here any more, or that had no
 *  answer to it. */
async function findOwn(): Promise<boolean> {
  const { ok, why, seen } = await askOffers({ op: 'look', offers: [] });
  if (why === 'off') ownWanted = false; // (without a wallet there are none)
  if (!ok || !seen) return why === 'off';
  ownWanted = false;
  const [net, now] = [paysOn(), Date.now()];
  for (const one of seen) {
    if (!net || !one?.text || !(['open', 'landing'].includes(one.word) || one.apart) || one.want.asset !== undefined || one.give.amount % UNITS) continue;
    const { text, give, want, ends, word, moving, least, left, apart } = one;
    const known = companies().find(({ chia }) => chia!.asset === give.asset);
    // (Of whose shares they are this computer may lack the book. The player has said so on the board, then.)
    const of = known ? { co: known.id, company: known.name, code: known.chia!.code } : listed().find((sale) => sale.text === text);
    // (What is left of a lot does not come home by itself.)
    const had = dealOf(one, apart !== undefined);
    if (!(of || had || apart)) continue;
    const { co, company, code } = of ?? had ?? UNKNOWN;
    if (had) change(dealKey(had), { co, company, code });
    else put({
      k: 'sells', at: now, word, moving, co, company, code, asset: give.asset!, net: net.id, shares: give.amount / UNITS, price: want.amount, text, until: ends, ...(moving && { back: true as const }),
      ...(least !== undefined && { least: least / UNITS, left: left! / UNITS, apart }),
    });
  }
  tidyBoard(now);
  return true;
}

async function count(now: number): Promise<boolean> {
  const after = changes;
  const assets = [...new Set(companies().map(({ chia }) => chia!.asset))].slice(0, MOST_LOOKED);
  const reply: SharesReply = assets.length ? await askShares({ op: 'have', assets }) : { ok: true, have: [] };
  const { have } = reply;
  trouble.stock = wordsOf(reply, have?.length === assets.length);
  if (trouble.stock) return false;
  const of = new Map(assets.map((asset, i) => [asset, have![i]]));
  stock = { at: now, after, of };
  for (const { id, chia } of watched()) {
    const has = of.get(chia?.asset ?? '');
    if (has) walletHas(id, has.units > 0);
  }
  return true;
}

async function readPast(asset: string, now: number): Promise<boolean> {
  const reply = await askShares({ op: 'sales', asset });
  trouble.past = wordsOf(reply, reply.sales !== undefined);
  if (trouble.past) return false;
  past = { asset, at: now, sales: reply.sales!, isMore: reply.more === true };
  return true;
}

/** Why the node couldn't say it when it was asked last; '' if it could. */
const trouble = { stock: '', past: '' };
const wordsOf = (reply: SharesReply, isThere: boolean): string => (!reply.ok ? noWords(reply, paysOn() ?? MAINNET) : isThere ? '' : NOT_READ);
/** Why there is no word yet of what is in the wallet, or of what shares went for. */
export const whyNone = (of: keyof typeof trouble): string => trouble[of];

async function whoIsFirst(code: string, now: number): Promise<boolean> {
  const { ok, first, why } = await askShares({ op: 'code', code });
  if (!ok && why !== 'refused') return false;
  if (firsts.size >= MOST_CODES) firsts.clear();
  firsts.set(code, { at: now, asset: first?.asset ?? null }); // (what is refused is no short name that a company can have)
  return true;
}

/** How often the board is looked at for what is missing there, or over. */
const TIDY_MS = 15_000;
let tidiedAt = -Infinity;
/** What was put there. (Once: the board itself puts back what gets lost. And nobody could read some of it, if it were
 *  put there over and over.) */
const told = new Set<string>();

/** What the player says on the board of shares that they sell. */
const listed = (): ShareSale[] => myEntries().flatMap((entry) => asShares(entry) ?? []);
/** What the player sells is on the board, and nothing else of theirs. */
function tidyBoard(now = Date.now()): void {
  tidiedAt = now;
  const mine = deals().filter(({ k }) => k === 'sells');
  if (!mine.length) return;
  const up = listed().filter(({ until }) => until > now);
  for (const deal of mine) {
    const there = up.filter(({ text }) => text === deal.text);
    const how = standing(deal, now);
    if (deal.back || isOver(how)) for (const { entry } of there) endListing(entry.id, how === 'done' ? 'sold' : 'back');
    else if (how === 'open' && deal.co && !there.length && deal.until > now && !told.has(deal.text)) {
      told.add(deal.text);
      tellBoard(sharesIn(deal), { until: deal.until });
    }
  }
  if (mine.some(({ over }) => over === undefined)) wantBoard(now);
}

export function forgetSharesForTest(): void {
  all = null;
  saw.clear();
  firsts.clear();
  told.clear();
  [stock, past] = [null, null];
  pastWanted = { asset: '', at: -Infinity };
  [trouble.stock, trouble.past] = ['', ''];
  [askedAt, ownShownAt, stockWanted, countedAt, tidiedAt, restsUntil] = [-Infinity, -Infinity, -Infinity, -Infinity, -Infinity, -Infinity];
  [ownWanted, isAsking] = [false, false];
  shown = { texts: [], codes: [], at: -Infinity };
  hidden = { texts: [], at: -Infinity };
  news.length = 0;
  forgetOutsideForTest();
}
