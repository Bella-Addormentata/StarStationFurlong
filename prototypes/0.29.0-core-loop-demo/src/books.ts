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
 * beside it (booksTold.ts).
 *
 * 🖼️ A poster (posters.ts) is printed and told of in the same way, though there is nothing to bind.
 *
 * ✉️ So is what is for somebody's pack alone, and no wall: a sealed letter (letters.ts) 🎟️ a ticket (tickets.ts) 📇 a business card (cards.ts) 🏷️ or a
 * label for a crate (signs.ts). What a later version of the game prints this one takes along, for those who know what it is.
 *
 * 📒 And there are recipe books, of what the author found or drew themselves (recipeBook.ts): whoever has read one can make that, too. 📔 And stories and
 * photo albums (stories.ts), whose pages the author really wrote, and whoever has one really reads.
 *
 * A skill is each player's own word, so nobody can prove how good an author was: a book may help to learn,
 * and may never open or pay for anything.
 *
 * Pure: no DOM, no docs. Pinned by books.test.ts.
 */

import { callSheet, callPrint, callSlip, isBook, isPages, type BookKind, type PageKind } from './bookKinds';
import { asCard, type BusinessCard } from './cards';
import { asNamed, type Named } from './crates';
import { hash53 } from './hash53';
import { asKnit, type Knit } from './knit';
import { laborMsFor } from './labor';
import { asDiploma, type Diploma } from './diplomas';
import { asGuestBook, type GuestBook } from './guestBook';
import { asLetter, type Letter } from './letters';
import { printsIn, type OreCount } from './ore';
import { peerName } from './peerName';
import { asNews, type News } from './news';
import { asPoster, nameOfSheet, type Poster } from './posters';
import { asBlueprint, type Blueprint } from './blueprints';
import { asBanner, asMenu, asSign, asTag, type Banner, type Menu, type Sign, type Tag } from './signs';
import { asThings, countWords, hoursFor, paperFor, thingsWords, type Thing } from './recipeBook';
import { colorsOf, rollOf } from './rolls';
import { SKILLS, TOP, type Skill } from './skills';
import { asWritten, isAlbum, pagesWords, paperForPages, type Written } from './stories';
import { asTicket, type Ticket } from './tickets';
import { dyeOf } from './yarn';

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

interface AnyBook {
  title: string;
  by: Named;
  /** Only once it is bound. */
  cover?: Cover;
}
export interface SkillBook extends AnyBook {
  what: 'skill';
  skill: Skill;
  vol: VolumeNo;
  /** The level up to which it helps: the author's, or the last that the volume is for. */
  to: number;
}
/** 📒 */
export interface RecipeBook extends AnyBook {
  what: 'recipes';
  things: readonly Thing[];
}
/** 📔 */
export interface StoryBook extends AnyBook, Written {
  what: 'story';
}
/** What its reader learns something from, and it takes them a while… */
export type TaughtBook = SkillBook | RecipeBook;
/** …or any other. */
export type Book = TaughtBook | StoryBook;

export const MAX_TITLE = 32;
/** What kind of book it is, and what it is called if the author calls it nothing else: "METALWORK 2". */
export const plainTitle = (book: Pick<SkillBook, 'what' | 'skill' | 'vol'> | Pick<RecipeBook, 'what'> | Pick<StoryBook, 'what' | 'pages'>): string =>
  (book.what === 'skill' ? `${nameOfSkill(book.skill)} ${book.vol}` : book.what === 'recipes' ? 'RECIPE BOOK' : isAlbum(book.pages) ? 'PHOTO ALBUM' : 'STORY');
export const nameOfSkill = (skill: Skill): string => SKILLS.find((one) => one.skill === skill)!.name;

/** ✉️ The seal on a letter. */
const WAX = 0xa8322a;
/** 📐 The paper of a blueprint (planPaint.ts). */
const BLUE = 0x1f4f8f;
/** What card covers look like, by the skill. */
export const CARD: Readonly<Record<Skill, number>> = { metalwork: 0xa8431f, assembly: 0x2f5f8f, tailoring: 0x7a3b78, electronics: 0x2f7350 };
/** …and that of a recipe book. */
export const RECIPE_CARD = 0x8a6a1f;
/** …of a story, and of a photo album. */
export const STORY_CARD = { story: 0x1f6f78, album: 0x46424f } as const;
const cardOf = (book: Book): number => (book.what === 'skill' ? CARD[book.skill] : book.what === 'recipes' ? RECIPE_CARD : STORY_CARD[isAlbum(book.pages) ? 'album' : 'story']);
/** The colours of its cover, the one that there is most of first. */
export const coverColors = (book: Book): number[] => (book.cover && book.cover !== 'card' ? colorsOf(rollOf(book.cover)) : [cardOf(book)]);

// ── What others wrote ────────────────────────────────────────────────────────

export const asTitle = (value: unknown, of: Parameters<typeof plainTitle>[0]): string => peerName(value, MAX_TITLE, plainTitle(of));

/** What is in one, out of a record; null for anything that makes no sense. */
export function asBook(value: unknown): Book | null {
  const { what, skill, vol, to, things, title, by, cover, pages, sig } = (value ?? {}) as Partial<Record<keyof SkillBook | keyof RecipeBook | keyof StoryBook, unknown>>;
  const [who, bound] = [asNamed(by), cover === undefined ? undefined : cover === 'card' ? cover : asKnit(cover)] as const;
  if (!who || bound === null) return null;
  if (what === 'recipes') {
    const all = asThings(things);
    return all && { what, things: all, title: asTitle(title, { what }), by: who, ...(bound && { cover: bound }) };
  }
  if (what === 'story') {
    const is = asWritten({ pages, sig });
    return is && { what, ...is, title: asTitle(title, { what, pages: is.pages }), by: who, ...(bound && { cover: bound }) };
  }
  const [volume, on] = [VOLUMES.find((one) => one.vol === vol), SKILLS.find((one) => one.skill === skill)?.skill];
  if (what !== 'skill' || !volume || !on) return null;
  if (!Number.isInteger(to) || (to as number) < volume.from + LEAST_LEVELS || (to as number) > volume.to) return null;
  return { what, skill: on, vol: volume.vol, to: to as number, title: asTitle(title, { what, skill: on, vol: volume.vol }), by: who, ...(bound && { cover: bound }) };
}

// ── Books as goods ───────────────────────────────────────────────────────────

/** All that comes out of the printer with something on it. */
export type Print = Book | Single;
/** …if it is a page of its own, and there is nothing to bind: 🖼️ something for a wall, ✉️ or not. */
export type Single = Sheet | Slip;
/** ✉️ What nobody hangs up. */
export type Slip = Letter | Ticket | BusinessCard | Tag;
/** 🖼️ What is a page of its own, and goes on a wall: a poster, 📰 a newspaper, 📜 a diploma, 🪧 a sign, 🍹 a menu, 🎉 a banner, 📐 the blueprint
 *  of a room, 📒 or a guest book, which comes folded and with its ledge. */
export type Sheet = Poster | News | Diploma | Sign | Menu | Banner | GuestBook | Blueprint;
const SHEETS: readonly Sheet['what'][] = ['poster', 'news', 'diploma', 'sign', 'menu', 'banner', 'guests', 'plan'];
const SLIPS: readonly Slip['what'][] = ['letter', 'ticket', 'bizcard', 'tag'];
export const isSheet = (print: Print): print is Sheet => (SHEETS as readonly string[]).includes(print.what);
export const isSlip = (print: Print): print is Slip => (SLIPS as readonly string[]).includes(print.what);
export const isSingle = (print: Print): print is Single => isSheet(print) || isSlip(print);
const asPrint = (value: unknown): Print | null => [asPoster, asNews, asLetter, asTicket, asDiploma, asCard, asSign, asMenu, asBanner, asTag, asGuestBook, asBlueprint, asBook].reduce<Print | null>((is, as) => is ?? as(value), null);
/** What a page of its own is called. */
export const nameOfSingle = (is: Single): string => (is.what === 'letter' ? `For ${is.to.name}` : is.what === 'diploma' ? `Diploma for ${is.to.name}` : is.what === 'bizcard' ? `Card of ${is.by.name}` : is.what === 'poster' ? nameOfSheet(is) : is.title);

const known = new Map<BookKind | PageKind, Print>();

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** Twelve letters out of all that. */
function wordFor(text: string): string {
  let [left, word] = [Number.parseInt(hash53(text), 16), ''];
  for (let i = 0; i < 12; i++) [left, word] = [Math.floor(left / 26), LETTERS[left % 26] + word];
  return word;
}
/** What any record is called that has come to be one since there are letters: by all that is in it, in the order of the alphabet. So who doesn't
 *  know what it is can still tell that it is the one of that name. */
const nameOfAny = (record: object): BookKind | PageKind => `${'cover' in record ? 'book' : 'page'}${wordFor(JSON.stringify(inOrder(record)))}`;
function inOrder(value: unknown, deep = 0): unknown {
  if (deep > 12) throw new RangeError('no record goes that deep');
  return Array.isArray(value) ? value.map((is) => inOrder(is, deep + 1))
    : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, is]) => [name, inOrder(is, deep + 1)])) : value;
}

function nameFor(print: Print): BookKind | PageKind {
  // (What there was before there were letters has a name of its own making.)
  if (print.what !== 'poster' && print.what !== 'news' && print.what !== 'skill' && print.what !== 'recipes') return nameOfAny(print);
  const { what, title, by } = print;
  const cover = print.what === 'poster' || print.what === 'news' ? undefined : print.cover;
  const about = print.what === 'skill' ? [print.skill, print.vol, print.to] : print.what === 'recipes' ? [print.things] : print.what === 'news' ? [print.head, print.story, print.picture, print.day, print.market, print.jobs]
    : [print.line, print.ink, print.look, print.picture, ...(print.month === undefined ? [] : [print.month])];
  const word = wordFor(JSON.stringify([what, ...about, title, by.key, by.name, ...(cover ? [cover === 'card' ? cover : rollOf(cover)] : [])]));
  return cover ? `book${word}` : `page${word}`;
}

/** One of these, as it is counted: a book, or pages for as long as it has no cover, as a poster never has. */
export function kindOfPrint(print: Print): BookKind | PageKind {
  // (As everybody reads it who gets to know it.)
  const as = asPrint(print) ?? print;
  const kind = nameFor(as);
  if (!known.has(kind)) learn(kind, as);
  return kind;
}

function learn(kind: BookKind | PageKind, print: Print): void {
  known.set(kind, print);
  if (print.what === 'poster') callSheet(kind, print.month === undefined ? 'poster' : 'calendar', print.title || print.line || '', dyeOf(print.ink).colors.normal);
  else if (print.what === 'news') callSheet(kind, 'newspaper', print.title, dyeOf('black').colors.pale);
  else if (print.what === 'letter') callSlip(kind, `letter for ${print.to.name}`, `letters for ${print.to.name}`, WAX);
  else if (print.what === 'ticket') {
    const is = `${print.punched ? 'punched ' : ''}ticket`;
    callSlip(kind, `${is} “${print.title}”`, `${is}s “${print.title}”`, dyeOf(print.ink).colors.normal);
  }
  else if (print.what === 'diploma') callSlip(kind, `diploma for ${print.to.name}`, `diplomas for ${print.to.name}`, dyeOf(print.ink).colors.normal);
  else if (print.what === 'sign' || print.what === 'menu' || print.what === 'banner') callSheet(kind, print.what, print.title, dyeOf(print.ink).colors.normal);
  else if (print.what === 'guests') callSheet(kind, 'guest book', print.title, dyeOf(print.ink).colors.normal);
  else if (print.what === 'plan') callSheet(kind, 'blueprint', print.title, BLUE);
  else if (print.what === 'tag') callSheet(kind, 'label', print.title, dyeOf(print.ink).colors.normal);
  else if (print.what === 'bizcard') callSlip(kind, `card of ${print.by.name}`, `cards of ${print.by.name}`, dyeOf(print.ink).colors.normal);
  else callPrint(kind, print.title, coverColors(print)[0]);
}

/** Somebody has written down that this is what is in it. Whether it is. */
export function learnPrint(kind: unknown, value: unknown): kind is BookKind | PageKind {
  if (!isBook(kind) && !isPages(kind)) return false;
  if (toldOf(kind)) return true;
  const print = asPrint(value);
  if (!print) return learnLater(kind, value);
  if (nameFor(print) !== kind) return false;
  learn(kind, print);
  return true;
}

/** What this version of the game doesn't know, and a later one does: it is told of as it is, and nothing else comes of it. */
const later = new Map<BookKind | PageKind, object>();
const WHATS: ReadonlyArray<Print['what']> = ['skill', 'recipes', 'story', ...SHEETS, ...SLIPS];
/** As long as the record of one may be. */
const MOST_LATER = 40_000;
function learnLater(kind: BookKind | PageKind, value: unknown): boolean {
  const what = (value as { what?: unknown } | null | undefined)?.what;
  if (typeof what !== 'string' || (WHATS as readonly string[]).includes(what)) return false;
  try {
    if (JSON.stringify(value).length > MOST_LATER || nameOfAny(value as object) !== kind) return false;
  } catch {
    // Nothing that can be written down.
    return false;
  }
  later.set(kind, value as object);
  return true;
}
/** All that there is to tell others of one. */
export const toldOf = (kind: BookKind | PageKind): object | null => known.get(kind) ?? later.get(kind) ?? null;

/** What is on one, or null for one that nobody has told this game of… */
export const printIn = (kind: BookKind | PageKind): Print | null => known.get(kind) ?? null;
/** …what is in one, if it is a book… */
export function bookIn(kind: BookKind | PageKind): Book | null {
  const print = printIn(kind);
  return print && isSingle(print) ? null : print;
}
/** …✉️ whether it is known to be a page of its own, which nobody binds… */
export function isSingleIn(kind: BookKind | PageKind): boolean {
  const print = printIn(kind);
  return print !== null && isSingle(print);
}
/** …✈️ whether it is one page, with nothing to bind: such a page, or a story that is no longer than that… */
export function isLooseIn(kind: BookKind | PageKind): boolean {
  const print = printIn(kind);
  return print !== null && (isSingle(print) || (print.what === 'story' && print.pages.length === 1));
}
/** …🖼️ and what is on one, if it goes on a wall. */
export function sheetIn(kind: BookKind | PageKind): Sheet | null {
  const print = printIn(kind);
  return print && isSheet(print) ? print : null;
}
/** 🖼️ The one among these goods, as on a wall (postersHere.ts), where there is no other; null for none, or for one that nobody has told this game of. */
export const sheetOn = (ore: OreCount | undefined): PageKind | null => (ore ? printsIn(ore).filter(isPages) : []).find((kind) => sheetIn(kind) !== null) ?? null;

// ── How long it takes ────────────────────────────────────────────────────────

/** How long the author is at a volume that goes up to this level, ms. */
export const msToWrite = (vol: VolumeNo, to: number): number => {
  const { from, to: end, hours } = volumeOf(vol);
  return laborMsFor((hours * (to - from)) / (end - from));
};
/** …at one of the things in a recipe book… */
export const msForThing = (thing: Thing): number => laborMsFor(hoursFor(thing));
/** …and whoever reads it. */
export const msToRead = (book: Pick<SkillBook, 'what' | 'vol' | 'to'> | Pick<RecipeBook, 'what' | 'things'>): number =>
  (book.what === 'skill' ? msToWrite(book.vol, book.to) : book.things.reduce((sum, thing) => sum + msForThing(thing), 0)) / 2;
/** Stacks of paper that it is printed on. */
export const paperOfBook = (book: Pick<SkillBook, 'what' | 'vol'> | Pick<RecipeBook, 'what' | 'things'> | Pick<StoryBook, 'what' | 'pages'>): number =>
  (book.what === 'skill' ? volumeOf(book.vol).paper : book.what === 'recipes' ? paperFor(book.things.length) : paperForPages(book.pages.length));

/** How far somebody who is that good can write that volume; null if they have next to nothing to say in it. */
export function writesTo(vol: VolumeNo, level: number): number | null {
  const { from, to } = volumeOf(vol);
  return level >= from + LEAST_LEVELS ? Math.min(to, level) : null;
}

/** "7 minutes", of the player's own time. */
export const minutesWords = (ms: number): string => (ms <= 60_000 ? 'less than a minute' : `${Math.ceil(ms / 60_000)} minutes`);

/** "from level 25 to 50". */
export const levelsWords = ({ vol, to }: Pick<SkillBook, 'vol' | 'to'>): string => `from level ${volumeOf(vol).from} to ${to}`;
/** What is in it: "METALWORK, from level 25 to 50", or all that is in a recipe book. (There are names in that that other players gave.) */
export const aboutWords = (book: Book): string => (book.what === 'skill' ? `${nameOfSkill(book.skill)}, ${levelsWords(book)}` : book.what === 'recipes' ? `How to make ${thingsWords(book.things)}` : pagesWords(book.pages));
/** The same in a word or two, for its cover. */
export const shortWords = (book: Book): string => (book.what === 'skill' ? `${volumeOf(book.vol).from}-${book.to}` : book.what === 'recipes' ? `${book.things.length} ${book.things.length === 1 ? 'RECIPE' : 'RECIPES'}` : `${book.pages.length} ${book.pages.length === 1 ? 'PAGE' : 'PAGES'}`);
/** How far somebody is with it, `part` from 0 to 1: "40%", or "page 2 of 5"… */
export const farWords = (book: Book, part: number): string => (book.what === 'story' ? `page ${Math.max(1, Math.round(part * book.pages.length))} of ${book.pages.length}` : `${Math.floor(100 * part)}%`);
/** …said to them, while they are not at it. */
export const beenWords = (book: Book, part: number): string => (book.what === 'story' ? `You are at ${farWords(book, part)}` : `${farWords(book, part)} read`);
/** 📔 What there is to say of a story that its author never signed (storiesHere.ts): whoever has the pages can put another name on them. */
export const unsignedWords = ({ by }: Pick<Book, 'by'>): string => `It isn’t signed with the key of ${by.name}, so somebody else may have written it.`;
/** What a reader has of it, in a sentence. */
export const helpsWords = (book: Pick<SkillBook, 'what' | 'skill' | 'vol' | 'to'> | Pick<RecipeBook, 'what' | 'things'> | Pick<StoryBook, 'what' | 'pages'>): string =>
  (book.what === 'skill' ? `What you make counts twice for ${nameOfSkill(book.skill)}, ${levelsWords(book)}.` : book.what === 'recipes' ? `Read it, and you can make what is in it: ${countWords(book.things)}.` : `${pagesWords(book.pages)}, to be read page by page.`);
