/**
 * 🧾 The player's own till in a room of theirs: what they ask for something there and who has it for
 * nothing (priceTag.ts), and the sales (sales.ts): what has come in, into their wallet with it, or
 * back to who paid it.
 *
 * It is one of the room and of the wallet on this computer: a sale lies at an address that is made
 * from both (pay.ts). An owner who plays on another computer as well has another wallet there, and
 * what was paid into that one is moved there.
 *
 * What their node said of each sale is kept on this computer, apart for each player: so they hear
 * of one once, and what never came isn't waited for again and again.
 *
 * Pinned by salesHere.test.ts.
 */

import type * as Y from 'yjs';
import type { ChiaNetwork } from './chiaNetwork';
import type { Named } from './crates';
import { getIdentityPub } from './keypair';
import { MOST_ASKED, askToPay, coinsOf, paysOn, whyWords } from './pay';
import { storageOf } from './playersHere';
import { priceOn, priceWords, toggled, type Price, type PriceTag, type Sold } from './priceTag';
import { ownerKeyIn } from './roomDeedDoc';
import { saleState, type SaleNote, type SaleRecord, type SaleState } from './sales';
import { givenBackAt, noteGivenBack, salesIn, salesRoom, tagIn, writeTag } from './salesDoc';
import { tellNews } from './tellNews';
import { missingNews, paidNews } from './tillPanel';

interface Till {
  doc: Y.Doc;
  room: string;
  net: ChiaNetwork;
}

/** The room that the player is in, if it is their own. */
function myRoom(): Omit<Till, 'net'> | null {
  const here = salesRoom();
  return here && ownerKeyIn(here.doc, here.room) === getIdentityPub() ? here : null;
}

/** The till there; null where nobody can pay them on this computer either. */
function myTill(): Till | null {
  const [mine, net] = [myRoom(), paysOn()];
  return mine && net ? { ...mine, net } : null;
}

// ── What is known of the sales ───────────────────────────────────────────────

const KEY = 'ssf-sales';
const storage = storageOf();
type Notes = Record<string, SaleNote>;
/** What storage would not take, for this session. */
let unsaved: Record<string, Notes> | null = null;

function book(): Record<string, Notes> {
  if (unsaved) return unsaved;
  try {
    return (JSON.parse(storage.getItem(KEY) ?? 'null') as Record<string, Notes> | null) ?? {};
  } catch {
    return {};
  }
}

/** What is new of these. */
function noteSales(room: string, coins: readonly string[], news: (coin: string, note: SaleNote) => Partial<SaleNote>, now = Date.now()): void {
  const [all, notes] = [book(), { ...book()[room] }];
  for (const coin of coins) {
    const note: SaleNote = notes[coin] ?? { word: 'waiting', moved: false, since: now };
    notes[coin] = { ...note, ...news(coin, note) };
  }
  all[room] = notes;
  try {
    storage.setItem(KEY, JSON.stringify(all));
    unsaved = null;
  } catch {
    unsaved = all;
  }
}

/** This wallet's sale key for a room, as the node last said, by the room and the network. */
const keys = new Map<string, string>();
const keyIn = ({ room, net }: Till): string | undefined => keys.get(`${net.id}|${room}`);

/** Asks the node for it: '' or why there is none. (The player may have another wallet by now.) */
async function askKey(till: Till): Promise<string> {
  const reply = await askToPay(till.room, { op: 'key' });
  if (!reply.key) return whyWords(reply, till.net);
  keys.set(`${till.net.id}|${till.room}`, reply.key);
  return '';
}

export interface Sale extends SaleRecord {
  /** `elsewhere`: it was paid into the player's wallet on another computer. */
  state: SaleState | 'elsewhere';
}

/** The sales of the room that this wallet's network has, the latest first. */
function salesAt(till: Till, now = Date.now()): Sale[] {
  const [notes, key] = [book()[till.room] ?? {}, keyIn(till)];
  return salesIn(till.doc, till.room).filter(({ net }) => net === till.net.id).map((sale) => {
    const state = saleState(notes[sale.coin], givenBackAt(till.doc, till.room, sale.coin), now);
    return { ...sale, state: key !== undefined && sale.key !== key && state !== 'returned' ? 'elsewhere' : state };
  });
}

// ── The till ─────────────────────────────────────────────────────────────────

export interface TillView {
  /** The network that the wallet of this computer is paid on; null: it can't be. */
  net: ChiaNetwork | null;
  /** What is asked there, in mojos: 0 for nothing. */
  price: number;
  /** What is asked in coins that this wallet can't take, in words, or ''. */
  besides: string;
  free: readonly Named[];
  /** It is paid into the player's wallet on another computer. */
  isElsewhere: boolean;
  sales: readonly Sale[];
}

/** Null where the player has none in this room. (One who can't be paid any more, on this computer,
 *  still has a price of theirs to take off.) */
export function tillHere(what: Sold): TillView | null {
  const [mine, till] = [myRoom(), myTill()];
  const { prices = [], free = [] } = (mine && tagIn(mine.doc, mine.room, what)) ?? {};
  if (!mine || (!till && prices.length === 0)) return null;
  const [price, key] = [priceOn(prices, till?.net ?? null), till && keyIn(till)];
  return {
    net: till?.net ?? null, price: price?.amount ?? 0, besides: priceWords(prices.filter((one) => one !== price)), free,
    isElsewhere: !!price && !!key && price.key !== key, sales: till ? salesAt(till) : [],
  };
}

/** What a visitor of the room that the player is in pays there, in words, or '' for nothing. */
export function priceHere(what: Sold): string {
  const here = salesRoom();
  const prices = (here && tagIn(here.doc, here.room, what)?.prices) ?? [];
  const mine = priceOn(prices, paysOn());
  return priceWords(mine ? [mine] : prices);
}

/** What came of something, for the panel. */
export interface Came {
  says: string;
  isBad?: true;
}
const bad = (says: string): Came => ({ says, isBad: true });

/** The player's tag there, with this changed. */
function change(what: Sold, to: (tag: Pick<PriceTag, 'prices' | 'free'>) => Partial<PriceTag>): void {
  const mine = myRoom();
  if (!mine) return;
  const { prices = [], free = [] } = tagIn(mine.doc, mine.room, what) ?? {};
  writeTag(mine.doc, mine.room, what, { prices, free, ...to({ prices, free }) });
}

/** The player asks for so many mojos from now on, paid into the wallet of this computer. What they
 *  ask in other coins stays. 0: they ask for nothing at all. */
export async function setPrice(what: Sold, amount: number): Promise<Came | null> {
  if (amount === 0) {
    change(what, () => ({ prices: [] }));
    return null;
  }
  const till = myTill();
  if (!till) return null;
  const why = await askKey(till);
  if (why) return bad(why);
  const price: Price = { coin: 'xch', net: till.net.id, amount, key: keyIn(till)! };
  if (salesRoom()?.doc === till.doc) change(what, ({ prices }) => ({ prices: [price, ...prices.filter((one) => one !== priceOn(prices, till.net))] }));
  return null;
}

/** This player has it for nothing from now on, or no longer. */
export const toggleFree = (what: Sold, who: Named): void => change(what, ({ free }) => ({ free: toggled(free, who) }));

/** All that was paid, into the player's wallet. */
export async function collectSales(): Promise<Came | null> {
  const till = myTill();
  const sales = till ? salesAt(till).filter(({ state }) => state === 'paid').slice(0, MOST_ASKED) : [];
  if (!till || sales.length === 0) return null;
  const reply = await askToPay(till.room, { op: 'collect', sales });
  if (!reply.moved) return bad(whyWords(reply, till.net));
  const collectedAt = Date.now();
  noteSales(till.room, sales.map(({ coin }) => coin), () => ({ collectedAt }));
  return { says: `${coinsOf(reply.moved.amount, till.net)} is on its way into your wallet. The network took ${coinsOf(reply.moved.fee, till.net)}.` };
}

/** One of them back to who paid it. */
export async function giveBack(coin: string): Promise<Came | null> {
  const till = myTill();
  const sale = till && salesAt(till).find((one) => one.coin === coin);
  if (!till || !sale || (sale.state !== 'paid' && sale.state !== 'collected')) return null;
  const reply = await askToPay(till.room, { op: 'return', sales: [sale] });
  if (!reply.moved) return bad(whyWords(reply, till.net));
  const backAt = Date.now();
  noteSales(till.room, [coin], () => ({ backAt }));
  if (!till.doc.isDestroyed) noteGivenBack(till.doc, till.room, coin, backAt);
  return { says: `${coinsOf(reply.moved.amount, till.net)} goes back to ${sale.by.name}. The network took ${coinsOf(reply.moved.fee, till.net)}.` };
}

// ── Looking for what was paid ────────────────────────────────────────────────

let looking = false;
let nextAt = 0;
/** Looked for so often, or later and later where it takes long. */
const LOOK_MS = 20_000;

/** Asks the node what became of the room's sales, of those that may still change, or of `all` there
 *  are but the ones that are done with. The player hears of what was paid, or never comes, once. */
async function look(till: Till, all: boolean, now: number): Promise<void> {
  if ((all || keyIn(till) === undefined) && (await askKey(till))) return;
  const notes = book()[till.room] ?? {};
  const open = salesAt(till, now).filter(({ coin, state }) => state === 'coming' || state === 'moving'
    || (state === 'paid' && all) || (state === 'missing' && (all || notes[coin]?.told !== 'missing'))).slice(0, MOST_ASKED);
  if (open.length === 0) return;
  const { sales } = await askToPay(till.room, { op: 'look', sales: open });
  const seen = new Map(sales?.map((one) => [one.coin, one]));
  const [paid, missing]: [Sale[], Sale[]] = [[], []];
  noteSales(till.room, [...seen.keys()], (coin, note) => {
    const { word, moved } = seen.get(coin)!;
    const state = saleState({ ...note, word, moved }, givenBackAt(till.doc, till.room, coin), now);
    if ((state !== 'paid' && state !== 'missing') || note.told === state) return { word, moved };
    (state === 'paid' ? paid : missing).push(open.find((one) => one.coin === coin)!);
    return { word, moved, told: state };
  }, now);
  if (salesRoom()?.doc !== till.doc) return;
  if (paid.length > 0) tellNews([{ says: `🧾 ${paidNews(paid, till.net)}` }]);
  if (missing.length > 0) tellNews([{ says: `🧾 ${missingNews(missing, till.net)}` }]);
}

/** Looks for what the player waits for. Called again and again, or once for `all`: as they look at
 *  their till, which also shows whether it is paid into the wallet of this computer. */
export async function tendTill(all = false, now = Date.now()): Promise<void> {
  const till = myTill();
  if (!till || looking || (!all && now < nextAt)) return;
  const [latest] = salesIn(till.doc, till.room);
  if (!latest && !all) return;
  looking = true;
  try {
    await look(till, all, now);
  } finally {
    looking = false;
    nextAt = Date.now() + Math.min(300_000, Math.max(LOOK_MS, (now - (latest?.at ?? now)) / 10));
  }
}
