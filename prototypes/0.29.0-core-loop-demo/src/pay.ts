/**
 * ⛓️💳 What this computer's node does for a payment from one player to another (chia_pay.rs in
 * ssf-p2p-node): what the game can ask of it, and how it reads the answers.
 *
 * The buyer's node signs a payment before they get what it is for, keeps it, and sends it after
 * that, or never. The seller's looks for it on the chain, moves it into the wallet, or pays it back.
 *
 * 🛑 On Chia's test network only. A node on real coins refuses all of this, and the game shows no
 * price there and asks for none (paysOn). Real coins take a go-ahead of their own.
 *
 * Pinned by pay.test.ts.
 */

import { MOJOS_PER_COIN, type ChiaNetwork } from './chiaNetwork';
import { upper } from './ore';

/** One sale, as the chain can be asked for it. (Amounts are in mojos, here and below.) */
export interface SaleAsked {
  /** Its number: it is paid to the seller's address of that number. */
  n: number;
  /** The id of the coin that its payment makes. */
  coin: string;
  amount: number;
  /** The first block that can't hold that payment any more. */
  ends: number;
}

export type PayAsk =
  /** The player's own sale key for the room, which a price tag of theirs there names. */
  | { op: 'key' }
  /** A payment for sale `n` at the seller's sale key. */
  | { op: 'sign'; key: string; n: number; amount: number }
  /** Send the signed payment that makes this coin, or forget it. */
  | { op: 'send' | 'drop'; coin: string }
  /** What became of these, which were paid at `key`, or at the player's own for the room. */
  | { op: 'look'; key?: string; sales: readonly SaleAsked[] }
  /** All of these into the player's wallet, or the first of them back to who paid it. */
  | { op: 'collect' | 'return'; sales: readonly SaleAsked[] };

/** One `look`, `collect` or `return` names no more than so many. */
export const MOST_ASKED = 32;
/** The least that a price may be, a thousandth of a coin… */
export const LEAST_PRICE = Number(MOJOS_PER_COIN) / 1000;
/** …and what the network takes for each coin that is moved, of which a payment is often just one. */
export const NETWORK_FEE = LEAST_PRICE / 10;

/** What became of a sale:
 *  - `waiting`: nothing on the chain yet, and it can still come;
 *  - `landing`: on it, but not for long enough;
 *  - `paid`;
 *  - `gone`: it never comes;
 *  - `other`: that coin is no payment of this sale. */
export type SaleWord = 'waiting' | 'landing' | 'paid' | 'gone' | 'other';
const WORDS: readonly SaleWord[] = ['waiting', 'landing', 'paid', 'gone', 'other'];

export interface SaleSeen {
  coin: string;
  word: SaleWord;
  /** The seller has moved it since: into their wallet, or back. */
  moved: boolean;
}

/** Why nothing was done. `silent`: no word from the node itself. */
export type PayWhy = 'mainnet' | 'off' | 'empty' | 'busy' | 'short' | 'chain' | 'unknown' | 'refused' | 'silent';
const WHYS: readonly PayWhy[] = ['mainnet', 'off', 'empty', 'busy', 'short', 'chain', 'unknown', 'refused'];

export interface PayReply {
  ok: boolean;
  why?: PayWhy;
  /** The same in the node's words. */
  error?: string;
  /** With `short`: what the wallet can pay just now. */
  reach?: number;
  key?: string;
  /** `fee`: what the network takes on top. */
  signed?: SaleAsked & { fee: number };
  sales?: SaleSeen[];
  /** What arrives, and what the network took of it. */
  moved?: { sales: number; amount: number; fee: number };
  /** It went out, and the chain gave no answer: a look at it will tell. */
  unanswered?: true;
}

export const SILENT: PayReply = Object.freeze({ ok: false, why: 'silent' });

/** What an envelope of the node's carries as its answer, or null for anything else. */
export function readAnswer(payload: unknown): (Record<string, unknown> & { ok: boolean }) | null {
  try {
    const raw = Object(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(String(payload)), (c) => c.charCodeAt(0)))));
    return typeof raw.ok === 'boolean' ? raw : null;
  } catch {
    return null;
  }
}
export const isAmount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** The node's answer out of its envelope, or null for anything else. (`net`: which network it is
 *  on by then.) */
export function readPayReply(payload: unknown, net: ChiaNetwork): PayReply | null {
  const raw = readAnswer(payload);
  if (!raw) return null;
  if (raw.net !== net.id) return { ok: false, why: 'mainnet' };
  const [signed, moved] = [Object(raw.signed) as Record<string, unknown>, Object(raw.moved) as Record<string, unknown>];
  return {
    ok: raw.ok,
    ...(raw.ok ? {} : { why: WHYS.find((why) => why === raw.why) ?? 'refused' }),
    ...(typeof raw.error === 'string' && { error: raw.error }),
    ...(isAmount(raw.reach) && { reach: raw.reach }),
    ...(typeof raw.key === 'string' && { key: raw.key }),
    ...(typeof signed.coin === 'string' && isAmount(signed.n) && isAmount(signed.amount) && isAmount(signed.fee) && isAmount(signed.ends)
      && { signed: { n: signed.n, coin: signed.coin, amount: signed.amount, fee: signed.fee, ends: signed.ends } }),
    ...(Array.isArray(raw.sales) && {
      sales: raw.sales.flatMap((one): SaleSeen[] => {
        const word = WORDS.find((known) => known === one?.word);
        return word && typeof one.coin === 'string' ? [{ coin: one.coin, word, moved: one.moved === true }] : [];
      }),
    }),
    ...(isAmount(moved.sales) && isAmount(moved.amount) && isAmount(moved.fee) && { moved: { sales: moved.sales, amount: moved.amount, fee: moved.fee } }),
    ...(typeof raw.unanswered === 'string' && { unanswered: true as const }),
  };
}

// ── The way to the node ──────────────────────────────────────────────────────

export interface PayLane {
  /** The network that the node is on, as far as this page knows. */
  net(): ChiaNetwork | null | undefined;
  /** `payload`: what the node's answer holds, or null where none came. */
  ask(roomId: string, ask: PayAsk): Promise<unknown>;
}

let lane: PayLane | null = null;

/** main.ts lays it. */
export function setPayLane(to: PayLane | null): void {
  lane = to;
}

/** 🛑 The network that this computer can pay on, and be paid: a test network, or none at all. */
export function paysOn(): ChiaNetwork | null {
  const net = lane?.net();
  return net?.test ? net : null;
}

/** Asks the node, for what the player sells or buys in this room. */
export async function askToPay(roomId: string, ask: PayAsk): Promise<PayReply> {
  const net = paysOn();
  if (!lane || !net) return { ok: false, why: 'mainnet' };
  // (Only what the node asks of a sale: it is no business of its who bought what.)
  const sales = 'sales' in ask ? { sales: ask.sales.map(({ n, coin, amount, ends }) => ({ n, coin, amount, ends })) } : {};
  const payload = await lane.ask(roomId, { ...ask, ...sales } as PayAsk).catch(() => null);
  return readPayReply(payload, net) ?? SILENT;
}

// ── Words ────────────────────────────────────────────────────────────────────

/** "0.02 TXCH", to the last mojo. */
export function coinsOf(mojos: number, { ticker }: Pick<ChiaNetwork, 'ticker'>): string {
  const [whole, rest] = [BigInt(mojos) / MOJOS_PER_COIN, BigInt(mojos) % MOJOS_PER_COIN];
  return `${whole}${rest > 0n ? `.${rest.toString().padStart(12, '0').replace(/0+$/, '')}` : ''} ${ticker}`;
}

/** …and the other way round, for what somebody types: "0.02", or null for what is no such amount. */
export function mojosIn(text: string): number | null {
  const [, whole = '', rest = ''] = /^\s*(\d{0,7})(?:\.(\d{0,12}))?\s*$/.exec(text) ?? [];
  if (!whole && !rest) return null;
  const mojos = Number(BigInt(whole || 0) * MOJOS_PER_COIN + BigInt(rest.padEnd(12, '0')));
  return Number.isSafeInteger(mojos) ? mojos : null;
}

/** Why it did nothing, in a sentence of its own. */
export function whyWords({ why, error, reach = 0 }: PayReply, net: ChiaNetwork): string {
  switch (why) {
    case 'mainnet':
      return 'Payments in real coins are not switched on.';
    case 'empty':
      return 'Your wallet is empty.';
    case 'short':
      return `Your wallet can pay no more than ${coinsOf(reach, net)} just now.`;
    case 'busy':
      return 'What is in your wallet is on its way somewhere already. Try again in a few minutes.';
    case 'chain':
      return 'The Chia network does not answer just now. Try again in a moment.';
    case 'silent':
      return "This computer's node does not answer. Try again in a moment.";
    default:
      return `${upper(error || 'it was refused')}.`;
  }
}
