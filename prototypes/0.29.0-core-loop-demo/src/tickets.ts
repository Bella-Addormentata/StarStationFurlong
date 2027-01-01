/**
 * 🎟️ Tickets: whoever makes them with TYPE on the desk computer (crtTicket.ts) says what one is good for, a party, a ride, a drink or something else, and
 * gives them away, or swaps them for something. Each is good once. Who has one hands it in where the other player is: that punches it, and what is
 * left is a keepsake (ticketsHere.ts).
 *
 * One is signed with the key of whoever made it, so nobody can print one in another player's name.
 *
 * Pure: no DOM, no docs. Pinned by tickets.test.ts.
 */

import { asNamed, type Named } from './crates';
import { isPrintDay } from './news';
import { peerName } from './peerName';
import { INKS } from './posters';
import type { DyeId } from './yarn';

export const GOOD_FOR = [
  { good: 'party', name: 'A PARTY', icon: '🎉', says: 'ADMIT ONE' },
  { good: 'ride', name: 'A RIDE', icon: '🚀', says: 'GOOD FOR ONE RIDE' },
  { good: 'drink', name: 'A DRINK', icon: '🥤', says: 'GOOD FOR ONE DRINK' },
  { good: 'thing', name: 'SOMETHING ELSE', icon: '🎁', says: 'GOOD FOR ONE' },
] as const;
export type GoodFor = (typeof GOOD_FOR)[number]['good'];
export const goodFor = (good: GoodFor): (typeof GOOD_FOR)[number] => GOOD_FOR.find((one) => one.good === good)!;

export interface Ticket {
  what: 'ticket';
  good: GoodFor;
  title: string;
  /** Where and when, or whatever else there is to know. */
  line?: string;
  ink: DyeId;
  /** The day that it was printed: days since 1970 (oreRocks.ts rockDay). */
  day: number;
  by: Named;
  /** The signature of whoever made it, of all that: toSign(). */
  sig: string;
  /** It was handed in by them, on that day. */
  punched?: { who: Named; day: number };
}

export const MAX_TICKET = 26;
export const MAX_TICKET_LINE = 48;
/** So many come out of the printer on one strip, which takes a stack of paper. */
export const A_STRIP = 5;

/** One out of a record; null for anything that makes no sense. (Whether it is signed is another question: ticketsHere.ts.) */
export function asTicket(value: unknown): Ticket | null {
  const { what, good, title, line, ink, day, by, sig, punched } = (value ?? {}) as Partial<Record<keyof Ticket, unknown>>;
  if (what !== 'ticket') return null;
  const [who, is, inked, name, more] = [asNamed(by), GOOD_FOR.find((one) => one.good === good), INKS.find((one) => one === ink), peerName(title, MAX_TICKET, ''), peerName(line, MAX_TICKET_LINE, '')];
  if (!who || !is || !inked || !name || !isPrintDay(day) || typeof sig !== 'string' || !/^[\w-]{86}$/.test(sig)) return null;
  const { who: guest, day: then } = (punched ?? {}) as { who?: unknown; day?: unknown };
  const came = punched === undefined ? undefined : asNamed(guest);
  if (came === null || (came && !isPrintDay(then))) return null;
  return { what, good: is.good, title: name, ...(more && { line: more }), ink: inked, day, by: who, sig, ...(came && { punched: { who: came, day: then as number } }) };
}

/** What its maker signs. */
export const toSign = ({ good, title, line = '', ink, day, by }: Omit<Ticket, 'what' | 'sig' | 'punched'>): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(['ssf-ticket:v1', by.key, by.name, good, title, line, ink, day]));
