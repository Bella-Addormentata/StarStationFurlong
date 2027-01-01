/**
 * 📇 Business cards: a player's name, what they do, and how to find them. Whoever was given one adds them to their contacts with it, on the PACK page of
 * their phone (cardPanel.ts), and can send them letters (letters.ts) from then on without ever having met them. They are made with TYPE on the desk computer
 * (crtCard.ts), five on a sheet.
 *
 * One is signed with the key of whoever it is of, so the key that it adds is theirs, and nobody can have it say something else. How to reach their
 * computer isn't on it, as anybody may have it: the games find that out once the two meet, or through friends of both.
 *
 * Pure: no DOM, no docs. Pinned by cards.test.ts.
 */

import { asNamed, type Named } from './crates';
import { peerName } from './peerName';
import { INKS } from './posters';
import type { DyeId } from './yarn';

export interface BusinessCard {
  what: 'bizcard';
  by: Named;
  /** What they do. */
  title?: string;
  /** Where to find them, or whatever else there is to know. */
  line?: string;
  ink: DyeId;
  /** Their signature, of all that: toSign(). */
  sig: string;
}

export const MAX_TRADE = 32;
export const MAX_CARD_LINE = 64;

/** One out of a record; null for anything that makes no sense. (Whether it is signed is another question: signed.ts.) */
export function asCard(value: unknown): BusinessCard | null {
  const { what, by, title, line, ink, sig } = (value ?? {}) as Partial<Record<keyof BusinessCard, unknown>>;
  if (what !== 'bizcard') return null;
  const [who, inked, does, more] = [asNamed(by), INKS.find((one) => one === ink), peerName(title, MAX_TRADE, ''), peerName(line, MAX_CARD_LINE, '')];
  if (!who || !inked || typeof sig !== 'string' || !/^[\w-]{86}$/.test(sig)) return null;
  return { what, by: who, ...(does && { title: does }), ...(more && { line: more }), ink: inked, sig };
}

/** What they sign. */
export const toSign = ({ by, title = '', line = '', ink }: Omit<BusinessCard, 'what' | 'sig'>): Uint8Array => new TextEncoder().encode(JSON.stringify(['ssf-bizcard:v1', by.key, by.name, title, line, ink]));
