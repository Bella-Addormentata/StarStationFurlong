/**
 * 🎟️ The player's tickets (tickets.ts): the one that they make with TYPE, as this browser keeps it for each player; those in their pack; and how one is
 * handed in. That is done where whoever made it is: the ticket becomes a punched one, in the pack of whose it was, and their entry among the players
 * in the room says so for a while, as it says what a fox eats (main.ts). So the other player hears of it, and can look whether it was one of theirs.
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

/** For so long a player's entry says that they handed one in, ms. */
export const SAID_MS = 20_000;
/** …as this: when that was, and the ticket as it is now, punched. */
export interface HandedIn {
  at: number;
  is: Ticket;
}
let said: HandedIn | null = null;
/** What the player's own entry says. */
export const handedIn = (now = Date.now()): HandedIn | null => (said && now - said.at < SAID_MS ? said : null);

/** Hand one in, out of their pack. Null once it is punched, or why not. */
export async function handIn(kind: PageKind, now = Date.now()): Promise<'gone' | 'unsaved' | null> {
  const ticket = ticketIn(kind);
  if (!ticket || ticket.punched || !isGenuine(ticket)) return 'gone';
  const is: Ticket = { ...ticket, punched: { who: me(), day: rockDay(now) } };
  return withPack(() => {
    if ((readPack()[kind] ?? 0) < 1) return 'gone';
    if (!turnInto({ [kind]: 1 }, { [kindOfPrint(is)]: 1 })) return 'unsaved';
    said = { at: now, is };
    return null;
  });
}
/** A punched one is of no more use to anybody. */
export const throwAway = (kind: PageKind): Promise<boolean> => withPack(() => ticketIn(kind)?.punched !== undefined && turnInto({ [kind]: 1 }, {}));

/** What the player heard of last from whom: no more than once of each. (By the other's clock, which may be another than theirs.) */
const heard = new Map<string, number>();
/** Once a second (main.ts), out of the entries of those who are in this room: who handed in one of the player's own tickets since they looked last. */
export function hearOfTickets(all: ReadonlyArray<{ who: Named; said: unknown }>): Array<{ who: Named; ticket: Ticket }> {
  return all.flatMap(({ who, said: says }) => {
    const { at, is } = (says ?? {}) as { at?: unknown; is?: unknown };
    if (typeof at !== 'number' || !Number.isFinite(at) || heard.get(who.key) === at) return [];
    heard.set(who.key, at);
    const ticket = asTicket(is);
    return ticket?.punched && ticket.by.key === getIdentityPub() && isGenuine(ticket) ? [{ who, ticket }] : [];
  });
}
