/**
 * ✉️ Sealed letters: a player writes one with TYPE on the desk computer (crtLetter.ts) to somebody they know, and only who it is for can open it.
 * Everybody else who has it sees the envelope: whom it is for, and who says that it is from them. It is a thing like any other, so it gets there
 * the way that goods do: handed over, or in a crate that a ferry takes along, and whoever brings that is paid for it (freight.ts). That makes
 * mail a job.
 *
 * What is in it is sealed to the key that the other player is known by (sealTo.ts), and signed with the writer's own. So nobody on the way can
 * read it or put other words in, and who opens it knows whose key it was that signed it.
 *
 * Pure: no DOM, no docs. Pinned by letters.test.ts.
 */

import { asNamed, type Named } from './crates';
import { isPrintDay } from './news';
import { peerText } from './peerName';

export interface Letter {
  what: 'letter';
  to: Named;
  /** What is in it: sealedText(). */
  sealed: string;
  by: Named;
}

export const MAX_LETTER = 600;
/** How many letters that is, as a person counts them: 🎉 is one. */
export const howLong = (text: string): number => [...text].length;
/** As much of it as there is room for on the sheet, or on a page that takes so many (stories.ts). What is over goes off where they are writing, at `caret`, and not off the end. And where that is then. */
export function fitOn(text: string, caret = text.length, most = MAX_LETTER): { text: string; caret: number } {
  const over = howLong(text) - most;
  if (over <= 0) return { text, caret };
  const [before, after] = [[...text.slice(0, caret)], [...text.slice(caret)]];
  const stays = before.slice(0, Math.max(0, before.length - over)).join('');
  return { text: stays + after.slice(0, most).join(''), caret: stays.length };
}
/** As long as the sealed text of one is: between none of the letters in it, and all of those of four bytes each. */
const SEALED = /^[\w-]{80,4200}$/;

/** One out of a record; null for anything that makes no sense. */
export function asLetter(value: unknown): Letter | null {
  const { what, to, sealed, by } = (value ?? {}) as Partial<Record<keyof Letter, unknown>>;
  if (what !== 'letter') return null;
  const [whom, who] = [asNamed(to), asNamed(by)];
  return whom && who && typeof sealed === 'string' && SEALED.test(sealed) ? { what, to: whom, sealed, by: who } : null;
}

/** What somebody wrote, on the day that they printed it. */
export interface Written {
  text: string;
  day: number;
}
/** …and whether the key signed it that is on the envelope. */
export interface Opened extends Written {
  signed: boolean;
}

/** For which letters it is sealed: for those of this key, so nobody can put it into an envelope of their own. */
export const sealedFor = (from: string): string => `ssf-letter:v1 ${from}`;
/** What the writer signs: all of it, and the envelope, so that nobody on the way puts another name on that, and who it is for can't pass it on as if it
 *  was for somebody else. */
export const toSign = (from: Named, to: Named, { text, day }: Written): Uint8Array => new TextEncoder().encode(JSON.stringify(['ssf-letter:v1', from.key, from.name, to.key, to.name, day, text]));

export const textOf = ({ text, day }: Written, sig: string): string => JSON.stringify({ text, day, sig });
/** What came out of an envelope. `isSigned`: is this the signature of who it is from? Null for anything that makes no sense. */
export function writtenIn(sealed: string | null, isSigned: (written: Written, sig: string) => boolean): Opened | null {
  try {
    const { text, day, sig } = (JSON.parse(sealed ?? 'null') ?? {}) as Partial<Record<keyof Written | 'sig', unknown>>;
    const says = peerText(text, MAX_LETTER);
    if (!says || !isPrintDay(day)) return null;
    return { text: says, day, signed: typeof sig === 'string' && text === says && isSigned({ text: says, day }, sig) };
  } catch {
    return null;
  }
}
