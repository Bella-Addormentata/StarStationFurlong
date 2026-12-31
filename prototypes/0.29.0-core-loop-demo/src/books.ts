/**
 * 📖 Skill books: a player who is good at something writes down how it is done, and whoever reads that learns it sooner, up to the
 * author's level (Dorkmo, 2026-12-31: "Perhaps we should let players save their mastery skill level into a physical in game book
 * that other players can faux read to help increase their skill progress speed to the level of the author of the book?").
 *
 * There are four volumes on each skill (skills.ts), for 25 levels each. An author writes no further than they are themselves: at 60
 * that is volumes 1 and 2, and a volume 3 that helps up to 60. Writing takes a couple of the game's hours for the first and more for
 * each after that, at the desk computer (crtTypeApp.ts), and reading half of it (readingHere.ts). A book by itself teaches nothing:
 * what its reader makes counts twice, for as long as their level is among those that it is for. And it is never used up.
 *
 * What is in a book, or on pages that are not bound yet, is a small record, and its name among goods is made out of that
 * (bookKinds.ts): the same for two copies and for no others. So a book goes into a crate as a mere name, and the record goes along
 * beside it (booksTold.ts). A skill is each player's own word, so nobody can prove how good an author was: a book may help to learn,
 * and may never open or pay for anything.
 *
 * Pure: no DOM, no docs. Pinned by books.test.ts.
 */

import { callPrint, isBook, isPages, type BookKind, type PageKind } from './bookKinds';
import { asNamed, type Named } from './crates';
import { hash53 } from './hash53';
import { asKnit, type Knit } from './knit';
import { laborMsFor } from './labor';
import { peerName } from './peerName';
import { colorsOf, rollOf } from './rolls';
import { SKILLS, TOP, type Skill } from './skills';

export type VolumeNo = 1 | 2 | 3 | 4;
export interface Volume {
  vol: VolumeNo;
  /** The levels that it is for. */
  from: number;
  to: number;
  /** How long all of it takes to write, in the game's hours, and how many stacks of paper it is printed on. */
  hours: number;
  paper: number;
}
export const VOLUMES: readonly Volume[] = [
  { vol: 1, from: 0, to: 25, hours: 2, paper: 1 },
  { vol: 2, from: 25, to: 50, hours: 4, paper: 2 },
  { vol: 3, from: 50, to: 75, hours: 8, paper: 3 },
  { vol: 4, from: 75, to: TOP, hours: 16, paper: 4 },
];
export const volumeOf = (vol: VolumeNo): Volume => VOLUMES[vol - 1];
/** An author has something to say from so many levels into a volume on. */
export const LEAST_LEVELS = 5;

/** What a book is bound in: card, or 🧶 fabric that somebody knitted. */
export type Cover = 'card' | Knit;

export interface Book {
  /** What it is about. (Later there are more kinds of books than this one.) */
  what: 'skill';
  skill: Skill;
  vol: VolumeNo;
  /** The level up to which it helps: the author's, or the last that the volume is for. */
  to: number;
  title: string;
  by: Named;
  /** Only once it is bound. */
  cover?: Cover;
}

export const MAX_TITLE = 32;
/** What it is called if the author calls it nothing else: "METALWORK 2". */
export const plainTitle = ({ skill, vol }: Pick<Book, 'skill' | 'vol'>): string => `${nameOfSkill(skill)} ${vol}`;
export const nameOfSkill = (skill: Skill): string => SKILLS.find((one) => one.skill === skill)!.name;

/** What card covers look like, by the skill. */
export const CARD: Readonly<Record<Skill, number>> = { metalwork: 0xa8431f, assembly: 0x2f5f8f, tailoring: 0x7a3b78, electronics: 0x2f7350 };
/** The colours of its cover, the one that there is most of first. */
export const coverColors = ({ skill, cover }: Pick<Book, 'skill' | 'cover'>): number[] => (!cover || cover === 'card' ? [CARD[skill]] : colorsOf(rollOf(cover)));

// ── What others wrote ────────────────────────────────────────────────────────

export const asTitle = (value: unknown, of: Pick<Book, 'skill' | 'vol'>): string => peerName(value, MAX_TITLE, plainTitle(of));

/** What is in one, out of a record; null for anything that makes no sense. */
export function asBook(value: unknown): Book | null {
  const { what, skill, vol, to, title, by, cover } = (value ?? {}) as Partial<Record<keyof Book, unknown>>;
  const volume = VOLUMES.find((one) => one.vol === vol);
  const [who, on, bound] = [asNamed(by), SKILLS.find((one) => one.skill === skill)?.skill, cover === undefined ? undefined : cover === 'card' ? cover : asKnit(cover)] as const;
  if (what !== 'skill' || !volume || !on || !who || bound === null) return null;
  if (!Number.isInteger(to) || (to as number) < volume.from + LEAST_LEVELS || (to as number) > volume.to) return null;
  return { what, skill: on, vol: volume.vol, to: to as number, title: asTitle(title, { skill: on, vol: volume.vol }), by: who, ...(bound && { cover: bound }) };
}

// ── Books as goods ───────────────────────────────────────────────────────────

const known = new Map<BookKind | PageKind, Book>();

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
function nameFor({ what, skill, vol, to, title, by, cover }: Book): BookKind | PageKind {
  let [left, word] = [Number.parseInt(hash53(JSON.stringify([what, skill, vol, to, title, by.key, by.name, ...(cover ? [cover === 'card' ? cover : rollOf(cover)] : [])])), 16), ''];
  for (let i = 0; i < 12; i++) [left, word] = [Math.floor(left / 26), LETTERS[left % 26] + word];
  return cover ? `book${word}` : `page${word}`;
}

/** One of these, as it is counted: a book, or pages for as long as it has no cover. */
export function kindOfBook(book: Book): BookKind | PageKind {
  // (As everybody reads it who gets to know it.)
  const as = asBook(book) ?? book;
  const kind = nameFor(as);
  if (!known.has(kind)) learn(kind, as);
  return kind;
}

function learn(kind: BookKind | PageKind, book: Book): void {
  known.set(kind, book);
  callPrint(kind, book.title, coverColors(book)[0]);
}

/** Somebody has written down that this is what is in it. Whether it is. */
export function learnBook(kind: unknown, value: unknown): kind is BookKind | PageKind {
  if (!isBook(kind) && !isPages(kind)) return false;
  if (known.has(kind)) return true;
  const book = asBook(value);
  if (!book || nameFor(book) !== kind) return false;
  learn(kind, book);
  return true;
}

/** What is in one, or null for one that nobody has told this game of. */
export const bookIn = (kind: BookKind | PageKind): Book | null => known.get(kind) ?? null;

// ── How long it takes ────────────────────────────────────────────────────────

/** How long the author is at a volume that goes up to this level, ms. */
export const msToWrite = (vol: VolumeNo, to: number): number => {
  const { from, to: end, hours } = volumeOf(vol);
  return laborMsFor((hours * (to - from)) / (end - from));
};
/** …and whoever reads it. */
export const msToRead = ({ vol, to }: Pick<Book, 'vol' | 'to'>): number => msToWrite(vol, to) / 2;

/** How far somebody who is that good can write that volume; null if they have next to nothing to say in it. */
export function writesTo(vol: VolumeNo, level: number): number | null {
  const { from, to } = volumeOf(vol);
  return level >= from + LEAST_LEVELS ? Math.min(to, level) : null;
}

/** "7 minutes", of the player's own time. */
export const minutesWords = (ms: number): string => (ms <= 60_000 ? 'less than a minute' : `${Math.ceil(ms / 60_000)} minutes`);

/** "from level 25 to 50". */
export const levelsWords = ({ vol, to }: Pick<Book, 'vol' | 'to'>): string => `from level ${volumeOf(vol).from} to ${to}`;
/** What a reader has of it, in a sentence. */
export const helpsWords = (book: Pick<Book, 'skill' | 'vol' | 'to'>): string => `What you make counts twice for ${nameOfSkill(book.skill)}, ${levelsWords(book)}.`;
