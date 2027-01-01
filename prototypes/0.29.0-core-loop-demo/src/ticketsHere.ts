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
import { getIdentityPub, signIdentity, verifyIdentityStrict } from './keypair';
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
/** Did whoever it says made it sign it? (In the one way that a signature is written down: they are counted by that.) */
export function isGenuine(ticket: Ticket): boolean {
  const of = `${ticket.sig} ${new TextDecoder().decode(toSign(ticket))}`;
  let is = looked.get(of);
  if (is === undefined) {
    if (looked.size > 500) looked.clear();
    looked.set(of, is = verifyIdentityStrict(ticket.by.key, toSign(ticket), ticket.sig));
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
 * For so long a player's entry says that they handed some in, ms: whoever made them may be away from their screen for a while, or just coming in. And no
 * more than so many, which is more than fit into a pack.
 */
export const SAID_MS = 5 * 60_000;
const MOST_SAID = 100;
/** …as this: a ticket as it is now, punched, and each time that they handed one of these in, with their signature of that. So nobody hands one in for
 *  somebody else. */
export interface HandedIn {
  is: Ticket;
  times: Array<[at: number, sig: string]>;
}
const handed = ({ sig }: Ticket, guest: Named, at: number): Uint8Array => new TextEncoder().encode(JSON.stringify(['ssf-ticket-in:v1', sig, guest.key, guest.name, at]));

const SAID_KEY = 'ssf-tickets-said';
/** (Where the browser can keep nothing, for as long as the page is open.) */
let unkept: HandedIn[] = [];
function saidSince(from: number): HandedIn[] {
  let all: unknown = unkept;
  if (unkept.length === 0) {
    try {
      all = JSON.parse(storageOf().getItem(SAID_KEY) ?? '[]');
    } catch { /* as if there was none */ }
  }
  return handedInAll(all).flatMap(({ is, times }) => {
    const late = times.filter(([at]) => at > from);
    return late.length > 0 ? [{ is, times: late }] : [];
  });
}
/** As long as one is, as it is written down. (Anybody in the room can say anything here, and what was heard is remembered for a while.) */
const SIGNATURE = /^[\w-]{86}$/;
/** What makes sense of what a game says that somebody handed in. */
function handedInAll(value: unknown): HandedIn[] {
  let left = MOST_SAID;
  return (Array.isArray(value) ? value.slice(-MOST_SAID) : []).flatMap((one: unknown) => {
    const { is, times } = (one ?? {}) as Partial<Record<keyof HandedIn, unknown>>;
    const ticket = asTicket(is);
    if (left <= 0 || !ticket?.punched || !Array.isArray(times)) return [];
    const all = (times as unknown[]).slice(-left).filter((time): time is [number, string] => Array.isArray(time) && Number.isFinite(time[0]) && typeof time[1] === 'string' && SIGNATURE.test(time[1])).map(([at, sig]): [number, string] => [at, sig]);
    left -= all.length;
    return all.length > 0 ? [{ is: ticket, times: all }] : [];
  });
}
/** What the player's own entry says. */
export function handedIn(now = Date.now()): HandedIn[] | null {
  const all = saidSince(now - SAID_MS);
  return all.length > 0 ? all : null;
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
    const all = saidSince(now - SAID_MS);
    // (No two at the same moment: that tells them apart.)
    const at = Math.max(now, 1 + Math.max(0, ...all.flatMap(({ times }) => times.map(([then]) => then))));
    const time: [number, string] = [at, signIdentity(handed(is, who, at))];
    const same = all.find((one) => JSON.stringify(one.is) === JSON.stringify(asTicket(is)));
    if (same) same.times.push(time);
    else all.push({ is, times: [time] });
    try {
      storageOf().setItem(SAID_KEY, JSON.stringify(all));
      unkept = [];
    } catch {
      unkept = all;
    }
    return null;
  });
}
/** A punched one is of no more use to anybody. */
export const throwAway = (kind: PageKind): Promise<boolean> => withPack(() => ticketIn(kind)?.punched !== undefined && turnInto({ [kind]: 1 }, {}));

const COUNT_KEY = 'ssf-tickets-made';
/** What whoever makes tickets keeps of them, by the signature that is on them: how many they printed, how many came in, and of whom how many. */
interface Count {
  title: string;
  printed: number;
  total: number;
  /** The one that came last is the last. */
  by: Array<[key: string, name: string, many: number]>;
  /** When, for as long as anybody may still say so… */
  times: Array<[key: string, at: number]>;
  /** …but of so many only those after this: whatever was before that is not looked at any more, or it could be counted twice. */
  from?: number;
}
/** Of so many kinds of them, the last ones, and so many guests of each by name. */
const [MOST_KINDS, MOST_GUESTS, MOST_TIMES] = [40, 200, 500];
const DAY_MS = 86_400_000;

/** What could not be kept, as the browser has no room for it: it is done to what is there each time, until it can be. */
let owed: Array<[Ticket, (of: Count) => void]> = [];
const MOST_OWED = 500;
/** (Several players can play in one browser, one after the other.) */
const isOwn = ({ by }: Ticket): boolean => by.key === getIdentityPub();
function counts(): Map<string, Count> {
  const all = keptCounts();
  for (const [ticket, change] of owed) if (isOwn(ticket)) changeIn(all, ticket, change);
  return all;
}
function keptCounts(): Map<string, Count> {
  try {
    const all = JSON.parse(storageOf().getItem(COUNT_KEY) ?? '[]') as unknown;
    const isCount = (one: unknown): one is [string, Count] => {
      const is = Array.isArray(one) ? (one[1] as Partial<Count> | null) : null;
      return Array.isArray(is?.by) && Array.isArray(is.times) && Number.isFinite(is.printed) && Number.isFinite(is.total) && typeof is.title === 'string';
    };
    return new Map(Array.isArray(all) ? all.filter(isCount) : []);
  } catch {
    return new Map();
  }
}
function changeIn(all: Map<string, Count>, ticket: Ticket, change: (of: Count) => void): Count {
  const of = all.get(ticket.sig) ?? { title: ticket.title, printed: 0, total: 0, by: [], times: [] };
  change(of);
  // (The one that something was done with last comes last.)
  all.delete(ticket.sig);
  all.set(ticket.sig, of);
  return of;
}
/** Change what is kept of one, and keep it (inside withPack: another tab may be at it, too). */
function count(ticket: Ticket, change: (of: Count) => void): Count {
  const all = counts();
  const of = changeIn(all, ticket, change);
  try {
    storageOf().setItem(COUNT_KEY, JSON.stringify([...all].slice(-MOST_KINDS)));
    owed = owed.filter(([of]) => !isOwn(of));
  } catch {
    owed = [...owed, [ticket, change] as (typeof owed)[number]].slice(-MOST_OWED);
  }
  return of;
}
/** So many of them came out of the player's own printer. */
export const ticketsPrinted = (ticket: Ticket, many: number): Promise<void> => withPack(() => void count(ticket, (of) => { of.printed += many; }));

/** What was handed in of one kind, for whoever made it: how many, and by whom. The last first. */
export interface CameIn {
  title: string;
  printed: number;
  total: number;
  by: Array<{ name: string; many: number }>;
}
export const ticketsCame = (): CameIn[] => [...counts().values()].filter(({ total }) => total > 0).reverse()
  .map(({ title, printed, total, by }) => ({ title, printed, total, by: by.map(([, name, many]) => ({ name, many })) }));

/** One that was handed in: so many by the same player by now, and is that more of them than were ever printed? */
export interface Came {
  who: Named;
  ticket: Ticket;
  many: number;
  over: boolean;
}
/** What they heard of already, whole: another player can say a part of the same, and that hides nothing. */
const heard = new Set<string>();
const MOST_HEARD = 4_000;
/** What there is to tell them of that. */
const news: Came[] = [];
/** Once a second (main.ts), out of what the entries of the players in this room say: who handed in one of the player's own tickets since they looked
 *  last. Whoever did has signed that, so it is no matter in whose entry it stands, and whether their fox still stirs. */
export function hearOfTickets(all: readonly unknown[], now = Date.now()): Came[] {
  const own = getIdentityPub();
  const came = all.flatMap((says) => handedInAll(says).flatMap(({ is, times }) => {
    const who = is.punched!.who;
    if (is.by.key !== own || who.key === own) return [];
    const text = JSON.stringify(is);
    return times.flatMap(([at, sig]) => {
      const whole = `${at} ${sig} ${text}`;
      if (!(Math.abs(now - at) < DAY_MS) || heard.has(whole)) return [];
      if (heard.size > MOST_HEARD) heard.clear();
      heard.add(whole);
      return isGenuine(is) && verifyIdentityStrict(who.key, handed(is, who, at), sig) ? [{ is, who, at }] : [];
    });
  }));
  // (Where another tab of theirs is at it just now, they are told the next time.)
  if (came.length > 0) void withPack(() => { for (const one of came) countIn(one, now); });
  return news.splice(0);
}
function countIn({ is, who, at }: { is: Ticket; who: Named; at: number }, now: number): void {
  let many = 0;
  const { total, printed } = count(is, (of) => {
    many = 0;
    // (Told before the page was loaded anew, or so long ago that nobody knows any more.)
    if (at <= (of.from ?? -Infinity) || of.times.some(([key, then]) => key === who.key && then === at)) return;
    const times = [...of.times.filter(([, then]) => now - then < 2 * DAY_MS), [who.key, at] as [string, number]].sort(([, a], [, b]) => a - b);
    if (times.length > MOST_TIMES) of.from = times[times.length - MOST_TIMES - 1][1];
    of.times = times.slice(-MOST_TIMES);
    many = 1 + (of.by.find(([key]) => key === who.key)?.[2] ?? 0);
    of.by = [...of.by.filter(([key]) => key !== who.key), [who.key, who.name, many] as [string, string, number]].slice(-MOST_GUESTS);
    of.total += 1;
  });
  if (many > 0) news.push({ who, ticket: is, many, over: printed > 0 && total > printed });
}
