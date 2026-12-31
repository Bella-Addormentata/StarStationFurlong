/**
 * ⛓️📜 What this computer's node does for the shares of a company on Chia (chia_shares.rs in ssf-p2p-node): what the
 * game can ask of it, and how it reads the answers. Which shares count, and whose they are, is said in the company's
 * book (companyOnChia.ts); when the node is asked for what, in companyChain.ts.
 *
 * 🛑 On Chia's test network only, as payments between players are (pay.ts). A node on real coins refuses all of this.
 *
 * Pinned by shares.test.ts.
 */

import type { ChiaNetwork } from './chiaNetwork';
import { UNITS } from './companyOnChia';
import { upper } from './ore';
import { coinsOf, isAmount, paysOn, readAnswer } from './pay';

/** A line of a company's book that a player signs for Chia (companyOnChia.ts markBytes). */
interface Named {
  company: string;
  line: string;
  by: string;
}
interface Signed extends Named {
  sig: string;
}
/** …by which the shares are made, under this short name and for these addresses. */
interface Made {
  code: string;
  hands: readonly { to: string; shares: number }[];
}
/** `fee`: no more than that for the network, in mojos: what the player was shown. */
export type SharesAsk =
  /** What it costs to make the shares, and make them. */
  | ({ op: 'check' } & Signed & Made)
  | ({ op: 'found'; fee: number } & Signed & Made)
  /** Are they on Chia, and which ones? */
  | ({ op: 'founded' } & Named & Made)
  /** Who has this short name? */
  | { op: 'code'; code: string }
  /** What the player's own wallet holds of these. */
  | { op: 'have'; assets: readonly string[] }
  /** What lay at these addresses, now or after that block. */
  | { op: 'held'; asset: string; homes: readonly string[]; at?: number }
  /** …and at each of these after a block of its own. */
  | { op: 'was'; asset: string; homes: readonly string[]; ats: readonly number[] }
  /** What it costs to send some on, and send them. */
  | { op: 'weigh'; asset: string; to: string; amount: number }
  | { op: 'send'; asset: string; to: string; amount: number; fee: number }
  /** What it costs to leave a mark on Chia that something is decided, and leave it. */
  | ({ op: 'ready'; asset: string } & Signed)
  | ({ op: 'decide'; asset: string; fee: number } & Signed)
  /** Is it there, since when, and what lay at these addresses then? */
  | ({ op: 'decided'; asset: string; homes: readonly string[] } & Named)
  /** What these went for, where somebody sold some for test coins (chiaOffers.ts). */
  | { op: 'sales'; asset: string }
  /** Every line of the company's that Chia names; without `asset` only those that shares were made by. */
  | { op: 'marks'; company: string; by: string; asset?: string }
  /** The wallet's word that the shares in it are this player's, and the addresses that such words hold for. */
  | { op: 'prove'; company: string; who: string }
  | { op: 'proven'; company: string; claims: readonly { who: string; key: string; sig: string }[] };

/** The most addresses, and the most words of wallets, that one of these may name. */
export const MOST_HOMES = 100;

/** Shares that were made on Chia: what it knows them by, and the block, with the time in it. */
export interface Founded {
  asset: string;
  height: number;
  at: number;
}
/** A line that Chia names. `units`: how many the wallet held then that left it. */
export interface MarkSeen {
  line: string;
  height: number;
  at: number;
  units: number;
  asset?: string;
}

/** So many units went for so many mojos. */
export interface SaleSeen {
  height: number;
  at: number;
  units: number;
  price: number;
}

/** Why nothing was done. `silent`: no word from the node itself. */
export type SharesWhy = 'mainnet' | 'off' | 'empty' | 'busy' | 'short' | 'chain' | 'gone' | 'fewer' | 'other' | 'taken' | 'nosplash' | 'refused' | 'silent';
export const WHYS: readonly SharesWhy[] = ['mainnet', 'off', 'empty', 'busy', 'short', 'chain', 'gone', 'fewer', 'other', 'taken', 'nosplash', 'refused'];

export interface SharesReply {
  ok: boolean;
  why?: SharesWhy;
  /** The same in the node's words. */
  error?: string;
  /** With `short`: what the wallet can spend just now. */
  reach?: number;
  /** The block that the answer is from. */
  height?: number;
  /** What the network takes, and what leaves the wallet in all, in mojos. */
  cost?: { fee: number; total: number };
  sent?: { asset: string; amount: number; fee: number };
  founding?: Founded;
  /** Who has the short name; undefined for nobody. */
  first?: Founded;
  /** What the player's wallet holds of each, and how much of that it can spend now. */
  have?: { units: number; free: number }[];
  /** The wallet's address, and the same as people pass it on. */
  home?: string;
  address?: string;
  held?: number[];
  /** Null where it can't be told now: the node hasn't heard of that block yet, or there is too much in that wallet. */
  was?: (number | null)[];
  mark?: MarkSeen;
  marks?: MarkSeen[];
  /** The latest first. */
  sales?: SaleSeen[];
  /** There may be more of them than those. */
  more?: true;
  proof?: { key: string; sig: string; to: string };
  proven?: (string | null)[];
  /** It went out, and the chain gave no answer: a look at it will tell. */
  unanswered?: true;
}
const SILENT: SharesReply = Object.freeze({ ok: false, why: 'silent' });

export const isText = (value: unknown): value is string => typeof value === 'string';
export const part = (value: unknown): Record<string, unknown> => Object(value);
/** All of them read by `one`; undefined if there is no list, or something else in it. */
export function listOf<T>(value: unknown, one: (raw: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const all = value.map(one);
  return all.includes(undefined) ? undefined : (all as T[]);
}
/** (The node tells the time in seconds.) */
function foundedOf(value: unknown): Founded | undefined {
  const { asset, height, at } = part(value);
  return isText(asset) && isAmount(height) && isAmount(at) ? { asset, height, at: at * 1000 } : undefined;
}
function markOf(value: unknown): MarkSeen | undefined {
  const { line, height, at, units, asset } = part(value);
  return isText(line) && isAmount(height) && isAmount(at) && isAmount(units) ? { line, height, at: at * 1000, units, ...(isText(asset) && { asset }) } : undefined;
}

/** The node's answer out of its envelope, or null for anything else. */
export function readSharesReply(payload: unknown, net: ChiaNetwork): SharesReply | null {
  const raw = readAnswer(payload);
  if (!raw) return null;
  if (raw.net !== net.id) return { ok: false, why: 'mainnet' };
  const [cost, sent, proof] = [part(raw.cost), part(raw.sent), part(raw.proof)];
  const read: Partial<SharesReply> = {
    reach: isAmount(raw.reach) ? raw.reach : undefined,
    height: isAmount(raw.height) ? raw.height : undefined,
    cost: isAmount(cost.fee) && isAmount(cost.total) ? { fee: cost.fee, total: cost.total } : undefined,
    sent: isText(sent.asset) && isAmount(sent.amount) && isAmount(sent.fee) ? { asset: sent.asset, amount: sent.amount, fee: sent.fee } : undefined,
    founding: foundedOf(raw.founding),
    first: foundedOf(raw.first),
    have: listOf(raw.have, (one) => {
      const { units, free } = part(one);
      return isAmount(units) && isAmount(free) ? { units, free } : undefined;
    }),
    home: isText(raw.home) ? raw.home : undefined,
    address: isText(raw.address) ? raw.address : undefined,
    held: listOf(raw.held, (units) => (isAmount(units) ? units : undefined)),
    was: listOf(raw.was, (units) => (isAmount(units) || units === null ? units : undefined)),
    mark: markOf(raw.mark),
    marks: listOf(raw.marks, markOf),
    sales: listOf(raw.sales, (one) => {
      const { height, at, units, price } = part(one);
      return isAmount(height) && isAmount(at) && isAmount(units) && units > 0 && isAmount(price) ? { height, at: at * 1000, units, price } : undefined;
    }),
    more: isText(raw.more) ? true : undefined,
    proof: isText(proof.key) && isText(proof.sig) && isText(proof.to) ? { key: proof.key, sig: proof.sig, to: proof.to } : undefined,
    proven: listOf(raw.proven, (home) => (isText(home) || home === null ? home : undefined)),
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
export type SharesLane = (ask: SharesAsk) => Promise<unknown>;
let lane: SharesLane | null = null;
/** main.ts lays it. */
export function setSharesLane(to: SharesLane | null): void {
  lane = to;
}

export async function askShares(ask: SharesAsk): Promise<SharesReply> {
  const net = paysOn();
  if (!lane || !net) return { ok: false, why: 'mainnet' };
  const payload = await lane(ask).catch(() => null);
  return readSharesReply(payload, net) ?? SILENT;
}

// ── Words ────────────────────────────────────────────────────────────────────

export const sharesWords = (shares: number): string => `${shares} share${shares === 1 ? '' : 's'}`;

/** Why it did nothing, in a sentence of its own. `isSending`: these are shares on their way to somebody. */
export function noWords({ why, error, reach }: SharesReply, net: ChiaNetwork, isSending = false): string {
  if (isSending && why === 'short' && reach !== undefined) return `Your wallet can send ${sharesWords(reach / UNITS)} at once just now, and no more.`;
  if (isSending && (why === 'empty' || why === 'short')) return `${upper(error || 'your wallet has too little')}.`; // (of shares, or of test coins for the fee: that says which)
  switch (why) {
    case 'mainnet':
      return "That works on Chia's test network only.";
    case 'off':
      return 'Your node has no wallet on Chia. The Bank can make you one.';
    case 'empty':
      return 'Your wallet has no test coins for the network\'s fee. Get some in the Bank first.';
    case 'short':
      return `That takes more test coins in one piece than your wallet has just now. The largest is ${coinsOf(reach ?? 0, net)}.`;
    case 'busy':
      return 'Your wallet waits for something else to reach Chia. Try again in a few minutes.';
    case 'chain':
      return 'The Chia network does not answer just now. Try again in a moment.';
    case 'silent':
      return "This computer's node does not answer. Try again in a moment.";
    case 'other':
      return 'The network takes more for it now than you were shown. Look at it again.';
    case 'taken':
      return 'Another company has this short name already. Pick another one.';
    default:
      return `${upper(error || 'it was refused')}.`;
  }
}
