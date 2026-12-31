/**
 * ⛓️🤝 What this computer's node does for a trade on Chia (chia_offer.rs in ssf-p2p-node): so much of one thing for so
 * much of another, which whoever comes first can have until it ends, unless the seller takes it back before. It is a text
 * that the seller's wallet has signed. Whoever takes it pays and gets what it is for in the same moment, so the seller
 * may be away. What the game can ask its node for, and how it reads the answers; what is for sale on the market, and what
 * the player sold and bought there, is in sharesHere.ts.
 *
 * Some can be taken by several, each a part of it, at one price: a lot, for short. Once somebody has bought from a lot,
 * what is left of it lies on Chia by itself, out of the seller's wallet, and comes home only when they take it back.
 *
 * The player can also show theirs outside of the game, and hear of others from there (sharesOutside.ts).
 *
 * 🛑 On Chia's test network only, as payments between players are (pay.ts). A node on real coins refuses all of this.
 *
 * Pinned by chiaOffers.test.ts.
 */

import type { ChiaNetwork } from './chiaNetwork';
import { UNITS } from './companyOnChia';
import { upper } from './ore';
import { coinsOf, isAmount, paysOn, readAnswer } from './pay';
import { WHYS, isText, listOf, part, sharesWords, type SharesWhy } from './shares';

/** So many units, by what Chia knows them by; without that test coins, in mojos. */
export interface Goods {
  asset?: string;
  amount: number;
}
export interface Trade {
  give: Goods;
  want: Goods;
  /** Until when it can be taken: for ever, where it is Infinity. (Nothing of the game's is. Other wallets make some.) */
  ends: number;
  /** Of a lot: a buyer takes so much of what it gives, at least. */
  least?: number;
}

/** `fee`: no more than that for the network, in mojos: what the player was shown. */
export type OfferAsk =
  /** How much of what they give would lie still until then, and make it, with no more than that. */
  | ({ op: 'weigh' } & Trade)
  | ({ op: 'make'; holds: number } & Trade)
  /** What it says, and what it costs to take it, or the player's own back. `part`: so much of it. */
  | { op: 'check'; text: string; part?: number }
  | { op: 'take'; text: string; give: Goods; want: Goods; fee: number }
  | { op: 'back'; text: string; fee: number }
  /** What became of these; without any, of the player's own. */
  | { op: 'look'; offers: readonly string[] }
  /** Is there a Splash program at that port of the player's computer? */
  | { op: 'splash'; port: number }
  /** Hand one of the player's own to it. */
  | { op: 'show'; text: string; port: number }
  /** What it handed over that gives these. */
  | { op: 'heard'; assets: readonly string[] };

/** One `look` names no more than so many, … */
export const MOST_LOOKED = 32;
/** …and one `heard`. */
export const MOST_HEARD_OF = 64;

/** One that was made, or read. */
export interface Offer extends Trade {
  id: string;
  /** The player's own. */
  own: boolean;
  /** `make`: the text itself. */
  text?: string;
  /** `check`: what the network takes. */
  fee?: number;
  /** …and of a lot: how much is left of it, and what the part costs. */
  left?: number;
  cost?: number;
}

/** What became of one:
 *  - `open`: whoever comes first can have it;
 *  - `landing`: somebody has taken it, but not for long enough on Chia yet;
 *  - `paid`: …and it is theirs;
 *  - `back`: the seller took it back;
 *  - `ended`: nobody took it in time;
 *  - `unknown`: Chia knows nothing that is in it.
 *  Of a lot `landing` and `paid` are said of all of it, and the others of what is left. */
export type OfferWord = 'open' | 'landing' | 'paid' | 'back' | 'ended' | 'unknown';
const WORDS: readonly OfferWord[] = ['open', 'landing', 'paid', 'back', 'ended', 'unknown'];

/** What somebody bought out of a lot. */
export interface Part {
  amount: number;
  cost: number;
  /** Not for long enough on Chia yet. */
  landing: boolean;
  /** What came of it to the player's own wallet, as Chia knows it. */
  coin?: string;
}

export interface OfferSeen extends Trade {
  id: string;
  word: OfferWord;
  /** The player's own wallet has sent something that takes it, or takes it back. With `back`: that is not for long enough on
   *  Chia yet, and may still be undone. */
  moving: boolean;
  /** What it gave went to the player's wallet. */
  got: boolean;
  /** Of a lot: how much is left of it, the coin where that lies on Chia by itself, and what was bought, the first part
   *  first. */
  left?: number;
  apart?: string;
  parts?: Part[];
  /** Where none was named. */
  text?: string;
}

/** The Splash program of the player's, as their node finds it. */
export interface SplashSeen {
  /** One answers at that port. */
  runs: boolean;
  /** So many others are linked with it, if it tells. */
  peers?: number;
  /** Where it has to hand over what it hears. */
  hook?: string;
  /** So many offers of any kind it handed over in this run of the node, and when the last one. */
  heard: number;
  last?: number;
}
/** What it handed over, and when it did last. */
export interface Outside extends Trade {
  id: string;
  text: string;
  at: number;
}

export interface OffersReply {
  ok: boolean;
  why?: SharesWhy;
  /** The same in the node's words. */
  error?: string;
  /** With `short`: how much of it the wallet can give just now. */
  reach?: number;
  holds?: number;
  offer?: Offer;
  /** Of each that was asked for; null where that is no such text, or the chain gives no answer about it just now. */
  seen?: (OfferSeen | null)[];
  /** What comes to the wallet, and what the network takes. Of a lot also how Chia knows it, and how many parts were sold
   *  before: once there are more, and this is none of them, somebody else was first. */
  sent?: Goods & { fee: number; coin?: string; after?: number };
  /** It went out, and the chain gave no answer: a look at it will tell. */
  unanswered?: true;
  /** What Splash is like now, also after `show`. */
  splash?: SplashSeen;
  /** The latest first, and none of the player's own. */
  outside?: Outside[];
}
const SILENT: OffersReply = Object.freeze({ ok: false, why: 'silent' });

function goodsOf(value: unknown): Goods | undefined {
  const { asset, amount } = part(value);
  return isAmount(amount) && (asset === undefined || isText(asset)) ? { amount, ...(asset !== undefined && { asset }) } : undefined;
}
/** (The node tells the time in seconds.) */
function tradeOf(value: unknown): (Trade & { id: string }) | undefined {
  const { id, give: gives, want: wants, ends, least } = part(value);
  const [give, want] = [goodsOf(gives), goodsOf(wants)];
  if (!give || !want || !isText(id) || !(ends === undefined || isAmount(ends)) || !(least === undefined || isAmount(least))) return undefined;
  return { id, give, want, ends: ends === undefined ? Infinity : ends * 1000, ...(least !== undefined && { least }) };
}
function offerOf(value: unknown): Offer | undefined {
  const [trade, { own, text, fee, left, cost }] = [tradeOf(value), part(value)];
  return trade && { ...trade, own: own === true, ...(isText(text) && { text }), ...(isAmount(fee) && { fee }), ...(isAmount(left) && { left }), ...(isAmount(cost) && { cost }) };
}
function partOf(value: unknown): Part | undefined {
  const { amount, cost, landing, coin } = part(value);
  return isAmount(amount) && isAmount(cost) ? { amount, cost, landing: landing === true, ...(isText(coin) && { coin }) } : undefined;
}
function seenOf(value: unknown): OfferSeen | null | undefined {
  if (value === null) return null;
  const [trade, { word: says, moving, got, text, left, apart, parts: bought }] = [tradeOf(value), part(value)];
  const word = WORDS.find((known) => known === says);
  if (!trade || !word) return undefined;
  const seen = { ...trade, word, moving: moving === true, got: got === true, ...(isText(text) && { text }) };
  if (trade.least === undefined) return seen;
  const parts = listOf(bought, partOf);
  return isAmount(left) && parts ? { ...seen, left, ...(isText(apart) && { apart }), parts } : undefined;
}
function sentOf(value: unknown): OffersReply['sent'] {
  const [goods, { fee, coin, after }] = [goodsOf(value), part(value)];
  return goods && isAmount(fee) ? { ...goods, fee, ...(isText(coin) && isAmount(after) && { coin, after }) } : undefined;
}
function splashOf(value: unknown): SplashSeen | undefined {
  const { runs, peers, hook, heard, last } = part(value);
  return typeof runs === 'boolean' && isAmount(heard) ? { runs, ...(isAmount(peers) && { peers }), ...(isText(hook) && { hook }), heard, ...(isAmount(last) && { last: last * 1000 }) } : undefined;
}
function outsideOf(value: unknown): Outside | undefined {
  const [trade, { text, at }] = [tradeOf(value), part(value)];
  return trade && isText(text) && isAmount(at) ? { ...trade, text, at: at * 1000 } : undefined;
}

/** The node's answer out of its envelope, or null for anything else. */
export function readOffersReply(payload: unknown, net: ChiaNetwork): OffersReply | null {
  const raw = readAnswer(payload);
  if (!raw) return null;
  if (raw.net !== net.id) return { ok: false, why: 'mainnet' };
  const read: Partial<OffersReply> = {
    reach: isAmount(raw.reach) ? raw.reach : undefined,
    holds: isAmount(raw.holds) ? raw.holds : undefined,
    offer: offerOf(raw.offer),
    seen: listOf(raw.seen, seenOf),
    sent: sentOf(raw.sent),
    unanswered: isText(raw.unanswered) ? true : undefined,
    splash: splashOf(raw.splash),
    outside: listOf(raw.outside, outsideOf),
  };
  return {
    ok: raw.ok,
    ...(raw.ok ? {} : { why: WHYS.find((why) => why === raw.why) ?? 'refused' }),
    ...(isText(raw.error) && { error: raw.error }),
    ...Object.fromEntries(Object.entries(read).filter(([, value]) => value !== undefined)),
  };
}

// ── The way to the node ──────────────────────────────────────────────────────

/** Hands the node a request, and back what its answer holds, or null where none came. */
export type OffersLane = (ask: OfferAsk) => Promise<unknown>;
let lane: OffersLane | null = null;
/** main.ts lays it. */
export function setOffersLane(to: OffersLane | null): void {
  lane = to;
}

export async function askOffers(ask: OfferAsk): Promise<OffersReply> {
  const net = paysOn();
  if (!lane || !net) return { ok: false, why: 'mainnet' };
  const payload = await lane('ends' in ask ? { ...ask, ends: Math.floor(ask.ends / 1000) } : ask).catch(() => null);
  return readOffersReply(payload, net) ?? SILENT;
}

// ── Words ────────────────────────────────────────────────────────────────────

/** Why it did nothing, in a sentence of its own: where shares were to be offered, bought, or taken back. */
export function noOfferWords({ why, error, reach = 0 }: OffersReply, net: ChiaNetwork, was: 'offer' | 'buy' | 'back'): string {
  switch (why) {
    case 'mainnet':
      return "That works on Chia's test network only.";
    case 'off':
      return 'Your node has no wallet on Chia. The Bank can make you one.';
    case 'chain':
      return 'The Chia network does not answer just now. Try again in a moment.';
    case 'silent':
      return "This computer's node does not answer. Try again in a moment.";
    case 'empty':
      return was === 'offer' ? 'There are none of its shares in your wallet.' : `Your wallet has no test coins${was === 'back' ? " for the network's fee" : ''}. Get some in the Bank first.`;
    case 'short':
      if (was === 'offer') return `You can offer ${sharesWords(Math.floor(reach / UNITS))} at once just now, and no more.`;
      return was === 'buy' ? `Your wallet can pay ${coinsOf(reach, net)} just now, and no more.` : "Your wallet has too few test coins for the network's fee.";
    case 'busy':
      return was === 'offer' ? 'All of its shares in your wallet are for sale already, or on their way somewhere.' : 'Your wallet waits for something else to reach Chia. Try again in a few minutes.';
    case 'gone':
      return `${upper(error || 'that is over')}.`;
    case 'fewer': {
      const left = Math.floor(reach / UNITS);
      return `${upper(sharesWords(left))} ${left === 1 ? 'is' : 'are'} left by now. Look at it again.`;
    }
    case 'other':
      return was === 'offer' ? 'More of your shares would lie still for it now than you were shown. Look at it again.' : 'It is not what you were shown a moment ago. Look at it again.';
    default:
      return `${upper(error || 'it was refused')}.`;
  }
}
