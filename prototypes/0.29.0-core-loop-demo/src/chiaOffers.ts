/**
 * ⛓️🤝 What this computer's node does for a trade on Chia (chia_offer.rs in ssf-p2p-node): so much of one thing for so
 * much of another, which whoever comes first can have until it ends, unless the seller takes it back before. It is a text
 * that the seller's wallet has signed. Whoever takes it pays and gets what it is for in the same moment, so the seller
 * may be away. What the game can ask its node for, and how it reads the answers; what is for sale on the market, and what
 * the player sold and bought there, is in sharesHere.ts.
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
  /** Until when it can be taken. */
  ends: number;
}

/** `fee`: no more than that for the network, in mojos: what the player was shown. */
export type OfferAsk =
  /** How much of what they give would lie still until then, and make it, with no more than that. */
  | ({ op: 'weigh' } & Trade)
  | ({ op: 'make'; holds: number } & Trade)
  /** What it says, and what it costs to take it, or the player's own back. */
  | { op: 'check'; text: string }
  | { op: 'take'; text: string; give: Goods; want: Goods; fee: number }
  | { op: 'back'; text: string; fee: number }
  /** What became of these; without any, of the player's own. */
  | { op: 'look'; offers: readonly string[] };

/** One `look` names no more than so many. */
export const MOST_LOOKED = 32;
/** It stands for so long at least. (And a week at most.) */
export const LEAST_FOR = 5 * 60_000;

/** One that was made, or read. */
export interface Offer extends Trade {
  id: string;
  /** The player's own. */
  own: boolean;
  /** `make`: the text itself. */
  text?: string;
  /** `check`: what the network takes. */
  fee?: number;
}

/** What became of one:
 *  - `open`: whoever comes first can have it;
 *  - `landing`: somebody has taken it, but not for long enough on Chia yet;
 *  - `paid`: …and it is theirs;
 *  - `back`: the seller took it back;
 *  - `ended`: nobody took it in time;
 *  - `unknown`: Chia knows nothing that is in it. */
export type OfferWord = 'open' | 'landing' | 'paid' | 'back' | 'ended' | 'unknown';
const WORDS: readonly OfferWord[] = ['open', 'landing', 'paid', 'back', 'ended', 'unknown'];

export interface OfferSeen extends Trade {
  id: string;
  word: OfferWord;
  /** The player's own wallet has sent something that takes it, or takes it back. */
  moving: boolean;
  /** What it gave went to the player's wallet. */
  got: boolean;
  /** Where none was named. */
  text?: string;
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
  /** Of each that was asked for; null where that is no such text. */
  seen?: (OfferSeen | null)[];
  /** What comes to the wallet, and what the network takes. */
  sent?: Goods & { fee: number };
  /** It went out, and the chain gave no answer: a look at it will tell. */
  unanswered?: true;
}
const SILENT: OffersReply = Object.freeze({ ok: false, why: 'silent' });

function goodsOf(value: unknown): Goods | undefined {
  const { asset, amount } = part(value);
  return isAmount(amount) && (asset === undefined || isText(asset)) ? { amount, ...(asset !== undefined && { asset }) } : undefined;
}
/** (The node tells the time in seconds.) */
function tradeOf(value: unknown): (Trade & { id: string }) | undefined {
  const { id, give: gives, want: wants, ends } = part(value);
  const [give, want] = [goodsOf(gives), goodsOf(wants)];
  return give && want && isText(id) && isAmount(ends) ? { id, give, want, ends: ends * 1000 } : undefined;
}
function offerOf(value: unknown): Offer | undefined {
  const [trade, { own, text, fee }] = [tradeOf(value), part(value)];
  return trade && { ...trade, own: own === true, ...(isText(text) && { text }), ...(isAmount(fee) && { fee }) };
}
function seenOf(value: unknown): OfferSeen | null | undefined {
  if (value === null) return null;
  const [trade, { word: says, moving, got, text }] = [tradeOf(value), part(value)];
  const word = WORDS.find((known) => known === says);
  return trade && word && { ...trade, word, moving: moving === true, got: got === true, ...(isText(text) && { text }) };
}
function sentOf(value: unknown): OffersReply['sent'] {
  const [goods, { fee }] = [goodsOf(value), part(value)];
  return goods && isAmount(fee) ? { ...goods, fee } : undefined;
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
    case 'other':
      return was === 'offer' ? 'More of your shares would lie still for it now than you were shown. Look at it again.' : 'It is not what you were shown a moment ago. Look at it again.';
    default:
      return `${upper(error || 'it was refused')}.`;
  }
}
