/**
 * 🛍️ What the player buys in the rooms of others (priceTag.ts): what it costs them, the payment
 * that their wallet signs before they get it, and what becomes of that.
 *
 * Nothing is paid for what they don't get. The signed payment stays on their computer until they
 * have it, and is never sent if they don't. Then it is written down in the room, for the seller,
 * and goes out. One that never arrives they owe: it is added to the next price of that seller's
 * there. (This game keeps to that. Nobody could make another one do so.)
 *
 * What is on its way is kept on this computer until it has arrived, apart for each player.
 *
 * Pinned by purchases.test.ts.
 */

import type * as Y from 'yjs';
import type { ChiaNetwork } from './chiaNetwork';
import { getPlayerName } from './identity';
import { getIdentityPub } from './keypair';
import { MOST_ASKED, SILENT, askToPay, paysOn, type PayReply, type SaleAsked } from './pay';
import { storageOf } from './playersHere';
import { goesFree, priceOn, priceWords, type Sold } from './priceTag';
import { nextNumber } from './sales';
import { salesIn, tagIn, writeSale } from './salesDoc';
import { isVentureShareholder, ventureIn } from './ventures';

/** What is asked of the player for something. */
export interface Fee {
  net: ChiaNetwork;
  /** Where to: the seller's sale key for the room. */
  key: string;
  /** In mojos, all in all… */
  amount: number;
  /** …with this much for what they bought there before, whose payment never arrived. */
  owed: number;
}

/** …or what that is, in words, where no wallet on this computer can pay it. */
export interface Unpayable {
  unpayable: string;
}

export interface Purchase extends SaleAsked {
  room: string;
  what: Sold;
  net: string;
  key: string;
  at: number;
  /** What the network takes on top. */
  fee: number;
  /** `signed`: they don't have it yet. `sending`: they do, and it is still to go out. `sent`: it did.
   *  `owed`: it never arrived. */
  state: 'signed' | 'sending' | 'sent' | 'owed';
}

const KEY = 'ssf-purchases';
const storage = storageOf();
/** What storage would not take, for this session. */
let unsaved: Purchase[] | null = null;

function purchases(): Purchase[] {
  if (unsaved) return unsaved;
  try {
    const all: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all.filter((one): one is Purchase => typeof one?.coin === 'string' && Number.isSafeInteger(one.amount)) : [];
  } catch {
    return [];
  }
}

function keep(all: Purchase[]): void {
  try {
    storage.setItem(KEY, JSON.stringify(all));
    unsaved = null;
  } catch {
    unsaved = all;
  }
}

/** It stands like this now, or is over and done with (null). */
function change(coin: string, state: Purchase['state'] | null): void {
  keep(purchases().flatMap((one) => (one.coin !== coin ? [one] : state === null ? [] : [{ ...one, state }])));
}

/** What it costs the player there, or undefined where they have it for nothing: there is no price,
 *  they are named on the tag, or the room is as good as theirs. */
export function feeOf(doc: Y.Doc, room: string, what: Sold): Fee | Unpayable | undefined {
  const [tag, me] = [tagIn(doc, room, what), getIdentityPub()];
  if (!tag?.prices.length || goesFree(tag, me) || isVentureShareholder(me, ventureIn(doc))) return undefined;
  const net = paysOn();
  const price = priceOn(tag.prices, net);
  if (!net || !price) return { unpayable: priceWords(tag.prices) };
  const owed = purchases().reduce((sum, { key, state, amount }) => sum + (state === 'owed' && key === price.key ? amount : 0), 0);
  return { net, key: price.key, amount: price.amount + owed, owed };
}

/** Their wallet signs a payment for it. What came of that, or why it didn't. */
export async function signFor(doc: Y.Doc, room: string, what: Sold, { net, key, amount }: Fee): Promise<Purchase | PayReply> {
  const n = nextNumber(salesIn(doc, room).filter((sale) => sale.key === key));
  const reply = await askToPay(room, { op: 'sign', key, n, amount });
  if (!reply.signed) return reply.ok ? SILENT : reply;
  const purchase: Purchase = { ...reply.signed, room, what, net: net.id, key, at: Date.now(), state: 'signed' };
  // (One that was signed before was for a trip that this game didn't live to see the end of.)
  keep([...purchases().filter(({ state }) => state !== 'signed'), purchase]);
  return purchase;
}

export const isPurchase = (signed: Purchase | PayReply): signed is Purchase => 'coin' in signed;

/** It would run out before long, as after a long wait for a vat: it is to be signed anew. */
export const isOld = ({ at }: Purchase, now = Date.now()): boolean => now - at > 5 * 60_000;

/** They don't get it after all, so it is never sent. */
export function callOff({ room, coin }: Purchase): void {
  change(coin, null);
  void askToPay(room, { op: 'drop', coin });
}

/** They have it, and are in the room: it is written down for the seller, and goes out. */
export async function payNow(doc: Y.Doc, purchase: Purchase): Promise<void> {
  const { state: _signed, fee: _fee, ...sale } = purchase;
  writeSale(doc, { ...sale, by: { key: getIdentityPub(), name: getPlayerName() } });
  // (What they owed there is in this one now.)
  const rest = purchases().filter(({ coin, key, state }) => coin !== sale.coin && !(state === 'owed' && key === sale.key));
  keep([...rest, { ...purchase, state: 'sending' }]);
  await send(purchase);
  nextAt = Date.now() + LOOK_MS; // sooner than one from long ago would have it
}

/** So long the node may have one to send (chia_pay.rs PAY_WINDOW_BLOCKS), and some more. */
const RUNS_OUT_MS = 30 * 60_000;

/** Sends it. Where the chain is busy, or the node doesn't answer, it is tried again later. Whatever
 *  else came of it, a look at the chain tells in the end. */
async function send({ room, coin, at }: Purchase): Promise<void> {
  const { ok, why } = await askToPay(room, { op: 'send', coin });
  if (ok || why === 'unknown' || why === 'refused' || Date.now() - at > RUNS_OUT_MS) change(coin, 'sent');
}

let tending = false;
let nextAt = 0;
/** Looked at so often, or later and later where it takes long. */
const LOOK_MS = 20_000;

/** What isn't out yet goes out, and what is, is looked for on the chain. Called again and again;
 *  `missed` hears of one that never arrives. */
export async function tendPurchases(missed: (one: Purchase) => void, now = Date.now()): Promise<void> {
  const net = paysOn();
  if (tending || now < nextAt || !net) return;
  const open = purchases().filter((one) => one.net === net.id && (one.state === 'sending' || one.state === 'sent'));
  if (open.length === 0) return;
  tending = true;
  try {
    for (const one of open) if (one.state === 'sending') await send(one);
    const sent = purchases().filter((one) => one.net === net.id && one.state === 'sent');
    for (const key of new Set(sent.map((one) => one.key))) {
      const theirs = sent.filter((one) => one.key === key).slice(0, MOST_ASKED);
      const { sales } = await askToPay(theirs[0].room, { op: 'look', key, sales: theirs });
      for (const { coin, word } of sales ?? []) {
        if (word === 'paid') change(coin, null);
        else if (word === 'gone' || word === 'other') {
          change(coin, 'owed');
          missed(theirs.find((one) => one.coin === coin)!);
        }
      }
    }
  } finally {
    tending = false;
    nextAt = Date.now() + Math.min(300_000, Math.max(LOOK_MS, (now - Math.max(...open.map(({ at }) => at))) / 10));
  }
}
