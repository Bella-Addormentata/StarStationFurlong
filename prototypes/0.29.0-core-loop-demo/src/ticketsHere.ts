/**
 * 🎟️ The player's tickets (tickets.ts): the one that they make with TYPE, as this browser keeps it for each player; those in their pack; and how one is
 * handed in. That is done where whoever made it is: the ticket becomes a punched one, in the pack of whose it was, and their entry among the players
 * in the room says so for a while, signed by them (main.ts). So the other player hears of it. Their game keeps a count of those that it printed and
 * those that came in: a browser can be made to hand in the same ticket twice, and then there are more of them than there should be.
 *
 * Pinned by tickets.test.ts.
 */

import { isPages, type PageKind } from './bookKinds';
import { kindOfPrint, printIn } from './books';
import type { Named } from './crates';
import { me } from './cratesHere';
import { getIdentityPub, signIdentity, verifyIdentity } from './keypair';
import { printsIn } from './ore';
import { readPack, turnInto, withPack } from './orePack';
import { rockDay } from './oreRocks';
import { storageOf } from './playersHere';
import { INKS } from './posters';
import { GOOD_FOR, MAX_TICKET, MAX_TICKET_LINE, asTicket, toSign, type Ticket } from './tickets';

const KEY = 'ssf-ticket';

export type TicketDraft = Pick<Ticket, 'good' | 'title' | 'ink'> & { line: string };
export const NEW_TICKET: TicketDraft = { good: 'party', title: '', line: '', ink: 'black' };

export function ticketDraft(): TicketDraft {
  try {
    const { good, title, line, ink } = (JSON.parse(storageOf().getItem(KEY) ?? 'null') ?? {}) as Partial<Record<keyof TicketDraft, unknown>>;
    const words = (value: unknown, most: number): string => (typeof value === 'string' ? value.slice(0, most) : '');
    return { good: GOOD_FOR.find((one) => one.good === good)?.good ?? NEW_TICKET.good, title: words(title, MAX_TICKET), line: words(line, MAX_TICKET_LINE), ink: INKS.find((one) => one === ink) ?? NEW_TICKET.ink };
  } catch {
    return NEW_TICKET;
  }
}
/** False if it could not be kept. */
export function keepTicket(draft: TicketDraft): boolean {
  try {
    storageOf().setItem(KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

let last: { of: string; is: Ticket | null } | null = null;
/** It as it would be printed now; null for as long as it has no name. */
export function ticketNow(draft = ticketDraft(), now = Date.now()): Ticket | null {
  const [by, day] = [me(), rockDay(now)];
  const of = JSON.stringify([draft, by, day]);
  if (last?.of !== of) {
    // (As everybody reads it: that is what is signed.)
    const plain = asTicket({ ...draft, what: 'ticket', by, day, sig: 'x'.repeat(86) });
    last = { of, is: plain && { ...plain, sig: signIdentity(toSign(plain)) } };
  }
  return last!.is;
}

const looked = new Map<string, boolean>();
/** Did whoever it says made it sign it? */
export function isGenuine(ticket: Ticket): boolean {
  const of = `${ticket.sig} ${new TextDecoder().decode(toSign(ticket))}`;
  let is = looked.get(of);
  if (is === undefined) {
    if (looked.size > 500) looked.clear();
    looked.set(of, is = verifyIdentity(ticket.by.key, toSign(ticket), ticket.sig));
  }
  return is;
}

export function ticketIn(kind: PageKind): Ticket | null {
  const print = printIn(kind);
  return print?.what === 'ticket' ? print : null;
}
/** Those in the player's pack. */
export const ownTickets = (): PageKind[] => printsIn(readPack()).filter(isPages).filter((kind) => ticketIn(kind) !== null);

/**
 * For so long a player's entry says that they handed one in, ms: whoever made it may be away from their screen for a while, or just coming in. And no
 * more than so many of the last ones.
 */
export const SAID_MS = 5 * 60_000;
const MOST_SAID = 8;
/** …as this: when that was, the ticket as it is now, punched, and the signature of whose it was, of both. So nobody hands one in for somebody else. */
export interface HandedIn {
  at: number;
  is: Ticket;
  sig: string;
}
const handed = ({ sig }: Ticket, guest: string, at: number): Uint8Array => new TextEncoder().encode(JSON.stringify(['ssf-ticket-in:v1', sig, guest, at]));
let said: HandedIn[] = [];
/** What the player's own entry says. */
export function handedIn(now = Date.now()): HandedIn[] | null {
  said = said.filter(({ at }) => now - at < SAID_MS);
  return said.length > 0 ? said.slice(-MOST_SAID) : null;
}

/** Hand one in, out of their pack. Null once it is punched, or why not. */
export async function handIn(kind: PageKind, now = Date.now()): Promise<'gone' | 'unsaved' | null> {
  const ticket = ticketIn(kind);
  if (!ticket || ticket.punched || !isGenuine(ticket)) return 'gone';
  const who = me();
  const is: Ticket = { ...ticket, punched: { who, day: rockDay(now) } };
  return withPack(() => {
    if ((readPack()[kind] ?? 0) < 1) return 'gone';
    if (!turnInto({ [kind]: 1 }, { [kindOfPrint(is)]: 1 })) return 'unsaved';
    // (No two at the same moment: that tells them apart.)
    const at = Math.max(now, (said.at(-1)?.at ?? 0) + 1);
    said.push({ at, is, sig: signIdentity(handed(is, who.key, at)) });
    return null;
  });
}
/** A punched one is of no more use to anybody. */
export const throwAway = (kind: PageKind): Promise<boolean> => withPack(() => ticketIn(kind)?.punched !== undefined && turnInto({ [kind]: 1 }, {}));

const COUNT_KEY = 'ssf-tickets-made';
/** What whoever makes tickets keeps of them, by the signature that is on them: how many they printed, and who handed one in, and when. */
interface Count {
  title: string;
  printed: number;
  came: Array<[key: string, name: string, at: number]>;
}
/** Of so many kinds of them, the last ones, and of so many of each. */
const [MOST_KINDS, MOST_CAME] = [40, 200];

function counts(): Map<string, Count> {
  try {
    const all = JSON.parse(storageOf().getItem(COUNT_KEY) ?? '[]') as unknown;
    return new Map(Array.isArray(all) ? (all as Array<[string, Count]>).filter((one) => Array.isArray(one) && Array.isArray(one[1]?.came) && Number.isFinite(one[1].printed)) : []);
  } catch {
    return new Map();
  }
}
function count(ticket: Ticket, change: (of: Count) => void): Count {
  const all = counts();
  const of = all.get(ticket.sig) ?? { title: ticket.title, printed: 0, came: [] };
  change(of);
  of.came = of.came.slice(-MOST_CAME);
  // (The one that something was done with last comes last.)
  all.delete(ticket.sig);
  all.set(ticket.sig, of);
  try {
    storageOf().setItem(COUNT_KEY, JSON.stringify([...all].slice(-MOST_KINDS)));
  } catch {
    // They hear of each all the same.
  }
  return of;
}
/** So many of them came out of the player's own printer. */
export const ticketsPrinted = (ticket: Ticket, many: number): void => void count(ticket, (of) => { of.printed += many; });

/** What was handed in of one kind, for whoever made it: by whom, and how often. The last first. */
export interface CameIn {
  title: string;
  printed: number;
  by: Array<{ name: string; many: number }>;
}
export function ticketsCame(): CameIn[] {
  return [...counts().values()].filter(({ came }) => came.length > 0).reverse().map(({ title, printed, came }) => {
    const by = new Map<string, { name: string; many: number }>();
    for (const [key, name] of came) by.set(key, { name, many: (by.get(key)?.many ?? 0) + 1 });
    return { title, printed, by: [...by.values()] };
  });
}

/** One that was handed in: so many by the same player by now, and is that more of them than were ever printed? */
export interface Came {
  who: Named;
  ticket: Ticket;
  many: number;
  over: boolean;
}
/** What they heard of already, whole: another player can say a part of the same, and that hides nothing. */
const heard = new Set<string>();
const DAY_MS = 86_400_000;
/** Once a second (main.ts), out of the entries of those who are in this room: who handed in one of the player's own tickets since they looked last. */
export function hearOfTickets(all: ReadonlyArray<{ who: Named; said: unknown }>, now = Date.now()): Came[] {
  const own = getIdentityPub();
  return all.flatMap(({ who, said: says }) => (Array.isArray(says) ? says.slice(-MOST_SAID) : []).flatMap((one: unknown): Came[] => {
    const { at, is, sig } = (one ?? {}) as Partial<Record<keyof HandedIn, unknown>>;
    if (typeof at !== 'number' || !(Math.abs(now - at) < DAY_MS) || typeof sig !== 'string') return [];
    const whole = JSON.stringify([who.key, one]);
    if (heard.has(whole)) return [];
    if (heard.size > 1_000) heard.clear();
    heard.add(whole);
    const ticket = asTicket(is);
    if (ticket?.punched?.who.key !== who.key || ticket.by.key !== own || !isGenuine(ticket) || !verifyIdentity(who.key, handed(ticket, who.key, at), sig)) return [];
    let before = false;
    const { came, printed } = count(ticket, (of) => {
      before = of.came.some(([key, , then]) => key === who.key && then === at);
      if (!before) of.came.push([who.key, who.name, at]);
    });
    // (Told before the page was loaded anew.)
    return before ? [] : [{ who, ticket, many: came.filter(([key]) => key === who.key).length, over: printed > 0 && came.length > printed }];
  }));
}
